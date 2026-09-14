#!/usr/bin/env python3
"""Bounded static acquisition of official mouse configuration web sources.

Never runs downloaded code or opens USB devices. Vendor implementations stay in
the ignored local evidence directory; tracked output contains lineage and facts.
"""
import argparse
import base64
import concurrent.futures
import datetime
import hashlib
import html
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / '.mouselab-local/protocol-extraction-20260908/sources'
OUT = ROOT / 'research/protocol-extraction/sources'
QUEUE = ROOT / '.mouselab-local/pipelines/eloshapes-20260907/brand-queue.json'
SCOPE = {
    'akko': {
        'brand': 'Akko', 'entry': ['https://driver.akkogear.com/'],
        'official': ['https://en.akkogear.com/download/', 'https://akkogear.com/pd.jsp?id=57'],
        'hosts': ['driver.akkogear.com'],
    },
    'rapoo': {
        'brand': 'Rapoo', 'entry': ['https://hub.rapoo.com/'],
        'official': ['https://shop.rapoo.com/pages/software-download'],
        'hosts': ['hub.rapoo.com'],
    },
    'eweadn': {
        'brand': 'EWEADN', 'entry': ['https://hub.eweadn.cn/', 'https://new-hub.eweadn.cn/'],
        'official': ['https://www.eweadn.com/pages/eweadn-drivers'],
        'hosts': ['hub.eweadn.cn', 'new-hub.eweadn.cn'],
    },
    'vaxee': {
        'brand': 'VAXEE', 'entry': ['https://vcc.vaxee.co/'],
        'official': ['https://www.vaxee.co/en/feature.php?c=usermanual', 'https://www.vaxee.co/en/news.php?act=view&id=229'],
        'hosts': ['vcc.vaxee.co'],
    },
    'razer': {
        'brand': 'Razer', 'entry': ['https://synapse.razer.com/dashboard/', 'https://synapse.razer.com/dashboard/AvailableDevices.json', 'https://synapse.razer.com/products/229/manifest.json'],
        'official': ['https://mysupport.razer.com/app/answers/detail/a_id/20619/~/razer-synapse-web-support-%26-faqs'],
        'hosts': ['synapse.razer.com'],
        'existingEvidence': ['research/artifacts/razer.json', 'docs/reverse-engineering/razer.md'],
    },
    'zowie': {
        'brand': 'Zowie', 'entry': [],
        'official': ['https://zowie.benq.com/en-us/support/faq-search.html', 'https://zowie.benq.com/en-ca/support/products/mouse/fk2-b-blue.html'],
        'hosts': [],
        'outcome': 'Official pages describe bottom-button settings and OS HID driver; no configuration software acquired. This is not proof of absence for every model.',
    },
}
ASSET = re.compile(r'''["'`]((?:https?://|//|\.?\.?/)?[A-Za-z0-9_@/.,%+?=&~:-]+\.(?:m?js|json|data)(?:\?[^"'`<>\s]*)?)["'`]''')
HID = re.compile(r'\b(?:sendReport|sendFeatureReport|receiveFeatureReport|requestDevice|getDevices|inputreport)\b')
OP = re.compile(r'\b(?:[A-Za-z_$][\w$]*(?:DPI|Dpi|Polling|ReportRate|Button|Macro|Battery|KeyMap|Profile)[\w$]*|(?:set|read|write|get)[\w$]*(?:dpi|polling|button|macro|battery|profile)[\w$]*)\b')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def is_html_fallback(text, kind):
    return kind == 'static-asset' and bool(re.match(r'\s*(?:<!doctype\s+html|<html\b)', text, re.I))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')


