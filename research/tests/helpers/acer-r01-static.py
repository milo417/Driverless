"""Read the selected local application; never execute vendor code."""
from pathlib import Path
import datetime
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET

import pefile

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / '.mouselab-local/brand-acquisition-20260912/two-hour-195816/acer/applications/quartermaster-1.0.0.5.11'
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/acer-r01'
MANIFEST = ROOT / 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/acer-r01/SOURCES.json'
EXPECTED = 'c9a54a23ff5275ee1f60c8cb5bade35932b000076119c755aa637a1c6c7132bb'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save(name, value):
    (OUT / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')


def main():
    manifest = MANIFEST.read_bytes()
    assert sha(manifest) == EXPECTED, 'Frozen manifest mismatch'
    OUT.mkdir(parents=True, exist_ok=True)
    index = []
    cache = {}

    def read(rel):
        data = (BASE / rel).read_bytes()
        digest = sha(data)
        index.append({'path': str((BASE / rel).relative_to(ROOT)), 'bytes': len(data), 'sha256': digest})
        if digest in cache:
            return cache[digest], True
        cache[digest] = data
        return data, False

    main_bytes, _ = read('PredatorQuarterMaster.exe')
    assert sha(main_bytes) == '3b3539fe21759fc6123c02718714279fe396ef48829657d6e20691c36c3c223b'
    pe = pefile.PE(data=main_bytes)
    strings = {}
    selected = re.compile(r'Cestus|\b(?:AYG|AYO|AYX|AZ4)\b|DPIStages|StageDPI|StageCount|StageActive|ReportStages|Assignment|DeviceBasicInfo|DeviceNUMInfo|HidD_(?:GetFeature|SetFeature)|vid_|pid_|\.pdb$', re.I)
    for encoding, pattern in [('ascii', rb'[\x20-\x7e]{4,}'), ('utf-16le', rb'(?:[\x20-\x7e]\x00){4,}')]:
        for match in re.finditer(pattern, main_bytes):
            value = match.group().decode(encoding)
            if selected.search(value):
                record = strings.setdefault(value, {'text': value, 'encoding': encoding, 'offsets': [], 'vas': []})
                record['offsets'].append(hex(match.start()))
                record['vas'].append(hex(pe.OPTIONAL_HEADER.ImageBase + pe.get_rva_from_offset(match.start())))
    imports = [{'dll': mod.dll.decode(), 'symbols': [{'name': imp.name.decode() if imp.name else None, 'va': hex(imp.address)} for imp in mod.imports]} for mod in pe.DIRECTORY_ENTRY_IMPORT]
    save('NATIVE_ANCHORS.json', {'sourceSha256': sha(main_bytes), 'imageBase': hex(pe.OPTIONAL_HEADER.ImageBase), 'strings': list(strings.values()), 'imports': imports})

    profiles = []
    for rel in ['DefaultData/DefaultGame.json'] + [f'DefaultData/Default_Game{i}.json' for i in range(1, 6)]:
        data, duplicate = read(rel)
        if duplicate:
            profiles.append({'path': rel, 'sha256': sha(data), 'duplicate': True})
            continue
        parsed = json.loads(data)
        mice = []
        for position, device in enumerate(parsed['Device']):
            if device.get('DeviceBasicInfo', {}).get('DeviceType') == 'mouse':
                mice.append({'position': position, 'data': device})
        profiles.append({'path': rel, 'sha256': sha(data), 'mouseTemplates': mice, 'totalDeviceTemplates': len(parsed['Device'])})
        if rel == 'DefaultData/DefaultGame.json':
            (ROOT / 'research/tests/fixtures/acer-r01-default-game.json').write_bytes(data)
    save('PROFILE_EVIDENCE.json', profiles)

    ui = []
    for rel in ['Skin/mousedevice.xml', 'Skin/XML/DeviceXml/mousedevice.xml', 'Skin/XML/DeviceXml/AZ4.xml', 'Skin/XML/DeviceXml/AYX.xml', 'Skin/XML/DeviceXml/AYO.xml', 'Skin/XML/DeviceXml/AYG.xml', 'Skin/acroxdeviceset.xml', 'Skin/lan_en.xml']:
        data, duplicate = read(rel)
        if duplicate:
            continue
        text = data.decode('utf-8-sig')
        elements = []
        for match in re.finditer(r'<(?:Option|Slider|Edit|CheckBox|Label|Text)\b[^>]*>', text, re.S):
            tag = match.group()
            if re.search(r'DPI|polling_rate|Polling_Rate|mouse_key_(?:left|right|middle|forward|back|DPI)|device_disconnect|\b(?:100|200|6400|16000|19000)\b', tag):
                elements.append({'line': text[:match.start()].count('\n') + 1, 'tag': tag})
        ui.append({'path': rel, 'sha256': sha(data), 'elements': elements})
    save('UI_EVIDENCE.json', ui)
    save('SOURCE_INDEX.json', {'atUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'manifest': {'path': str(MANIFEST.relative_to(ROOT)), 'sha256': EXPECTED}, 'command': [sys.executable, *sys.argv], 'sources': index, 'installerAndArchiveChecks': 'Inherited from frozen manifest; not repeated', 'deduplication': 'Equal SHA aliases are parsed once'})
    for profile in profiles:
        print('PROFILE', profile['path'], profile['sha256'], 'duplicate' if profile.get('duplicate') else '')
        for item in profile.get('mouseTemplates', []):
            d = item['data']
            print('MOUSE', item['position'], 'DPI', [s['StageDPIX'] for s in d['DPIStages']['StageDPIs']], 'stageCountRaw', d['DPIStages']['StageCount'], 'rateRaw', d['ReportStages']['StageActive'], 'keys', len(d['KeyList']))
    print('NATIVE', [(x['text'], x['offsets'][0], x['vas'][0]) for x in strings.values()])
    print('SOURCES', len(index))


if __name__ == '__main__':
    main()
