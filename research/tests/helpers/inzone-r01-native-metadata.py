import datetime
import hashlib
import json
import pathlib
import re
import struct

import pefile

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01/native-static'


def main():
    data = (OUT / 'inzonehub.dll').read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    assert digest == '77082a578f25b2ef6722e256fd7f53de0d69678a8c852a7aaf4e8f569c542a5f'
    pe = pefile.PE(data=data, fast_load=True)
    cli = pe.get_offset_from_rva(pe.OPTIONAL_HEADER.DATA_DIRECTORY[14].VirtualAddress)
    metadata_rva, metadata_length = struct.unpack_from('<II', data, cli + 8)
    base = pe.get_offset_from_rva(metadata_rva)
    assert data[base:base + 4] == b'BSJB'
    version_length = struct.unpack_from('<I', data, base + 12)[0]
    cursor = base + 16 + ((version_length + 3) & ~3)
    stream_count = struct.unpack_from('<H', data, cursor + 2)[0]
    cursor += 4
    streams = {}
    for _ in range(stream_count):
        relative, length = struct.unpack_from('<II', data, cursor)
        cursor += 8
        end = data.index(0, cursor)
        name = data[cursor:end].decode('ascii')
        cursor = (end + 4) & ~3
        assert relative + length <= metadata_length
        streams[name] = {'offset': base + relative, 'bytes': length}
    tables = streams['#~']['offset']
    heaps = data[tables + 6]
    valid = struct.unpack_from('<Q', data, tables + 8)[0]
    cursor = tables + 24
    rows = {}
    for table in range(64):
        if valid & 1 << table:
            rows[table] = struct.unpack_from('<I', data, cursor)[0]
            cursor += 4

    def index(table):
        return 2 if rows.get(table, 0) < 65536 else 4

    def coded(bits, choices):
        return 2 if max(rows.get(table, 0) for table in choices) < 1 << (16 - bits) else 4

    strings = 4 if heaps & 1 else 2
    guid = 4 if heaps & 2 else 2
    blob = 4 if heaps & 4 else 2
    sizes = {
        0: 2 + strings + guid * 3,
        1: coded(2, [0, 26, 35, 1]) + strings * 2,
        2: 4 + strings * 2 + coded(2, [2, 1, 27]) + index(4) + index(6),
        3: index(4), 4: 2 + strings + blob, 5: index(6),
        6: 8 + strings + blob + index(8),
    }
    offsets = {}
    for table in range(7):
        offsets[table] = cursor
        cursor += rows.get(table, 0) * sizes[table]
    assert cursor <= tables + streams['#~']['bytes']

    def uint(offset, width):
        return int.from_bytes(data[offset:offset + width], 'little')

    def string(identifier):
        assert identifier < streams['#Strings']['bytes']
        start = streams['#Strings']['offset'] + identifier
        return data[start:data.index(0, start)].decode('utf-8')

    # Independently corroborate type and method-list boundaries with Mono's successful type table.
    mono_types = []
    for match in re.finditer(r'^(\d+): (.+) \(flist=(\d+), mlist=(\d+),', (OUT / 'typedefs.txt').read_text(), re.MULTILINE):
        mono_types.append({'row': int(match[1]), 'name': match[2], 'field_start': int(match[3]), 'method_start': int(match[4])})
    assert len(mono_types) == rows[2]
    for record in mono_types:
        start = offsets[2] + (record['row'] - 1) * sizes[2]
        name_id = uint(start + 4, strings)
        namespace_id = uint(start + 4 + strings, strings)
        method_start = uint(start + sizes[2] - index(6), index(6))
        assert method_start == record['method_start']
        raw_name = string(name_id)
        module_alias = record['row'] == 1 and record['name'] == '(null)' and raw_name == '<Module>'
        assert module_alias or record['name'].endswith(raw_name), (record['row'], record['name'], raw_name)
        record['metadata_row_offset'] = start
        record['namespace'] = string(namespace_id)
    assert rows[6] == 10556
    selected = []
    for number, record in enumerate(mono_types):
        name = record['name']
        if not (name.startswith('PCWidget.Communication.Mouse') or name in [
            'PCWidget.Communication.KeyboardMousePacketBase', 'PCWidget.Communication.KeyboardMousePacket',
            'PCWidget.Communication.KeyboardMouseSetResponsePacket', 'PCWidget.Communication.KeyboardMousePacketValue']):
            continue
        end = mono_types[number + 1]['method_start'] if number + 1 < len(mono_types) else rows[6] + 1
        methods = []
        for row in range(record['method_start'], end):
            start = offsets[6] + (row - 1) * sizes[6]
            rva = uint(start, 4)
            method_name = string(uint(start + 8, strings))
            item = {'token': f'0x{0x06000000 + row:08x}', 'name': method_name,
                    'metadata_row_offset': start, 'rva': rva}
            if rva:
                body = pe.get_offset_from_rva(rva)
                flags = data[body] & 3
                if flags == 2:
                    code_size, header_size = data[body] >> 2, 1
                else:
                    assert flags == 3
                    header_size = (uint(body, 2) >> 12) * 4
                    code_size = uint(body + 4, 4)
                    assert header_size >= 12
                il = data[body + header_size:body + header_size + code_size]
                assert len(il) == code_size and code_size < 65536
                item.update({'body_offset': body, 'il_offset': body + header_size,
                             'il_bytes': code_size, 'il_sha256': hashlib.sha256(il).hexdigest(), 'il_hex': il.hex()})
            methods.append(item)
        selected.append({**record, 'methods': methods})
    result = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'assembly_sha256': digest,
              'metadata_file_offset': base, 'streams': streams, 'table_rows': rows,
              'parsed_types_corroborated_with_monodis': len(mono_types), 'method_count': rows[6],
              'selected_types': selected, 'scope': 'Mouse and directly reused packet framing; no IL execution or general decompilation',
              'vendor_executed': False}
    (OUT / 'MOUSE_METHOD_BODIES.json').write_text(json.dumps(result, indent=2) + '\n')
    for record in selected:
        print(record['name'])
        print('; '.join(method['token'] + ' ' + method['name'] for method in record['methods']))


if __name__ == '__main__':
    main()
