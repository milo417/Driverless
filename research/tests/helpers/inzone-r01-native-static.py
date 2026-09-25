import datetime
import hashlib
import json
import pathlib
import re
import shutil
import struct
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01/native-static'
SOURCE = ROOT / '.mouselab-local/driver-downloads-20260910/library/packages/8cb73e7524281905-INZONE_Hub_Setup_1.0.19.0.exe'
OVERLAY = ROOT / '.mouselab-local/brand-acquisition-20260912/two-hour-195816/inzone/extracted/8cb73e7524281905/packman-overlay.bin'
INDEX = ROOT / 'output/reviews/brand-acquisition-20260912/two-hour-195816/inzone/STATIC_EXTRACTION.json'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    original = SOURCE.read_bytes()
    assert len(original) == 144916520
    assert sha(original) == '8cb73e7524281905ec3e5f52679bb757557ee069571ec8c68ceff89d0edd2540'
    index_data = INDEX.read_bytes()
    assert sha(index_data) == '7c9f163ff44d5d7b5e9acc66acec009e91c3019c123869534135b7c33b335252'
    overlay = OVERLAY.read_bytes()
    assert len(overlay) == 144337272
    assert sha(overlay) == '347ff2ed57bd9c4f782786a8a6704e89af7f2c23fd5e9e1073dddef5c921d9a4'
    OUT.mkdir(parents=True, exist_ok=True)
    offset = original.find(overlay[:4096])
    assert offset >= 0 and original[offset:offset + len(overlay)] == overlay
    pe = struct.unpack_from('<I', original, 0x3c)[0]
    assert original[pe:pe + 4] == b'PE\0\0'
    machine, count = struct.unpack_from('<HH', original, pe + 4)
    optional_size = struct.unpack_from('<H', original, pe + 20)[0]
    sections = []
    for number in range(count):
        start = pe + 24 + optional_size + number * 40
        name = original[start:start + 8].split(b'\0')[0].decode('ascii')
        size, position = struct.unpack_from('<II', original, start + 16)
        assert position + size <= len(original)
        sections.append({'name': name, 'file_offset': position, 'bytes': size})
    (OUT / 'overlay-header-4096.bin').write_bytes(overlay[:4096])
    signatures = {}
    for name, pattern in {'zip-local': b'PK\x03\x04', 'cabinet': b'MSCF', '7z': b"7z\xbc\xaf\x27\x1c",
                          'xz': b'\xfd7zXZ\0', 'compound-file': bytes.fromhex('d0cf11e0a1b11ae1')}.items():
        positions = []
        cursor = 0
        while len(positions) < 16:
            found = overlay.find(pattern, cursor)
            if found < 0:
                break
            positions.append(found)
            cursor = found + 1
        signatures[name] = {'offsets': positions, 'bounded_at': 16, 'validated_archive': False}
    strings = []
    for base, block in [(0, overlay[:65536]), (len(overlay) - 65536, overlay[-65536:])]:
        for match in re.finditer(rb'[\x20-\x7e]{6,}', block):
            text = match.group().decode('ascii')
            if any(term in text.lower() for term in ['mouse', 'inzone', '.exe', '.dll', '.msi', 'packman', '.cab', 'sony']):
                strings.append({'offset': base + match.start(), 'text': text[:512], 'encoding': 'ascii'})
        for match in re.finditer(rb'(?:[\x20-\x7e]\x00){6,}', block):
            text = match.group().decode('utf-16-le')
            if any(term in text.lower() for term in ['mouse', 'inzone', '.exe', '.dll', '.msi', 'packman', '.cab', 'sony']):
                strings.append({'offset': base + match.start(), 'text': text[:512], 'encoding': 'utf-16-le'})
    tool = shutil.which('7z')
    if not tool:
        raise RuntimeError('7z unavailable')
    command = [tool, 'x', '-so', str(SOURCE), '.rsrc/1033/version.txt']
    result = subprocess.run(command, capture_output=True, timeout=60)
    (OUT / 'outer-version-resource.txt').write_bytes(result.stdout)
    (OUT / 'outer-version-resource.stderr.log').write_bytes(result.stderr)
    record = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'source_path': str(SOURCE.relative_to(ROOT)), 'source_sha256': sha(original), 'source_bytes': len(original),
              'pe_machine': hex(machine), 'sections': sections,
              'overlay_path': str(OVERLAY.relative_to(ROOT)), 'overlay_sha256': sha(overlay), 'overlay_bytes': len(overlay),
              'overlay_source_offset': offset, 'overlay_exactly_matches_original': True,
              'header4096_sha256': sha(overlay[:4096]), 'header64_hex': overlay[:64].hex(),
              'signature_observations': signatures, 'bounded_header_footer_strings': strings,
              'version_resource': {'command': command, 'exit_code': result.returncode,
                                   'bytes': len(result.stdout), 'sha256': sha(result.stdout)},
              'prior_inner_listing': {'source': str(INDEX.relative_to(ROOT)), 'exit_code': 2, 'rerun': False},
              'mouse_components_expanded': False, 'vendor_executed': False, 'originals_modified': False}
    (OUT / 'NATIVE_STATIC.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps(record))
    if result.returncode:
        raise RuntimeError('Version resource extraction failed; retained result')
    print(result.stdout.decode('utf-8', errors='replace'))


if __name__ == '__main__':
    main()
