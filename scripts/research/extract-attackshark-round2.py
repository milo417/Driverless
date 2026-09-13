#!/usr/bin/env python3
"""Offline evidence extraction; treats vendor JS as bytes, never executes it."""
import argparse
import hashlib
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--raw', type=Path, default=Path('.mouselab-local/pipelines/brand-round2-20260908/root'))
parser.add_argument('--output', type=Path, default=Path('research/artifacts/attackshark-round2.json'))
args = parser.parse_args()
raw = args.raw
native = 'attackshark/app/resources/app/dist/js/'
sources = {}
evidence = []

def source(name, expected=None):
    data = (raw / name).read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if expected:
        assert digest == expected, (name, digest)
    meta_path = raw / (name + '.json')
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
    if name == 'attackshark.html':
        meta = {'url': 'https://attackshark.com/pages/driver-download'}
    sources[name] = {'bytes': len(data), 'sha256': digest, 'url': meta.get('url'),
                     'origin': 'download' if meta.get('url') else 'statically extracted from official X3PRO ZIP'}
    return data

web = source('attackshark-main.js', 'e72abd7464a9a268d37145a5c7b72aac5c4bf7584f8cacfe3e12fa586e5b71c5')
for name in ['attackshark.html', 'attackshark-cfg.json', 'attackshark-sensor.json', 'attackshark-web.html', 'attackshark-x3pro.zip']:
    source(name)
for name in ['attackshark-x3pro/Attack Shark_v4_setup_3.2.24_WIN2026088.exe', 'attackshark/native/$PLUGINSDIR/app-32.7z']:
    source(name)
for name in ['index.90ab6ab4.js','1fab3f27.js','3df375c2.js','39e222d4.js','4fe874ad.js','65d74469.js','a47b73c8.js','e433cdfc.js']:
    source(native + name)

def span(label, name, begin, end=None, length=None, occurrence=0):
    data = (raw / name).read_bytes()
    needle = begin.encode()
    start = -1
    for _ in range(occurrence + 1):
        start = data.index(needle, start + 1)
    stop = data.index(end.encode(), start + len(needle)) if end else start + length
    chunk = data[start:stop]
    evidence.append({'id': label, 'source': name, 'byteStart': start, 'byteEndExclusive': stop,
                     'sha256': hashlib.sha256(chunk).hexdigest()})

w = 'attackshark-main.js'
span('controlhub-commands', w, 'Ne={EncryptionData:1', '},js=')
span('controlhub-eeprom-layout', w, 'ae={ReportRate:0', '},ow=')
span('controlhub-report-id', w, 'Wt=8', length=4)
span('controlhub-collection-gate', w, 'for(let o=0;o<r.collections.length', 'return', occurrence=0)
span('controlhub-input-parser', w, 'function Js()', 'function xo(')
span('controlhub-checksum', w, 'function at(e)', 'function hw(')
span('controlhub-command-builder', w, 'async function fa(', 'async function mw(')
span('controlhub-identity-request', w, 'async function Li()', 'async function Ic(')
span('controlhub-eeprom-io', w, 'async function gt(', 'async function Oc(')
span('controlhub-dpi-read', w, 'function Of(', 'async function z2(')
span('controlhub-dpi-write', w, 'function Go(', 'async function Ab(')
n = native + 'index.90ab6ab4.js'
span('x3pro-1660-model', n, '{id:1660,', '},{id:')
span('x3pro-3015-model', n, '{id:3015,', '},{id:')
for pid in [16426,20538]:
    span(f'x3pro-{pid}-interface', n, '{type:"mouse",vendorId:12625,productId:'+str(pid)+',', '}')
span('native-default-report', n, 'class K1{', 'lock=async')
span('native-whoami', n, '___getNormalID=async()=>', ';checkLightSyncSupport=')
span('native-command-encode', n, '___encodeCmd=(t,i)=>', ';isUsing=')
span('native-24g-gating', n, '___dongleSend24GDeviceByF6=', ';isUsing=')
span('native-1660-route', native+'3df375c2.js', 'mouse_x3_8k:', ',mouse_r3_1k_8k:')
span('native-3015-route', native+'1fab3f27.js', 'mouse_ry6608_qfn48_x3pro_3395_8k:', ',ry6608_')
for fn in ['39e222d4.js','4fe874ad.js']:
    span('native-inheritance-'+fn, native+fn, 'import', length=(raw/native/fn).stat().st_size)
