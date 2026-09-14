#!/usr/bin/env python3
"""Offline KO-ONE vendor-source locator; no network, HID, JS execution or writes to source.

Generates fingerprints and UTF-8 half-open byte spans, not redistributed vendor code.
"""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT = Path('/Users/milo/Projects/Unsorted/OpenLock/TD013_KO-ONE_8K/01_panel/webhub_original')
METHODS = '''setReport getReport getFirmwareVersion getProfileID getDPIStageInfo
setDPIStageInfo getActiveDPI setActiveDPI setActiveDPIValue setDPIStageNum
getDebounceTime setDebounceTime getLOD setLOD getMotionSync setMotionSync
getSleepTime setSleepTime
getDPIXYOnOff setDPIXYOnOff getAngleSnap setAngleSnap getAngleTune setAngleTune
getHyperMode setHyperMode getRippleControl setRippleControl getFixedFPSState
setFixedFPSState SetButton GetButton SetButtonByDeviceID GetButtonByDeviceID GetMacroDataSize GetMacroData
retrySetGet retrySetGetCheckHeader enterBL erase programByDataParams exitBL'''.split()

def digest(data):
    return hashlib.sha256(data).hexdigest()

def span(data, start, end):
    return {'byteStart': start, 'byteEndExclusive': end,
            'spanSha256': digest(data[start:end])}

def locate(data, needle, length=600):
    start = data.index(needle.encode())
    return span(data, start, min(start + length, len(data)))

