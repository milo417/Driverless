"""Bounded, read-only PE disassembly."""
from pathlib import Path
import hashlib
import json
import re
import sys

import capstone
import pefile

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/acer-r01'
SOURCE = ROOT / '.mouselab-local/brand-acquisition-20260912/two-hour-195816/acer/applications/quartermaster-1.0.0.5.11/PredatorQuarterMaster.exe'
data = SOURCE.read_bytes()
digest = hashlib.sha256(data).hexdigest()
assert digest == '3b3539fe21759fc6123c02718714279fe396ef48829657d6e20691c36c3c223b'
pe = pefile.PE(data=data)
base = pe.OPTIONAL_HEADER.ImageBase
md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
md.skipdata = True

if len(sys.argv) == 3:
    start, length = int(sys.argv[1], 0), int(sys.argv[2], 0)
    assert 0 < length <= 16384
    raw = pe.get_data(start - base, length)
    lines = [f'{va:08x} {size:2} {op:8} {args}' for va, size, op, args in md.disasm_lite(raw, start)]
    path = OUT / f'NATIVE_RANGE_{start:x}.txt'
    path.write_text(f'SHA256 {digest}\nVA {start:#x} LENGTH {length:#x}\n' + '\n'.join(lines) + '\n')
    print(path.relative_to(ROOT))
else:
    anchors = json.loads((OUT / 'NATIVE_ANCHORS.json').read_text())
    targets = {}
    wanted = {'DPIStages', 'StageActive', 'StageDPIs', 'StageDPIX', 'StageDPIY', 'StageCount', 'ReportStages', 'Assignment', 'DefaultAssignment', 'DeviceNUMInfo', 'DeviceBasicInfo', 'Cestus335', 'Cestus350', 'Cestus330', 'Cestus 320', 'Cestus 335', 'Cestus 350', 'Cestus 330'}
    for item in anchors['strings']:
        if item['text'] in wanted:
            for va in item['vas']:
                targets[int(va, 16)] = item['text']
    text = next(s for s in pe.sections if s.Name.startswith(b'.text'))
    instructions = list(md.disasm_lite(text.get_data(), base + text.VirtualAddress))
    matches = []
    excerpts = []
    counts = {}
    for i, (va, size, op, args) in enumerate(instructions):
        for value in re.findall(r'0x[0-9a-f]+', args):
            target = int(value, 16)
            if target not in targets:
                continue
            label = targets[target]
            matches.append({'label': label, 'target': hex(target), 'va': hex(va), 'instruction': op + ' ' + args})
            counts[label] = counts.get(label, 0) + 1
            if counts[label] <= 3:
                excerpts.append('\nLABEL ' + label + ' TARGET ' + hex(target) + '\n' + '\n'.join(f'{a:08x} {n:2} {p:8} {s}' for a, n, p, s in instructions[max(0, i-12):i+24]))
    (OUT / 'NATIVE_XREFS.json').write_text(json.dumps({'sourceSha256': digest, 'command': [sys.executable, *sys.argv], 'matches': matches}, indent=2) + '\n')
    (OUT / 'NATIVE_DISASSEMBLY.txt').write_text('SHA256 ' + digest + '\n' + '\n'.join(excerpts) + '\n')
    print('XREF_COUNTS', counts)
    for label in wanted:
        print(label, [x['va'] for x in matches if x['label'] == label][:12])