def fetch_one(slug, url, parent, depth, kind, max_bytes):
    record = dict(url=url, parentUrl=parent, depth=depth, kind=kind,
                  fetchedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 Driverless-Static-Source-Research/1.0'})
        with urllib.request.urlopen(req, timeout=35) as response:
            data = response.read(max_bytes + 1)
            record.update(status=response.status, finalUrl=response.url,
                          contentType=response.headers.get('Content-Type', ''))
        if len(data) > max_bytes:
            raise ValueError('per-file byte limit exceeded')
        name = re.sub(r'[^\w.\-]', '_', urllib.parse.urlsplit(url).path.rsplit('/', 1)[-1]) or 'index.html'
        path = RAW / slug / (sha(url.encode())[:12] + '-' + name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        record.update(localPath=str(path.relative_to(ROOT)), bytes=len(data), sha256=sha(data), result='downloaded')
        return record, data.decode('utf-8', errors='replace')
    except Exception as error:
        record.update(result='failed', error=str(error))
        return record, ''


def fetch_brand(slug, limit, max_bytes):
    spec = SCOPE[slug]
    manifest_path = RAW / slug / 'manifest.json'
    previous = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    records = {r['url']: r for r in previous.get('files', []) if r.get('result') == 'downloaded'}
    pending = [(u, None, 0, 'official-source-page') for u in spec['official']]
    pending += [(u, spec['official'][0], 0, 'web-entry') for u in spec['entry']]
    seen = set()
    deferred = []
    while pending:
        batch, pending = pending[:8], pending[8:]
        jobs = []
        for u, parent, depth, kind in batch:
            if u in seen:
                continue
            seen.add(u)
            if len(seen) > limit:
                deferred.append({'url': u, 'parentUrl': parent, 'reason': 'per-brand-file-limit'})
                continue
            jobs.append((u, parent, depth, kind))
        def obtain(job):
            u, parent, depth, kind = job
            if u in records:
                r = records[u]
                local = ROOT / r['localPath']
                if local.exists() and sha(local.read_bytes()) == r['sha256']:
                    return r, local.read_text(errors='replace')
            return fetch_one(slug, u, parent, depth, kind, max_bytes)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(obtain, jobs))
        for record, text in results:
            if is_html_fallback(text, record['kind']):
                record.update(result='rejected-html-fallback', error='Static .js/.json URL returned an HTML document; not counted as a driver artifact.')
            records[record['url']] = record
            if record['result'] != 'downloaded' or record['kind'] == 'official-source-page' or record['depth'] >= 7:
                continue
            # Only quoted, observed static assets on explicitly approved hosts.
            # Do not guess APIs, synthesize filenames or follow external telemetry.
            for ref in ASSET.findall(text):
                ref = html.unescape(ref).replace('\\/', '/')
                target = urllib.parse.urljoin(record.get('finalUrl', record['url']), ref)
                parts = urllib.parse.urlsplit(target)
                if parts.scheme != 'https' or parts.hostname not in spec['hosts']:
                    continue
                if re.search(r'/(?:keboard|keyboard)[^/]*/', parts.path, re.I):
                    deferred.append({'url': target, 'parentUrl': record['url'], 'reason': 'explicit-keyboard-path-outside-mouse-scope'})
                    continue
                if target not in seen:
                    pending.append((target, record['url'], record['depth'] + 1, 'static-asset'))
    result = dict(schemaVersion=1, scope=spec, files=list(records.values()), deferred=deferred,
                  execution='static-download-only', hardwareVerified=False)
    write_json(manifest_path, result)
    write_json(OUT / f'{slug}-manifest.json', result)
    return {'brand': spec['brand'], 'downloaded': sum(r['result'] == 'downloaded' for r in records.values()),
            'failed': sum(r['result'] == 'failed' for r in records.values()), 'deferred': len(deferred)}


def analyze_brand(slug):
    path = RAW / slug / 'manifest.json'
    if not path.exists():
        return
    manifest = json.loads(path.read_text())
    files = []
    for record in manifest['files']:
        if record.get('result') != 'downloaded':
            continue
        raw = (ROOT / record['localPath']).read_bytes()
        if sha(raw) != record['sha256']:
            raise ValueError(f"Hash mismatch: {record['localPath']}")
        text = raw.decode('utf-8', errors='replace')
        if is_html_fallback(text, record['kind']):
            continue
        if record['kind'] == 'official-source-page':
            continue
        hid = [{'name': m.group(), 'byteOffset': len(text[:m.start()].encode('utf-8'))} for m in HID.finditer(text)]
        ops = [{'name': m.group(), 'byteOffset': len(text[:m.start()].encode('utf-8'))} for m in OP.finditer(text)]
        ids = [{'field': m.group(1), 'literal': m.group(2), 'byteOffset': len(text[:m.start()].encode('utf-8'))}
               for m in re.finditer(r'\b(vendorId|productId|VendorID|ProductID|vid|pid)\s*:\s*(0x[\da-fA-F]+|\d+)\b', text)]
        if hid or ops or ids:
            files.append({'url': record['url'], 'localPath': record['localPath'], 'sha256': record['sha256'],
                          'hidCallSites': hid, 'operationSymbolCandidates': ops, 'numericIdentityLiterals': ids})
    write_json(OUT / f'{slug}-symbol-index.json', dict(schemaVersion=1, brand=SCOPE[slug]['brand'],
               interpretation='Static symbol candidates and literal locations only; names do not prove reachable device operations or supported hardware.', files=files))


def reconcile(use_snapshot=False):
    snapshot_path = OUT / 'brand-queue-snapshot.json'
    if use_snapshot or not QUEUE.exists():
        snapshot = json.loads(snapshot_path.read_text())
    else:
        original = QUEUE.read_bytes()
        fields = ['brand', 'modelCount', 'stage', 'driverArtifactCount']
        snapshot = {'schemaVersion': 1, 'originalQueue': {'path': str(QUEUE.relative_to(ROOT)), 'sha256': sha(original)},
                    'projectionFields': fields,
                    'brands': [{field: brand[field] for field in fields} for brand in json.loads(original)['brands']]}
        write_json(snapshot_path, snapshot)
    queue = snapshot['brands']
    selected = {s['brand'] for s in SCOPE.values()}
    rows = []
    for slug, spec in SCOPE.items():
        old = next((b for b in queue if b['brand'] == spec['brand']), {})
        path = OUT / f'{slug}-manifest.json'
        manifest = json.loads(path.read_text()) if path.exists() else {'files': []}
        downloaded = [f for f in manifest['files'] if f['result'] == 'downloaded']
        driver = [f for f in downloaded if f['kind'] != 'official-source-page']
        failures = [f for f in manifest['files'] if f['result'] != 'downloaded']
        if spec.get('outcome'):
            outcome = spec['outcome']
        elif driver:
            outcome = 'Official web sources acquired; inspect failed/deferred references before claiming a complete graph. No hardware validation.'
        else:
            outcome = 'Official web route located but direct download blocked or unsuccessful; no web payload acquired.'
        rows.append({'brand': spec['brand'], 'catalogModelCount': old.get('modelCount'),
                     'pipelineStage': old.get('stage'), 'existingEvidenceOutsidePipeline': spec.get('existingEvidence', []),
                     'newDownloadedFiles': len(downloaded), 'newWebFiles': len(driver),
                     'failedOrRejectedReferences': len(failures), 'deferredReferences': len(manifest.get('deferred', [])),
                     'outcome': outcome,
                     'hardwareVerified': False, 'runtimeAdaptersEnabled': 0})
    other = [{'brand': b['brand'], 'catalogModelCount': b['modelCount'], 'previousStage': b['stage']}
             for b in queue if b['brand'] not in selected and b.get('driverArtifactCount', 0) == 0]
    write_json(OUT / 'mainstream-acquisition-matrix.json', dict(schemaVersion=1, observedAt='2026-09-08',
               selection='Six previously unacquired pipeline brands: top unacquired Razer/Zowie/Rapoo/EWEADN, user-owned Akko, and VAXEE with official configuration web app. Not an exhaustive mainstream definition.',
               queueSha256=snapshot['originalQueue']['sha256'],
               queueHashScope='Original ignored full queue bytes; requires that original artifact to independently verify.',
               queueSnapshot={'path': str(snapshot_path.relative_to(ROOT)), 'sha256': sha(snapshot_path.read_bytes()),
                              'scope': 'Tracked four-field projection sufficient to reproduce matrix brand selection and counts; not a reconstruction of the original queue bytes.'},
               selectedBrands=rows, otherUnacquiredBrandsNotSearchedThisPass=other))


def extract_reviewed_facts():
    """Export reviewed protocol facts, with assertions that pin their evidence.

    This parses data and locations; it does not evaluate any vendor JavaScript.
    Rapoo uses standard CryptoJS/OpenSSL password-based AES for its public catalog.
    PyCryptodome is only needed when those public catalog payloads are available.
    """
    def records(slug):
        p = OUT / f'{slug}-manifest.json'
        return [r for r in json.loads(p.read_text())['files'] if r['result'] == 'downloaded'] if p.exists() else []
    def source(slug, suffix):
        r = next(r for r in records(slug) if r['url'].endswith(suffix))
        raw = (ROOT / r['localPath']).read_bytes()
        assert sha(raw) == r['sha256']
        return r, raw.decode('utf-8')
    def evidence(r, text, needle, *, context=None, after=None, kind=None, field=None):
        # Every offset describes the exact retained UTF-8 segment, never an
        # implied command location inferred from a function entry.
        start = text.index(after) if after else 0
        if context:
            context_at = text.index(context, start)
            assert context.count(needle) == 1
            at = context_at + context.index(needle)
        else:
            at = text.index(needle, start)
        segment = needle.encode('utf-8')
        kind = kind or ('routine-entry' if 'function ' in needle or needle.startswith('async execute') else 'source-segment')
        result = {'url': r['url'], 'sha256': r['sha256'], 'localPath': r['localPath'],
                  'byteOffset': len(text[:at].encode('utf-8')), 'needle': needle,
                  'byteLength': len(segment), 'segmentSha256': sha(segment), 'locatorKind': kind,
                  'scope': 'Routine entry; supporting command literals are elsewhere in this routine.' if kind == 'routine-entry'
                  else 'Exact source segment identified by needle; other fields in the fact may require surrounding code.'}
        if field:
            result['valueField'] = field
        if context:
            result['context'] = {'needle': context, 'byteOffset': len(text[:context_at].encode('utf-8')),
                                 'byteLength': len(context.encode('utf-8')), 'segmentSha256': sha(context.encode('utf-8'))}
        if after:
            scope_at = text.index(after)
            result['scopeAnchor'] = {'needle': after, 'byteOffset': len(text[:scope_at].encode('utf-8')),
                                     'byteLength': len(after.encode('utf-8')), 'segmentSha256': sha(after.encode('utf-8'))}
        return result
    facts = []
    if records('akko'):
        r, text = source('akko', '/assets/driveGather-C3OVzWBc.js')
        for name, value, needle in [
            ('configuration-transport', {'api': 'sendReport', 'reportId': 4, 'reportPayloadBytes': 63, 'reply': 'inputreport', 'wiredDataChunkBytes': 56, 'receiverDataChunkBytes': 24}, 'function Ot(e,a=1,o=3)'),
            ('profile-read', {'command': 5, 'profileSelectorInFirstByte': True}, 'async function h0()'),
            ('profile-write', {'command': 6, 'method': '$o', 'offsetEncoding': 'little-endian 16-bit'}, 'await $o("06",o.profileSize'),
            ('key-matrix-read', {'defaultMatrixCommand': 7, 'currentMatrixCommand': 8}, 'async function h0()'),
            ('key-matrix-write', {'command': 9, 'method': 'Vn', 'entryBytes': 3, 'sessionStart': 1, 'sessionEnd': 2}, 'await g0("0x09",eo.value,Xt.value,_a.value)'),
            ('macro-write', {'command': 21, 'method': 'Pi', 'headerMagicHex': 'aa55', 'eventRecordBytes': 4, 'scope': 'Mouse macro uploader; requires full payload/allocator review before runtime use'}, 'function Pi(e,a,o=!1,t,l,i)'),
        ]:
            locator = evidence(r, text, needle)
            read_context = 'const e="07",a="05",o="08"'
            if name == 'profile-read':
                locator = evidence(r, text, '"05"', context=read_context, kind='command-literal', field='command')
                locator['relatedLocators'] = [evidence(r, text, 'Fo(a,1)', after='async function h0()', kind='call-site'),
                                              evidence(r, text, 'ht.profileNumber=parseInt(t[0],16)', after='async function h0()', kind='response-field-access', field='profileSelectorInFirstByte')]
            elif name == 'key-matrix-read':
                locator = evidence(r, text, '"07"', context=read_context, kind='command-literal', field='defaultMatrixCommand')
                locator['relatedLocators'] = [evidence(r, text, '"08"', context=read_context, kind='command-literal', field='currentMatrixCommand')]
            elif name == 'profile-write':
                locator = evidence(r, text, '"06"', context=needle, kind='command-literal', field='command')
            elif name == 'key-matrix-write':
                locator = evidence(r, text, '"0x09"', context=needle, kind='command-literal', field='command')
            elif name == 'macro-write':
                locator = evidence(r, text, '"15"', context='y=["00","00","15",h', after=needle, kind='command-literal', field='command')
            facts.append({'brand': 'Akko', 'name': name, 'value': value, 'evidence': locator, 'hardwareVerified': False})
        declarations = []
        for r in records('akko'):
            if '/assets/M' not in r['url']:
                continue
            text = (ROOT / r['localPath']).read_text()
            models = []
            for match in re.finditer(r'\{vid:(\d+),pid:(\d+),cid:(\d+),connectionType:(\d+)\}', text):
                v, p, c, mode = map(int, match.groups())
                models.append({'vendorId': v, 'productId': p, 'cid': c, 'connectionType': mode,
                               'byteOffset': len(text[:match.start()].encode('utf-8'))})
            fields = {}
            for field in ['profileTotalNumber', 'profileSize', 'matrixSize', 'dpigear', 'dpigearMax', 'dpigearMin', 'dpigearStep', 'macroMaxLenght']:
                match = re.search(r'\b' + field + r':(\d+(?:e\d+)?)\b', text)
                if match:
                    fields[field] = int(float(match.group(1)))
            if models:
                declarations.append({'sourceFile': r['url'].rsplit('/', 1)[-1], 'url': r['url'], 'sha256': r['sha256'], 'models': models, 'declaredCapabilities': fields, 'hardwareVerified': False})
        write_json(OUT / 'akko-device-declarations.json', {'schemaVersion': 1, 'status': 'official-source-declarations-only', 'devices': declarations})
    if any(r['url'].endswith('/enc.data') for r in records('rapoo')):
        from Crypto.Cipher import AES
        r, text = source('rapoo', '/assets/index-BUVEkzlC.js')
        key_evidence = evidence(r, text, 'Z0.AES.decrypt(s,"your-secret-key-here")')
        decoded = {}
        lineage = []
        for suffix in ['/enc.data', '/enc-map.data']:
            source_record, encrypted = source('rapoo', suffix)
            data = base64.b64decode(encrypted)
            assert data[:8] == b'Salted__'
            material = previous = b''
            while len(material) < 48:
                previous = hashlib.md5(previous + b'your-secret-key-here' + data[8:16]).digest()
                material += previous
            padded = AES.new(material[:32], AES.MODE_CBC, material[32:48]).decrypt(data[16:])
            pad = padded[-1]
            assert 1 <= pad <= 16 and padded[-pad:] == bytes([pad]) * pad
            plain = padded[:-pad]
            decoded[suffix] = json.loads(plain)
            local = Path(source_record['localPath'] + '.decoded.json')
            (ROOT / local).write_bytes(plain)
            lineage.append({'url': source_record['url'], 'encryptedSha256': source_record['sha256'], 'decodedSha256': sha(plain), 'decodedLocalPath': str(local), 'keyDerivationEvidence': key_evidence})
        mice = []
        for pid, config in decoded['/enc.data'].items():
            if config['type'] != '1':
                continue
            mice.append({'model': config['name'], 'vendorId': 9390, 'wiredProductId': int(pid),
                         'receiverProductIds': [int(d) for d, p in decoded['/enc-map.data'].items() if int(p) == int(pid)],
                         'protocolType': config['protocol'], 'featureReportId': config.get('featureReportId'),
                         'outputReportId': config.get('reportId', 6), 'dpi': config.get('dpi'),
                         'buttonPositions': [x['key'] for x in config.get('layout', [])], 'hardwareVerified': False})
        write_json(OUT / 'rapoo-device-declarations.json', {'schemaVersion': 1, 'status': 'official-source-declarations-only',
                   'sourceProductCountIncludingNonMice': len(decoded['/enc.data']), 'sourceReceiverMappingCountIncludingNonMice': len(decoded['/enc-map.data']),
                   'mouseDeclarationCount': len(mice), 'lineage': lineage, 'devices': mice})
        for name, value, needle in [
            ('transport', {'api': 'sendReport', 'defaultOutputReportId': 6, 'replyApi': 'receiveFeatureReport', 'featureReportId': 'model-declared', 'wiredPrefix': 255, 'receiverPrefix': 165, 'telinkReceiverCommandDelta': 32, 'busyReplyByte': 2}, 'async executeSendCMD(r,n)'),
            ('eeprom', {'readCommand': 164, 'writeCommand': 165, 'maxDataBytes': 24, 'writeAddressFieldBytes': 4, 'ackByte': 1}, 'read_eeprom:[164],write_eeprom:[165]'),
            ('VT_nrf54L-addresses', {'profileBases': [1536, 2560, 3584, 4608, 5632, 6656, 7680, 8704], 'relativeOffsets': {'buttonLeft': 0, 'buttonMiddle': 4, 'buttonRight': 8, 'buttonForward': 20, 'buttonBack': 24, 'polling': 640, 'dpiXTable': 648, 'dpiEnabledGear': 662, 'dpiCurrent': 664, 'dpiYTable': 712}, 'encoding': 'little-endian'}, 'xh=[1536,2560,3584,4608,5632,6656,7680,8704]'),
        ]:
            locator = evidence(r, text, needle)
            if name == 'eeprom':
                context = 'hh={get_work_mode:[162],get_firmware:[163],read_eeprom:[164],write_eeprom:[165]'
                locator = evidence(r, text, '164', context=context, kind='command-literal', field='readCommand')
                locator['relatedLocators'] = [evidence(r, text, '165', context=context, kind='command-literal', field='writeCommand')]
            elif name == 'transport':
                context = 'let a=[255];this.connectType===Y3.WirelessReceiver&&(a=[165]'
                locator['relatedLocators'] = [evidence(r, text, literal, context=context, kind='prefix-literal', field=field)
                                              for literal, field in [('255', 'wiredPrefix'), ('165', 'receiverPrefix')]]
            facts.append({'brand': 'Rapoo', 'name': name, 'value': value, 'evidence': locator, 'hardwareVerified': False})
    write_json(OUT / 'reviewed-operation-facts.json', {'schemaVersion': 1, 'status': 'source-reviewed-not-hardware-verified',
               'warning': 'Research facts are not executable adapters and must not authorize commands on unknown devices.', 'facts': facts})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--brand', choices=list(SCOPE), action='append')
    parser.add_argument('--limit', type=int, default=100)
    parser.add_argument('--max-file-mb', type=int, default=15)
    parser.add_argument('--matrix-only', action='store_true', help='Reproduce the matrix from the tracked queue projection and tracked manifests; no raw vendor artifacts or network needed.')
    args = parser.parse_args()
    if args.matrix_only:
        reconcile(use_snapshot=True)
        return
    for slug in args.brand or SCOPE:
        if args.fetch:
            print(json.dumps(fetch_brand(slug, args.limit, args.max_file_mb * 1024 * 1024)), flush=True)
        analyze_brand(slug)
    extract_reviewed_facts()
    reconcile()


if __name__ == '__main__':
    main()
