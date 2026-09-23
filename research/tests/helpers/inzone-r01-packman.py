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
SOURCE = ROOT / '.mouselab-local/brand-acquisition-20260912/two-hour-195816/inzone/extracted/8cb73e7524281905/packman-overlay.bin'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    data = SOURCE.read_bytes()
    assert sha(data) == '347ff2ed57bd9c4f782786a8a6704e89af7f2c23fd5e9e1073dddef5c921d9a4'
    count = struct.unpack_from('<I', data, 24)[0]
    assert count == 2
    cursor = 28
    entries = []
    for number in range(count):
        header_offset = cursor
        key_length, flags = struct.unpack_from('<II', data, cursor)
        cursor += 8
        assert key_length == 39 and flags == 1
        key = data[cursor:cursor + key_length * 2].decode('utf-16-le')
        cursor += key_length * 2
        assert re.fullmatch(r'!!![0-9a-fA-F-]{36}', key)
        name_length, size = struct.unpack_from('<II', data, cursor)
        cursor += 8
        assert 1 <= name_length <= 128 and size < len(data)
        name = data[cursor:cursor + name_length * 2].decode('utf-16-le')
        cursor += name_length * 2
        timestamp_hex = data[cursor:cursor + 8].hex()
        cursor += 8
        entries.append({'index': number, 'table_offset': header_offset, 'key': key, 'flags': flags,
                        'name': name, 'bytes': size, 'raw_timestamp_hex': timestamp_hex})
    assert cursor == 312
    assert [(e['name'], e['bytes']) for e in entries] == [('INZONEHub_Setup_1.0.19.0.exe', 144335024), ('Settings.ini', 1934)]
    for entry, destination in zip(entries, ['inner-hub-setup.bin', 'packman-settings.utf16.txt']):
        body = data[cursor:cursor + entry['bytes']]
        assert len(body) == entry['bytes']
        if entry['index'] == 0:
            assert body[:2] == b'MZ'
            pe = struct.unpack_from('<I', body, 0x3c)[0]
            assert body[pe:pe + 4] == b'PE\0\0'
        entry.update({'overlay_offset': cursor, 'output': str((OUT / destination).relative_to(ROOT)), 'sha256': sha(body)})
        (OUT / destination).write_bytes(body)
        cursor += entry['bytes']
    settings = (OUT / 'packman-settings.utf16.txt').read_bytes().decode('utf-16-le').lstrip('\ufeff')
    assert 'Compression=False' in settings and 'TotalFileSize=144335024' in settings
    assert data[cursor:] == b'\0\0'
    (OUT / 'packman-settings.decoded.txt').write_text(settings)
    command = [shutil.which('7z'), 'l', '-slt', str(OUT / 'inner-hub-setup.bin')]
    result = subprocess.run(command, capture_output=True, text=True, timeout=60)
    (OUT / 'inner-hub-setup.listing.txt').write_text(result.stdout)
    (OUT / 'inner-hub-setup.listing.stderr.log').write_text(result.stderr)
    record = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'source': str(SOURCE.relative_to(ROOT)),
              'source_sha256': sha(data), 'method': 'Bounded static two-entry Packman table interpretation, exact sizes and PE/settings validation',
              'table_end': 312, 'entries': entries, 'trailing_padding_hex': data[cursor:].hex(),
              'listing_command': command, 'listing_exit_code': result.returncode, 'vendor_executed': False,
              'settings_treated_as_data_only': True, 'mouse_components_expanded': False}
    (OUT / 'PACKMAN_EXTRACTION.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps(record))
    print('\n'.join(result.stdout.splitlines()[:90]))
    if result.returncode:
        raise RuntimeError('Inner static listing failed; retained exact result')


if __name__ == '__main__':
    main()
