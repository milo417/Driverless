"""Extract internal-record evidence and independent source vectors."""
from pathlib import Path
import hashlib
import json
import struct

import capstone
import pefile

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/acer-r01'
BASE = ROOT / '.mouselab-local/brand-acquisition-20260912/two-hour-195816/acer/applications/quartermaster-1.0.0.5.11'
data = (BASE / 'PredatorQuarterMaster.exe').read_bytes()
digest = hashlib.sha256(data).hexdigest()
assert digest == '3b3539fe21759fc6123c02718714279fe396ef48829657d6e20691c36c3c223b'
pe = pefile.PE(data=data)
base = pe.OPTIONAL_HEADER.ImageBase
fields = [
    ('DoubleClickTime', 0, 0x6c3534, 0x484a79),
    ('MouseSpeed', 2, 0x6c3554, 0x484aa2),
    ('PointerPrecision', 4, 0x6c3570, 0x484acc),
    ('ScorllPage', 6, 0x6c3594, 0x484af6),
    ('WheelScorlllinse', 8, 0x6c35b0, 0x484b1f),
    ('StageActive', 10, 0x6c35e4, 0x484b6a),
]
evidence = []
for name, offset, string_va, store_va in fields:
    string = pe.get_data(string_va - base, len(name) + 1)
    assert string == name.encode() + b'\0'
    store = pe.get_data(store_va - base, 4)
    assert store == bytes([0x66, 0x89, 0x45, 0xf0 + offset])
    evidence.append({'name': name, 'offset': offset, 'width': 2, 'endian': 'little', 'stringVa': hex(string_va), 'stringFileOffset': pe.get_offset_from_rva(string_va-base), 'stringHex': string.hex(), 'storeVa': hex(store_va), 'storeFileOffset': pe.get_offset_from_rva(store_va-base), 'storeHex': store.hex()})
end = pe.get_offset_from_rva(0x484a20-base)
start_offset = data.rfind(b'\x55\x8b\xec', end-512, end)
assert start_offset >= 0
start = base + pe.get_rva_from_offset(start_offset)
md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
code = pe.get_data(start-base, 0x484bbf-start)
lines = [f'{va:08x} {op:8} {args}' for va, _, op, args in md.disasm_lite(code, start)]
(OUT / 'NATIVE_SYSTEM_RECORD.txt').write_text(f'SHA256 {digest}\nSTART {start:#x}\n' + '\n'.join(lines) + '\n')
profile_bytes = (BASE / 'DefaultData/DefaultGame.json').read_bytes()
assert hashlib.sha256(profile_bytes).hexdigest() == 'ea9cd17aaf3d41ff7d492f51df2eb18120484fbcd526ca954eb8cfc5eba15eee'
vectors = []
for i, device in enumerate(json.loads(profile_bytes)['Device']):
    if device['DeviceBasicInfo']['DeviceType'] != 'mouse':
        continue
    values = [device['SystemStages'][x[0]] for x in fields[:5]] + [device['ReportStages']['StageActive']]
    vectors.append({'templateIndex': i, 'values': values, 'expectedHex': struct.pack('<6H', *values).hex(), 'dpiX': [x['StageDPIX'] for x in device['DPIStages']['StageDPIs']], 'dpiY': [x['StageDPIY'] for x in device['DPIStages']['StageDPIs']], 'assignments': [x['Assignment'] for x in device['KeyList']]})
ui = next(x for x in json.loads((OUT / 'UI_EVIDENCE.json').read_text()) if x['path'] == 'Skin/XML/DeviceXml/AYX.xml')
rate_elements = [x for x in ui['elements'] if 'name="polling_rate_option_' in x['tag']]
result = {'classification': 'source-derived internal memory record; no captured HID packets', 'sourceSha256': digest, 'profileSha256': hashlib.sha256(profile_bytes).hexdigest(), 'length': 12, 'fields': evidence, 'vectors': vectors, 'copyRange': ['0x484b76', '0x484bac'], 'transportBinding': None, 'uiRates': {'path': ui['path'], 'sha256': ui['sha256'], 'elements': rate_elements}}
encoded = json.dumps(result, indent=2) + '\n'
(OUT / 'INTERNAL_RECORD_EVIDENCE.json').write_text(encoded)
(ROOT / 'research/tests/fixtures/acer-r01-native-evidence.json').write_text(encoded)
print('Verified six native word stores; derived five vectors. Function start:', hex(start))
