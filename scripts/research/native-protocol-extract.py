#!/usr/bin/env python3
"""Reproducible, offline native-package extraction and bounded protocol evidence.

Vendor programs are never executed. Archive members are streamed to a flat,
content-addressed cache; original paths are evidence only, never output paths.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import struct
import subprocess
import tempfile
import threading

PROJECT = Path(__file__).resolve().parents[2]
PIPELINE = PROJECT / '.mouselab-local/pipelines/eloshapes-20260907/native'
CACHE = PROJECT / '.mouselab-local/protocol-extraction-20260908/native'
OUTPUT = PROJECT / 'research/protocol-extraction/native'
MAX_MEMBER = 384 * 1024 * 1024
MAX_EXTRACTED = 1400 * 1024 * 1024
MAX_ENTRIES = 20000


def sha256(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def safe_member(name):
    normalized = name.replace('\\', '/')
    if (not name or len(name) > 2048 or '\x00' in name or '\n' in name
            or '\r' in name or normalized.startswith('/')
            or normalized.startswith(('-', '@')) or re.match(r'^[A-Za-z]:', normalized)
            or '..' in PurePosixPath(normalized).parts):
        raise ValueError('unsafe archive member')
    return normalized


def parse_listing(text):
    """Accept technical member records only; reject ambiguous/linked entries."""
    if '\n----------\n' not in text:
        return []
    rows = []
    seen = set()
    for block in text.split('\n----------\n', 1)[1].split('\n\n'):
        row = {}
        for line in block.splitlines():
            if ' = ' in line:
                key, value = line.split(' = ', 1)
                if key in row:
                    raise ValueError('duplicate archive metadata field')
                row[key] = value
        if 'Path' not in row:
            continue
        normalized = safe_member(row['Path'])
        if normalized in seen:
            raise ValueError('duplicate archive member')
        seen.add(normalized)
        if any('link' in key.lower() and value not in ['', '-'] for key, value in row.items()):
            raise ValueError('archive links are forbidden')
        size = row.get('Size', '')
        if size and (not size.isdigit() or int(size) < 0):
            raise ValueError('invalid archive size')
        row['normalizedPath'] = normalized
        row['bytes'] = int(size) if size else None
        rows.append(row)
        if len(rows) > MAX_ENTRIES:
            raise ValueError('archive entry cap exceeded')
    return rows


def stream_member(parent, member, cache):
    """-so/-spd and shell=False avoid path writes and wildcard expansion."""
    if member['bytes'] is None or member['bytes'] > MAX_MEMBER:
        raise ValueError('member size unavailable or exceeds extraction cap')
    safe_member(member['Path'])
    cache.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix='member-', dir=cache)
    process = None
    timer = None
    try:
        process = subprocess.Popen(['7z', 'x', '-so', '-spd', str(parent), member['Path']],
                                   stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        timer = threading.Timer(60, process.kill)
        timer.daemon = True
        timer.start()
        h = hashlib.sha256()
        count = 0
        with os.fdopen(fd, 'wb') as out:
            while True:
                chunk = process.stdout.read(65536)
                if not chunk:
                    break
                count += len(chunk)
                if count > member['bytes'] or count > MAX_MEMBER:
                    raise ValueError('stream exceeded declared size')
                out.write(chunk)
                h.update(chunk)
        if process.wait(timeout=30) or count != member['bytes']:
            raise ValueError('archive extraction failed or size mismatch')
        suffix = Path(member['normalizedPath']).suffix.lower()
        target = cache / (h.hexdigest() + suffix)
        if target.exists():
            if target.is_symlink() or sha256(target) != h.hexdigest():
                raise ValueError('cache digest mismatch')
        else:
            os.replace(temporary, target)
        return target, h.hexdigest(), count
    finally:
        if timer:
            timer.cancel()
        if process and process.poll() is None:
            process.kill()
            process.wait()
        if os.path.exists(temporary):
            os.unlink(temporary)


def selected(parent, name):
    """Explicit research selection: omit unrelated apps, runtimes and firmware."""
    if re.search(r'firmware|bootloader|updater|updatecode', name, re.I):
        return False
    if parent == 'cooler-master-masterplus.zip':
        return name == 'Installer_MasterPlus_v1.9.6.exe'
    if parent == 'hyperx-ngenuity-3.0.0.exe':
        return name in ['lib/app/NGENUITY.dll', 'lib/app/NGENUITY.Common.dll',
                        'lib/app/Assets/Services/hxn-srv-communication-hub.exe',
                        'lib/app/NGENUITY.Platform.Windows.dll']
    if parent == 'steelseries-gg.exe':
        return name in ['apps/engine/HIDDLL.dll', 'apps/engine/SSEdevice.dll',
                        'apps/engine/SteelSeriesEngine.exe', 'resources/app.asar',
                        'SteelSeries.GG.DeviceIO.dll', 'SteelSeries.GG.DeviceIO.Models.dll']
    if parent.startswith('attack-shark'):
        return '/app/dist/js/' in name and name.endswith('.js')
    if parent.startswith('ajazz'):
        return '/app/dist/static/js/' in name and name.endswith('.js')
    return name.lower().endswith(('.msi', '.cab'))


def load_sources():
    manifest = json.loads((PIPELINE / 'manifest.json').read_text())
    records = []
    for item in manifest['artifacts']:
        if not item.get('path') or item.get('kind') == 'source-page':
            continue
        source = PIPELINE / item['path']
        if not source.is_file() or source.is_symlink():
            raise ValueError('missing/nonregular source: ' + item['path'])
        digest = sha256(source)
        if digest != item['sha256']:
            raise ValueError('source digest changed: ' + item['path'])
        records.append({
            'id': item['path'], 'packageId': item['id'] if item['path'].startswith('packages/') else None,
            'brand': item['brand'], 'path': str(source.relative_to(PROJECT)),
            'sha256': digest, 'bytes': source.stat().st_size, 'kind': item['kind'],
            'parentId': item.get('parentPath'), 'parentSha256': item.get('parentSha256'),
            'archiveMember': item.get('archiveMember') or item.get('memberPath'),
            'byteOffset': item.get('offsetInParent', item.get('offset')),
            'byteLength': (item['endOffsetExclusive'] - item['offsetInParent'])
                if 'offsetInParent' in item and 'endOffsetExclusive' in item else item.get('length'),
            'sourceUrl': item.get('url'), 'officialSourceUrl': item.get('officialSourceUrl'),
        })
    by_id = {r['id']: r for r in records}
    for record in records:
        if record['parentId']:
            parent = by_id.get(record['parentId'])
            if parent is None or parent['sha256'] != record['parentSha256']:
                raise ValueError('broken source lineage: ' + record['id'])
            cursor = parent
            seen = {record['id']}
            while cursor['parentId']:
                if cursor['id'] in seen:
                    raise ValueError('cyclic source lineage')
                seen.add(cursor['id'])
                cursor = by_id[cursor['parentId']]
            record['packageId'] = cursor['packageId']
    return records


def extract(sources):
    CACHE.mkdir(parents=True, exist_ok=True)
    index_path = CACHE / 'extraction-index.json'
    prior = json.loads(index_path.read_text()) if index_path.exists() else {'sources': [], 'attempts': []}
    known = {s['id']: s for s in sources}
    for record in prior['sources']:
        path = PROJECT / record['path']
        if path.is_symlink() or not path.is_file() or sha256(path) != record['sha256']:
            raise ValueError('derived cache changed')
        if record['parentId'] not in known or known[record['parentId']]['sha256'] != record['parentSha256']:
            raise ValueError('derived cache lineage changed')
        known[record['id']] = record
    sources += prior['sources']
    attempted = {a['sourceId'] for a in prior['attempts']}
    total = sum(s['bytes'] for s in prior['sources'])
    candidates = [s for s in sources if s['path'].endswith(('.exe', '.zip', '.7z', '.rar'))]
    # A bounded two-level pass also reaches the newly extracted MasterPlus installer.
    for source in candidates:
        if source['id'] in attempted:
            continue
        process = subprocess.run(['7z', 'l', '-slt', str(PROJECT / source['path'])],
                                 capture_output=True, text=True, timeout=45)
        listing = process.stdout
        list_path = CACHE / (source['sha256'] + '.listing.txt')
        list_path.write_text(listing + process.stderr)
        attempt = {'sourceId': source['id'], 'packageId': source['packageId'],
                   'listingPath': str(list_path.relative_to(PROJECT)),
                   'listingSha256': sha256(list_path), 'tool': '7z l -slt',
                   'exitCode': process.returncode, 'selectedCount': 0}
        if process.returncode == 0:
            try:
                members = parse_listing(listing)
                attempt['memberCount'] = len(members)
                for member in members:
                    if not selected(source['packageId'], member['normalizedPath']):
                        continue
                    if member['bytes'] is None or total + member['bytes'] > MAX_EXTRACTED:
                        attempt.setdefault('gaps', []).append('selected extraction exceeds cap: ' + member['normalizedPath'])
                        continue
                    target, digest, size = stream_member(PROJECT / source['path'], member, CACHE / 'members')
                    record = {'id': source['id'] + '!' + member['normalizedPath'], 'packageId': source['packageId'],
                              'brand': source['brand'], 'path': str(target.relative_to(PROJECT)),
                              'sha256': digest, 'bytes': size, 'kind': 'extracted-file',
                              'parentId': source['id'], 'parentSha256': source['sha256'],
                              'archiveMember': member['normalizedPath'], 'sourceUrl': source['sourceUrl'],
                              'officialSourceUrl': source['officialSourceUrl']}
                    prior['sources'].append(record)
                    sources.append(record)
                    attempt['selectedCount'] += 1
                    total += size
                    if member['normalizedPath'].endswith('.exe') and source['packageId'] == 'cooler-master-masterplus.zip':
                        candidates.append(record)
            except (ValueError, subprocess.TimeoutExpired) as exc:
                attempt['error'] = str(exc)
        prior['attempts'].append(attempt)
        index_path.write_text(json.dumps(prior, indent=2, ensure_ascii=False) + '\n')
        print(source['packageId'], source['id'], attempt['selectedCount'], flush=True)
    return sources, prior['attempts']


def asar_members(data):
    if len(data) < 16:
        raise ValueError('truncated ASAR header')
    size, header_size, pickle_size, json_size = struct.unpack_from('<4I', data)
    base = 8 + header_size
    if size != 4 or header_size != pickle_size + 4 or json_size > 8 * 1024 * 1024 or 16 + json_size > base or base > len(data):
        raise ValueError('invalid ASAR header bounds')
    def no_duplicates(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('duplicate ASAR key')
            result[key] = value
        return result
    header = json.loads(data[16:16+json_size], object_pairs_hook=no_duplicates)
    rows = []
    def walk(files, prefix='', depth=0):
        if depth > 32:
            raise ValueError('ASAR directory depth cap exceeded')
        for name, entry in files.items():
            if '/' in name or '\\' in name:
                raise ValueError('ASAR name is not one path component')
            path = safe_member(prefix + name)
            if 'link' in entry:
                raise ValueError('ASAR link forbidden')
            if 'files' in entry:
                walk(entry['files'], path + '/', depth + 1)
            elif not entry.get('unpacked'):
                offset, length = int(entry['offset']), entry['size']
                if not isinstance(length, int) or offset < 0 or length < 0 or base + offset + length > len(data):
                    raise ValueError('ASAR member outside source bounds')
                rows.append({'path': path, 'byteOffset': base + offset, 'byteLength': length})
            if len(rows) > MAX_ENTRIES:
                raise ValueError('ASAR member count cap exceeded')
    walk(header['files'])
    return rows


def extract_asars(sources, attempts):
    index = json.loads((CACHE / 'extraction-index.json').read_text())
    known = {s['id'] for s in sources}
    for parent in list(sources):
        if not parent['path'].endswith('.asar'):
            continue
        raw = (PROJECT / parent['path']).read_bytes()
        rows = asar_members(raw)
        for member in rows:
            if member['path'] not in ['package.json', 'render/deviceConfig.js']:
                continue
            identifier = parent['id'] + '!' + member['path']
            if identifier in known:
                continue
            data = raw[member['byteOffset']:member['byteOffset']+member['byteLength']]
            digest = hashlib.sha256(data).hexdigest()
            target = CACHE / 'members' / (digest + Path(member['path']).suffix)
            if target.is_symlink():
                raise ValueError('ASAR destination symlink')
            target.write_bytes(data)
            os.chmod(target, 0o600)
            record = {'id': identifier, 'packageId': parent['packageId'], 'brand': parent['brand'],
                      'path': str(target.relative_to(PROJECT)), 'sha256': digest, 'bytes': len(data),
                      'kind': 'asar-member', 'parentId': parent['id'], 'parentSha256': parent['sha256'],
                      'archiveMember': member['path'], 'byteOffset': member['byteOffset'],
                      'byteLength': len(data), 'sourceUrl': parent['sourceUrl'],
                      'officialSourceUrl': parent['officialSourceUrl']}
            sources.append(record)
            index['sources'].append(record)
    (CACHE / 'extraction-index.json').write_text(json.dumps(index, indent=2, ensure_ascii=False) + '\n')
    return sources, attempts


def locate_evidence(data, needle, occurrence=0, before=0, length=None):
    if not needle or occurrence < 0 or before < 0 or (length is not None and length <= 0):
        raise ValueError('invalid evidence locator')
    token = needle.encode('utf-8')
    starts = [m.start() for m in re.finditer(re.escape(token), data)]
    if occurrence >= len(starts):
        raise ValueError('evidence anchor not found: ' + needle)
    start = max(0, starts[occurrence] - before)
    end = min(len(data), start + length) if length is not None else starts[occurrence] + len(token)
    raw = data[start:end]
    return {'byteOffset': start, 'byteLength': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}


def inspect(sources, attempts):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    spec = json.loads((OUTPUT / 'review-spec.json').read_text())
    facts = []
    for fact in spec['facts']:
        row = {k: v for k, v in fact.items() if k != 'anchors'}
        row['evidence'] = []
        for anchor in fact['anchors']:
            matches = [s for s in sources if anchor['sourceSuffix'] in (s.get('archiveMember') or s['id'])]
            if 'packageId' in anchor:
                matches = [s for s in matches if s['packageId'] == anchor['packageId']]
            # The same child may have been extracted through both the installer and its carved archive.
            unique = {s['sha256']: s for s in matches}
            if len(unique) != 1:
                raise ValueError('ambiguous evidence source: ' + anchor['sourceSuffix'])
            source = next(iter(unique.values()))
            data = (PROJECT / source['path']).read_bytes()
            if 'byteOffset' in anchor:
                start, length = anchor['byteOffset'], anchor['byteLength']
                if start < 0 or length <= 0 or start + length > len(data):
                    raise ValueError('fixed evidence span out of bounds')
                digest = hashlib.sha256(data[start:start+length]).hexdigest()
                if digest != anchor['sha256']:
                    raise ValueError('fixed evidence span changed')
                span = {'byteOffset': start, 'byteLength': length, 'sha256': digest}
            else:
                span = locate_evidence(data, anchor['needle'], anchor.get('occurrence', 0),
                                       anchor.get('before', 0), anchor.get('length'))
            row['evidence'].append({'sourceId': source['id'], 'sourceSha256': source['sha256'], **span})
        row['hardwareVerified'] = False
        row['writeEnabled'] = False
        facts.append(row)
    packages = []
    for source in sources:
        if not source['id'].startswith('packages/') or '!' in source['id']:
            continue
        package = next(p for p in spec['packages'] if p['id'] == source['packageId'])
        package_facts = [f for f in facts if source['packageId'] in f['packageIds']]
        packages.append({**package, 'sourceSha256': source['sha256'], 'bytes': source['bytes'],
                         'sourceCount': sum(s['packageId'] == package['id'] for s in sources),
                         'factIds': [f['id'] for f in package_facts],
                         'archiveAttempts': sum(a['packageId'] == package['id'] for a in attempts)})
    summary = {'packages': len(packages), 'brands': len({p['brand'] for p in packages}),
               'sourcesVerified': len(sources), 'newExtractedSources': sum('!' in s['id'] for s in sources),
               'reviewedFacts': len(facts),
               'operationFacts': sum(f['kind'] == 'operation' for f in facts),
               'packagesWithOperationFacts': len({p for f in facts if f['kind'] == 'operation' for p in f['packageIds']}),
               'hardwareVerifiedPackages': 0, 'newRuntimeAdapters': 0}
    report = {'schemaVersion': 1, 'scope': '18 previously acquired native packages; offline static analysis only',
              'coordinateSystem': 'Zero-based byte offsets in exact sourceSha256; lengths in bytes',
              'summary': summary, 'packages': packages, 'facts': facts,
              'hardwareVerified': False, 'executedVendorCode': False, 'writeEnabled': False}
    (OUTPUT / 'index.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    (OUTPUT / 'sources.json').write_text(json.dumps({'schemaVersion': 1, 'sources': sources, 'archiveAttempts': attempts}, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(summary), flush=True)


def verify():
    report = json.loads((OUTPUT / 'index.json').read_text())
    source_report = json.loads((OUTPUT / 'sources.json').read_text())
    sources = {s['id']: s for s in source_report['sources']}
    for source in sources.values():
        path = PROJECT / source['path']
        if path.is_symlink() or not path.is_file() or sha256(path) != source['sha256']:
            raise ValueError('source verification failed: ' + source['id'])
        if source.get('parentId') and sources[source['parentId']]['sha256'] != source['parentSha256']:
            raise ValueError('parent digest mismatch')
        if source.get('byteOffset') is not None and source.get('byteLength') is not None:
            parent = sources[source['parentId']]
            with (PROJECT / parent['path']).open('rb') as stream:
                stream.seek(source['byteOffset'])
                raw = stream.read(source['byteLength'])
            if len(raw) != source['byteLength'] or hashlib.sha256(raw).hexdigest() != source['sha256']:
                raise ValueError('derived parent byte range mismatch')
    for fact in report['facts']:
        if fact['hardwareVerified'] or fact['writeEnabled']:
            raise ValueError('static evidence cannot grant device writes')
        for span in fact['evidence']:
            source = sources[span['sourceId']]
            if source['sha256'] != span['sourceSha256']:
                raise ValueError('span source mismatch')
            with (PROJECT / source['path']).open('rb') as stream:
                stream.seek(span['byteOffset'])
                raw = stream.read(span['byteLength'])
            if len(raw) != span['byteLength'] or hashlib.sha256(raw).hexdigest() != span['sha256']:
                raise ValueError('evidence byte span mismatch')
    print(json.dumps({'verified': True, **report['summary']}))


def check_native_feature_chains():
    """Optional semantic check of x64 wrappers; imports analysis libraries only."""
    import capstone
    import pefile
    sources = json.loads((OUTPUT / 'sources.json').read_text())['sources']
    source = next(s for s in sources if s.get('archiveMember') == 'apps/engine/HIDDLL.dll')
    path = PROJECT / source['path']
    if sha256(path) != source['sha256']:
        raise ValueError('native source changed')
    raw = path.read_bytes()
    pe = pefile.PE(data=raw)
    if pe.FILE_HEADER.Machine != 0x8664:
        raise ValueError('expected PE x86-64')
    base = pe.OPTIONAL_HEADER.ImageBase
    exports = {s.name: base + s.address for s in pe.DIRECTORY_ENTRY_EXPORT.symbols}
    imports = {s.address: s.name for d in pe.DIRECTORY_ENTRY_IMPORT for s in d.imports}
    decoder = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
    decoder.detail = True
    def instructions(va, size):
        offset = pe.get_offset_from_rva(va-base)
        return list(decoder.disasm(raw[offset:offset+size], va))
    records = []
    for export, expected in [(b'HT_SetFeature', b'HidD_SetFeature'), (b'HT_GetFeature', b'HidD_GetFeature')]:
        stub = instructions(exports[export], 5)[0]
        if stub.mnemonic != 'jmp' or stub.operands[0].type != capstone.x86.X86_OP_IMM:
            raise ValueError('export is no longer a direct jump')
        wrapper = stub.operands[0].imm
        call = next(i for i in instructions(wrapper, 42) if i.mnemonic == 'call')
        if call.operands[0].type != capstone.x86.X86_OP_IMM:
            raise ValueError('wrapper call shape changed')
        thunk_va = call.operands[0].imm
        thunk = instructions(thunk_va, 6)[0]
        if thunk.mnemonic != 'jmp' or thunk.operands[0].type != capstone.x86.X86_OP_MEM or thunk.operands[0].mem.base != capstone.x86.X86_REG_RIP:
            raise ValueError('expected RIP-relative import thunk')
        iat = thunk.address + thunk.size + thunk.operands[0].mem.disp
        if imports.get(iat) != expected:
            raise ValueError('feature wrapper import changed')
        records.append({'export': export.decode(), 'exportVA': hex(exports[export]),
                        'wrapperVA': hex(wrapper), 'thunkVA': hex(thunk_va),
                        'iatVA': hex(iat), 'import': expected.decode()})
    print(json.dumps({'sourceSha256': source['sha256'], 'nativeCallChainsVerified': records}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--extract', action='store_true')
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--native-check', action='store_true')
    args = parser.parse_args()
    if args.native_check:
        check_native_feature_chains()
        return
    if args.verify:
        verify()
        return
    sources = load_sources()
    if args.extract:
        sources, attempts = extract(sources)
        sources, attempts = extract_asars(sources, attempts)
    else:
        derived = json.loads((CACHE / 'extraction-index.json').read_text())
        for source in derived['sources']:
            path = PROJECT / source['path']
            if path.is_symlink() or not path.is_file() or sha256(path) != source['sha256']:
                raise ValueError('derived source digest mismatch')
        sources += derived['sources']
        attempts = derived['attempts']
    inspect(sources, attempts)


if __name__ == '__main__':
    main()
