import datetime
import hashlib
import json
import pathlib
import struct

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01/native-static'


def main():
    source = json.loads((OUT / 'MOUSE_METHOD_BODIES.json').read_text())
    assembly = (OUT / 'inzonehub.dll').read_bytes()
    assert hashlib.sha256(assembly).hexdigest() == source['assembly_sha256']
    methods = {method['token']: {**method, 'type': record['name']}
               for record in source['selected_types'] for method in record['methods']}
    proofs = []

    def prove(identifier, token, pattern, interpretation, expected_count=1):
        method = methods[token]
        body = bytes.fromhex(method['il_hex'])
        assert assembly[method['il_offset']:method['il_offset'] + len(body)] == body
        needle = bytes.fromhex(pattern)
        offsets = []
        start = 0
        while True:
            position = body.find(needle, start)
            if position < 0:
                break
            offsets.append(position)
            start = position + len(needle)
        assert len(offsets) == expected_count, (identifier, offsets)
        proofs.append({'id': identifier, 'method_token': token, 'type': method['type'], 'method': method['name'],
                       'il_sha256': method['il_sha256'], 'pattern_hex': needle.hex(), 'il_relative_offsets': offsets,
                       'assembly_file_offsets': [method['il_offset'] + value for value in offsets],
                       'interpretation': interpretation, 'execution': 'none; static instruction-byte interpretation'})

    prove('dpi-encode', '0x060023e9', '02 28 da 23 00 06 1f 32 59 1f 32 5b d1',
          'ldarg.0; call get_Dpi; ldc.i4.s 50; sub; ldc.i4.s 50; div; conv.u2 => UInt16((DPI-50)/50).', 2)
    prove('dpi-decode', '0x060023ea', '1f 32 5a 1f 32 58 d1 28 db 23 00 06',
          'ldc.i4.s 50; mul; ldc.i4.s 50; add; conv.u2; call set_Dpi => code*50+50.', 2)
    prove('save-command', '0x060010e6', '03 6f b5 0f 00 06 20 20 50 00 00 fe 01 2a',
          'Argument command-index compared to 0x5020. Low command byte 0x20, high index byte 0x50.')
    prove('device-info-length', '0x060023c4', '03 20 a0 00 00 00 33 03 1f 12 2a 05 2a',
          'GET command 0xA0 takes the branch returning 0x12 (18) payload bytes.')
    prove('packet-four-header-bytes', '0x06000fbf', '1a 8d 73 02 00 01',
          'ldc.i4.4; newarr creates the four-byte header; subsequent stores use command,index,packet,length.')
    prove('save-max-part', '0x06002413', '18 2a',
          'ldc.i4.2; ret. Maximum save packet part is 2, consistent with three parts numbered 0,1,2.')
    prove('save-three-way-dispatch', '0x06002414', '45 03 00 00 00',
          'switch with three targets dispatches packet parts in SaveToProfile.GetParam.')
    result = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'assembly_sha256': source['assembly_sha256'],
              'methods_source': 'MOUSE_METHOD_BODIES.json', 'proofs': proofs,
              'desktop_transport_proven': False, 'desktop_persistence_proven': False, 'hardware_tested': False}
    (OUT / 'NATIVE_MOUSE_PROOFS.json').write_text(json.dumps(result, indent=2) + '\n')
    fixtures = {'kind': 'static-IL-evidence-not-device-capture', 'assembly_sha256': source['assembly_sha256'],
                'web_source_sha256': '08a7f4f6e49b3cc3179ad3d096ae51b4c01c134d5aaa14836ca3197ef8116e86',
                'proofs': proofs, 'independent_vectors': [
                    {'dpi': 100, 'code_le': [1, 0]}, {'dpi': 800, 'code_le': [15, 0]},
                    {'dpi': 1600, 'code_le': [31, 0]}, {'dpi': 30000, 'code_le': [87, 2]}]}
    (ROOT / 'research/tests/fixtures/inzone-r01-native-proof.json').write_text(json.dumps(fixtures, indent=2) + '\n')
    print(json.dumps({'proofs': len(proofs), 'matched_byte_ranges': sum(len(p['assembly_file_offsets']) for p in proofs),
                      'assembly_sha256': source['assembly_sha256'], 'vendor_executed': False}))


if __name__ == '__main__':
    main()