span('ch585-commands', native+'65d74469.js', 'Get_获取所有按键=', ';defaultMatrix=')
span('ch585-dpi', native+'65d74469.js', 'setDPI=', ';setSilentHeight=')
span('ch585-rate', native+'65d74469.js', 'setReportRate=', ';buffToBulletValue=')
span('pan1080-commands', native+'e433cdfc.js', 'FEA_CMD_GET_REV=', ';type=')
span('pan1080-rate', native+'e433cdfc.js', 'setReportRate=', ';setCurrentProfile=')

cfg = json.loads((raw/'attackshark-cfg.json').read_text())
sensors = json.loads((raw/'attackshark-sensor.json').read_text())
models = []
for brand in cfg['mouse']:
    for model in brand['cfg']:
        mids = model['mid'] if isinstance(model['mid'],list) else [model['mid']]
        for mid in mids:
            models.append({'cid':brand['cid'],'mid':mid,'sensor':model['sensor'],'maxDpi':model['maxDpi']})
# Independent synthetic arithmetic checks, not vendor-code execution or hardware validation.
def frame(command, address=0, payload=b'', read_length=None):
    result = bytearray(16)
    result[0] = command
    result[2:4] = address.to_bytes(2,'big')
    result[4] = len(payload) if read_length is None else read_length
    result[5:5+len(payload)] = payload
    result[15] = (0x55 - 8 - sum(result[:15])) & 255
    assert (sum(result)+8)&255 == 0x55
    return result.hex()

def dpi_record(value, sensor):
    if sensor == '3950':
        step, boundary = 50, 30000
    else:
        step, boundary = 1, 42000
    doubled = value > boundary
    scalar = value // (step * (2 if doubled else 1)) - 1
    assert (scalar+1)*step*(2 if doubled else 1) == value
    flag = 0x11 if doubled else 0
    if sensor == '3950':
        high=scalar>>8
        b=bytearray([scalar&255,scalar&255,(high<<2)|(high<<6)|flag,0])
    else:
        high=scalar>>16
        b=bytearray([scalar&255,(scalar>>8)&255,scalar&255,(scalar>>8)&255,(high<<2)|(high<<6)|flag,0])
    b[-1]=(0x55-sum(b[:-1]))&255
    assert sum(b)&255 == 0x55
    return b.hex()
checks = {'readRate':frame(8,read_length=2),'identityZeroChallenge':frame(1,payload=bytes(8)),
          'dpi3950_800':dpi_record(800,'3950'),'dpi3950_42000':dpi_record(42000,'3950'),
          'dpi3955_800':dpi_record(800,'3955'),'dpi3955_52000':dpi_record(52000,'3955')}
assert checks['dpi3950_800']=='0f0f0037'
assert checks['dpi3955_800']=='1f031f030011'
artifact = {'schemaVersion':1,'date':'2026-09-08','method':'offline static extraction; no vendor JS/EXE execution; no HID I/O',
 'officialLandingUrl':'https://attackshark.com/pages/driver-download','sources':sources,'evidenceSpans':evidence,
 'controlhub':{'vid':cfg['vid'],'mousePids':cfg['pid']['mouse'],'models':models,'sensorRanges':{s:sensors[s]['range'] for s in ['3950','3955']},'reportId':8,'payloadBytes':16,'checksumTotalIncludingReportId':85,'identityResponseOffsetsExcludingReportId':{'cid':9,'mid':10,'type':11},'runtimeEnabled':False},
 'x3pro':{'variants':[{'internalId':1660,'vid':12625,'pid':16426,'family':'Pan1080-8K','class':'Mouse_x3_8k'}, {'internalId':3015,'vid':12625,'pid':20538,'family':'CH585/RY6608','class':'Mouse_ry6608_qfn48_x3pro_3395_8k'}], 'usagePage':65535,'usage':2,'interfaceNumber':2,'reportId':0,'featureReportBytes':64,'identityCommand':143,'identityResponseUint32LEOffset':1,'runtimeEnabled':False},
 'syntheticChecks':checks,'blockers':['Controlhub does not prove usage page, usage or descriptor report lengths; verify collection before any command.', 'Controlhub CID/MID rows have no marketing model names; page links to hub do not bind a name to MID.', 'X3PRO has at least two command families despite same marketing name; require internal identity and transport classification.', 'Native 24G requires F6/F7/FC/FE synchronization; do not treat it as direct USB feature send/read.', 'No device descriptor, capture or hardware readback was obtained; no live support claim.']}
args.output.parent.mkdir(parents=True,exist_ok=True)
args.output.write_text(json.dumps(artifact,indent=2,ensure_ascii=False)+'\n')
print(json.dumps({'output':str(args.output),'sources':len(sources),'spans':len(evidence),'controlhubModels':len(models),'syntheticChecks':checks}))
