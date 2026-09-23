from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/realforce-r01'
FIXTURES = ROOT / 'research/tests/fixtures'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def full(prefix, fill=0):
    data = bytes.fromhex(prefix)
    assert len(data) <= 65
    return (data + bytes([fill]) * (65 - len(data))).hex()


def main():
    manifest_path = ROOT / 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/realforce-r01/SOURCES.json'
    manifest_bytes = manifest_path.read_bytes()
    assert digest(manifest_bytes) == 'aed0706a0b6cb47023bc13dd6f83f9b5d1d4c28370d5053de968d20bd286c473'
    manifest = json.loads(manifest_bytes)
    native = json.loads((OUT / 'MAC_MOUSE_NATIVE.json').read_text())
    packer = json.loads((OUT / 'MAC_SHARED_MOUSE_PACKER.json').read_text())[0]
    constructor = next(item for item in native if item['virtualAddress'] == '0x100070910')
    closure = next(item for item in native if item['virtualAddress'] == '0x100070da0')
    source = Path(manifest['applicationEntries'][0]['path']).read_bytes()
    assert digest(source) == manifest['applicationEntries'][0]['sha256']
    slices = {}
    for name, item in [('constructor', constructor), ('dpiClosure', closure), ('dpiPacker', packer)]:
        data = bytes.fromhex(item['bytesHex'])
        assert source[item['fileOffset']:item['fileOffset'] + len(data)] == data
        slices[name] = {k: item[k] for k in ['virtualAddress', 'fileOffset', 'bytesHex', 'inputSha256']}
        slices[name]['sliceSha256'] = digest(data)
    profiles = []
    for item in json.loads((OUT / 'MOUSE_PROFILE_SOURCE_INDEX.json').read_text()):
        if item['member'] != 'Profile.xml':
            continue
        source_path = ROOT / item['output']
        data = source_path.read_bytes()
        assert digest(data) == item['sha256']
        model = 'm01u' if 'M01U1101' in item['parent'] else 'm02u'
        target = FIXTURES / f'realforce-r01-{model}-profile.xml'
        target.write_bytes(data)
        profiles.append({**item, 'fixture': str(target.relative_to(ROOT))})
    # Literal, source-derived test packets; these are not hardware captures.
    packets = {
        'get120': full('00 aa aa 05 00 00'),
        'get130': full('00 aa aa 06 00 00'),
        'dpiStage2EnabledCode23': full('00 aa aa 50 00 03 02 00 17'),
        'dpiStage2DisabledCode23': full('00 aa aa 50 00 03 02 01 17'),
        'macDpiStage2EnabledCode23': full('12 aa aa 50 00 03 02 00 17'),
        'swap': full('00 aa aa 10 00 01 01'),
        'lod3': full('00 aa aa 51 00 01 03'),
        'poll500': full('00 aa aa 52 00 01 02'),
        'poll125': full('00 aa aa 52 00 01 08'),
        'save': full('00 aa aa 04 00 00'),
        'ackDpi': full('00 55 55 50 00 00 00', 0xa5),
        'ackLod': full('00 55 55 51 00 00 00', 0xa5),
        'ackPoll': full('00 55 55 52 00 00 00', 0xa5),
        'settings120': full('00 55 55 05 00 00 15 00 01 02 03 04 05 06 07 08 09 00 03 01 07 00 17 00 77 02 03 02', 0xa5),
        'settings130': full('00 55 55 06 00 00 32 00 01 02 03 04 05 06 07 08 09 00 03 01 07 00 17 00 77 02 03 02 10 11 12 13 14 15 16 17 20 21 22 23 24 25 30 31 32 33 34 35 36 37 01 00 04 05 06 1e e7', 0xa5),
    }
    fixture = {
        'schemaVersion': 1,
        'manifestSha256': digest(manifest_bytes),
        'nativeSlices': slices,
        'profiles': profiles,
        'packets': packets,
        'packetProvenance': {
            'kind': 'manually-transcribed-source-derived-synthetic',
            'hardwareCapture': False,
            'getAndResponseLayout': 'win-library-il.log / RealforceMouse::CMD_GetMouseSettingsV120, CMD_GetMouseSettingsV130',
            'dpiPayload': 'MAC_SHARED_MOUSE_PACKER.json / VA 0x100070dc0, win-library-il.log / CMD_SetSensorDpiSetting',
            'dpiEnableAndCode': 'win-r2-il.log / FunctionMSensorSetting::SendDpiSettingCommand, UpdateDpiSetting',
            'headerDifference': 'Windows builder byte0=0; native Mac packer byte0=0x12',
            'responseValues': 'Explicit illustrative field values with 0xa5 padding and v130 opaque byte 0xe7',
        },
    }
    path = FIXTURES / 'realforce-r01-evidence.json'
    path.write_text(json.dumps(fixture, indent=2) + '\n')
    print(json.dumps({'fixture': str(path.relative_to(ROOT)), 'sha256': digest(path.read_bytes()),
        'nativeSlicesVerified': len(slices), 'sourceProfilesCopied': len(profiles),
        'hardwareCaptures': 0}, indent=2))


if __name__ == '__main__':
    main()