def generate(source):
    files = {'protocol': 'static/js/index-c5041b6c.js',
             'ui': 'static/js/index-051d0db7.js', 'models': 'Config/env-models.json',
             'r11Capture': '../../02_protocol/live_capture.json'}
    blobs = {key: (source / path).read_bytes() for key, path in files.items()}
    refs = {}
    for name in METHODS:
        marker = ('we(this,"' + name + '"').encode()
        start = blobs['protocol'].index(marker)
        end = blobs['protocol'].find(b'we(this,"', start + len(marker))
        if name == 'exitBL':
            end = blobs['protocol'].index(b'var t=this;if(t.hidIndex=', start)
        assert end > start
        refs[name] = {'source': 'protocol', **span(blobs['protocol'], start, end)}
    needles = {
        'constructor-defaults': ('protocol', 't.hidIndex=0,t.wiredMouseDeviceID=2', 350),
        'model-routing': ('protocol', 'a=(f,u)=>He(void 0,null,function*(){for(let g=1;g<n.length;g++)', 4400),
        'new-protocol-routing': ('protocol', 'if(Jr.isNewProtocol=p.IsNewProtocol=="1",Te==""', 1200),
        'debounce-ui-range': ('ui', 'i(va,{value:n(e).debounceSelectValue', 340),
        'lod-ui-decode': ('ui', 'let w=yield e.cardData.hidHelper.getLOD', 200),
        'dpi-ui-range': ('ui', 'sa=(a,t,c)=>', 1200),
        'dpi-ui-switch-and-table': ('ui', 'gi=(a,t)=>', 1300),
        'dpi-ui-read': ('ui', 'Ht=()=>', 850),
        'profile-ui-read': ('ui', 't=yield e.cardData.hidHelper.getProfileID();for(;t<1;)', 250),
        'macro-ui-read': ('ui', 'Tt=a=>', 1300),
        'button-ui-read': ('ui', 'Rt=(a,t)=>', 1000),
        'button-query-default': ('ui', 'default:t=255,l=10;break}return[t,c,l]', 37),
        'sleep-commit-and-slider-stub': ('ui', 'ti=()=>v(this,null,function*(){yield e.cardData.hidHelper.setSleepTime', 310),
        'performance-ui-setters': ('ui', 'oi=a=>v(this,null,function*(){yield e.cardData.hidHelper.setAngleSnap', 305),
        'sleep-ui-range': ('ui', 'i(va,{value:n(e).sleepTimeSelectValue', 365),
        'sleep-ui-decode': ('ui', 'let f=yield e.cardData.hidHelper.getSleepTime', 510),
        'angle-tune-ui-decode': ('ui', 'let b=yield e.cardData.hidHelper.getAngleTune', 145),
        'angle-tune-ui-range': ('ui', 'i(va,{value:n(e).angleTuneSelectValue', 355),
        'motion-sync-ui-switch': ('ui', 'i(Ve,{"rail-style":Ie,value:n(e).MotionSyncActive', 200),
        'angle-snap-ui-switch': ('ui', 'i(Ve,{"rail-style":Ie,value:n(e).AngleSnapActive', 255),
        'motion-sync-notification': ('ui', 'a.toLocaleLowerCase().includes("04 0f")', 103),
        'button-enum': ('protocol', 'qfe=(e=>(e[e.NA1=0]', 1000),
        'button-action-type-enum': ('protocol', 'ehe=(e=>(e[e.OFF=0]', 650),
        'button-enum-export': ('protocol', 'ehe as ag,qfe as ah', 18),
        'button-enum-import': ('ui', 'ag as q,ah as U', 14),
        'button-name-to-id': ('ui', 'kt=a=>', 381),
        'button-basic-action-builder': ('ui', 'Ct=a=>', 800),
        'button-set-and-refresh': ('ui', 'Wt=(a,t,c)=>', 269),
        'button-read-label-decode': ('ui', 'be=(a,t,c)=>', 860),
        'button-refresh-five': ('ui', 'Ft=()=>', 620),
        'button-menu-dispatch': ('ui', 'jt=a=>', 349),
        'button-render-five': ('ui', 'Rt("btnLeft",s)', 2150),
    }
    for key, (file_id, needle, length) in needles.items():
        refs[key] = {'source': file_id, **locate(blobs[file_id], needle, length)}
    models = json.loads(blobs['models'])
    assert models[1]['ModelEN'] == 'KO-ONE'
    refs['koone-model'] = {'source': 'models', **span(blobs['models'], 0, len(blobs['models']))}
    # Locate whole legacy objects without relying on formatting or copying the capture.
    capture_text = blobs['r11Capture'].decode()
    decoder = json.JSONDecoder()
    legacy = []
    for name in ('GetButton', 'GetButtonByDeviceID'):
        name_at = capture_text.index('"name": "' + name + '"')
        start = capture_text.rfind('{', 0, name_at)
        value, consumed = decoder.raw_decode(capture_text[start:])
        assert value['name'] == name
        byte_start = len(capture_text[:start].encode())
        byte_end = len(capture_text[:start + consumed].encode())
        refs['r11-' + name] = {'source': 'r11Capture', **span(blobs['r11Capture'], byte_start, byte_end)}
        legacy.append({'reference': 'r11-' + name, 'query': value['query'],
                       'responseHeader': value['resp_hdr'],
                       'limitation': 'Historical profile/button0 query; not a current profile1 five-button binding read'})
    operations = []
    for name, page, read, write, values, decoding in [
        ('debounce', 0, 0x88, 8, list(range(9)), 'response[7] milliseconds; UI 0..8 step1'),
        ('lod', 1, 0x88, 8, [135, 1, 2], '135 => 0.7mm; 1 => 1mm; 2 => 2mm'),
        ('motion-sync', 1, 0x89, 9, [0, 1], 'response[7] equals1 => enabled'),
        ('dpi-xy', 1, 0x8d, 13, [0, 1], 'response[7] equals1 => enabled'),
        ('angle-snap', 1, 0x84, 4, [0, 1], 'response[7] equals1 => enabled'),
        ('ripple-control', 1, 0x8a, 10, [0, 1], 'response[7] equals1 => enabled'),
        ('hyper-mode', 1, 0x8b, 11, [0, 1], 'response[7] equals1 => enabled'),
        ('active-dpi', 1, 0x82, 2, list(range(1, 6)), 'current exact firmware/profile1: one-based; historical profile0 differs'),
    ]:
        operations.append({'name': name,
            'readRequest64': [0, 0, 2, 2, page, read, 1] + [0] * 57,
            'writeLayout': [0, 0, 2, 2, page, write, 1, 'value', '56 zero bytes'],
            'values': values, 'decode': decoding, 'delayBeforeGetMs': 20,
            'responseEnvelope': 'expected A1, reserved0, target2, len2, page, read-command, settings-index1, value; exact checks proposed, not all enforced by vendor',
            'persistence': 'unknown; vendor does not send separate save here; reconnect is not a power-cycle test',
            'hardwareValidation': 'not performed by this offline extractor'})
    def frame(length, page, command, values):
        result = [0, 0, 2, length, page, command, 1, *values]
        result += [0] * (64 - len(result))
        assert len(result) == 64
        return result
    extended = []
    for name, getter, setter, page, command, examples, meaning in [
        ('motion-sync', 'getMotionSync', 'setMotionSync', 1, 9, [0, 1],
         'Boolean 0/1; reject other values rather than silently mapping to false'),
        ('angle-snap', 'getAngleSnap', 'setAngleSnap', 1, 4, [0, 1],
         'Boolean 0/1; independent from signed angle tuning'),
        ('angle-tune', 'getAngleTune', 'setAngleTune', 1, 20, [-30, -1, 0, 1, 30],
         'Signed degrees -30..30, step1; valid raw0..30 or226..255, signed int8'),
        ('sleep-time', 'getSleepTime', 'setSleepTime', 0, 7, [60, 120, 1800],
         'Seconds BE16; KO-ONE UI1..30 minutes step1; read0,65280,65535 interpreted as disabled by UI but are not validated write values'),
    ]:
        length = 3 if name == 'sleep-time' else 2
        extended.append({'name': name, 'status': 'static-candidate-only',
            'getterReference': getter, 'setterReference': setter,
            'source': 'protocol', 'sourceSha256': digest(blobs['protocol']),
            'readRequest64': frame(length, page, command + 128, []),
            'writeExamples': [{'value': value, 'request64': frame(length, page, command,
                [value >> 8, value & 255] if length == 3 else [value & 255])} for value in examples],
            'decode': meaning, 'delayBeforeGetMs': 20,
            'reply': {'expectedLength': length, 'profileOffset': 6, 'valueOffset': 7,
                'valueBytes': length - 1, 'statusRequiredForNewImplementation': 161},
            'ack': 'Vendor setters discard reply after retrySetGet; no exact per-operation ACK validation or post-write getter. Do not copy retries/status02 acceptance.',
            'persistence': 'unknown; no separate save observed in these methods'})
    buttons = [{'name': name, 'buttonId': value, 'basicClickActionId': value}
               for name, value in [('left', 1), ('right', 2), ('middle', 3), ('backward', 4), ('forward', 5)]]
    def button_frame(command, button, action=None):
        prefix = [0, 0, 2, 15 if action is None else 6, 3, command, 1, button, 0,
                  255 if action is None else 1, 10 if action is None else 1]
        if action is not None:
            prefix.append(action)
        return prefix + [0] * (64 - len(prefix))
    button_facts = {'status': 'static-candidate-only', 'source': 'protocol',
        'sourceSha256': digest(blobs['protocol']), 'buttons': buttons,
        'readAll': 'No separate getAll command found in sv; UI Ft issues GetButton once each in order1,2,3,4,5',
        'readRequests64': [{'buttonId': item['buttonId'], 'request64': button_frame(128, item['buttonId'])} for item in buttons],
        'basicWriteExamples': [
            {'description': 'bind backward button4 to forward click5', 'request64': button_frame(0, 4, 5)},
            {'description': 'bind backward button4 to backward click4; candidate original only, never blindly restore', 'request64': button_frame(0, 4, 4)},
        ],
        'responseOffsetsWithoutReportId': {'profile': 6, 'buttonId': 7, 'fixedZeroUnknownMeaning': 8, 'actionType': 9, 'actionLength': 10, 'actionDataStart': 11},
        'basicAction': {'type': 1, 'length': 1, 'modeByte': 0,
            'modeMeaning': 'Unresolved; source always writes zero at offset8', 'values': [1, 2, 3, 4, 5]},
        'responseLength': 'No current hardware evidence: compact basic payload suggests6, while read request declares15; do not assume exact response length before capture',
        'getterValidation': 'Returns raw array; comma-expression discards A1 comparison after generic retrySetGet; no exact header/index/type/length check',
        'setterValidation': 'Same raw-array behavior; no validated per-command ACK, no exact readback comparison',
        'sideEffects': 'Basic UI branch sends one SetButton then Ft reads five binding labels. No profile/DPI/macro-storage write in that branch; hardware isolation and persistence unverified.',
        'dpiButton': {'genericNameMappedId': 20, 'koonePhysicalBindingEstablished': False,
            'reason': 'Generic kt maps DPI to DPILoopUp20 but KO-ONE renders/refreshes only five primary buttons; config has no20'},
        'legacyCapture': legacy,
        'safeNextStep': 'Root-only read of one side button, then five individually; capture current profile1 response lengths and action records before considering any basic binding write'}
    return {'schemaVersion': 1, 'scope': 'offline original KO-ONE browser client; inferred queries are not hardware validation',
            'sourceRoot': str(source),
            'sources': {key: {'relativePath': files[key], 'sha256': digest(data), 'bytes': len(data)} for key, data in blobs.items()},
            'references': refs, 'operations': operations, 'extendedOperations': extended, 'buttonFacts': button_facts,
            'excluded': ['firmware/bootloader methods are located only to identify boundary; never executed',
                         'button and macro writes', 'copied vendor method implementations'],
            'license': 'vendor license not established; only independently described facts, hashes and positions emitted'}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=DEFAULT)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--output', type=Path, default=ROOT / 'research/protocol-extraction/koone-lessons/evidence.json')
    args = parser.parse_args()
    result = generate(args.source)
    if args.check:
        existing = json.loads(args.output.read_text())
        assert result == existing, 'Source fingerprints, spans, or facts changed'
        print(f"PASS: {len(result['sources'])} sources, {len(result['references'])} references, {len(result['operations'])} candidate layouts, {len(result['extendedOperations'])} extended operations")
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, indent=2) + '\n')
        print(args.output)

if __name__ == '__main__':
    main()
