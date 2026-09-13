import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {captureSchema} from '../shared/protocol-capture-schema.mjs';
import {captureDescriptor, captureVendorFeatureUsages, createProtocolRecorder} from '../lib/protocol-capture.mjs';
import {createCaptureReplay} from '../scripts/research/virtual-hid/capture-replay.mjs';

// These pins identify pre-existing browser recordings. The attribution is
// external to their JSON and does not promote this offline test to hardware IO.
const recordings = [
  {
    name:'capture', frames:184, captureId:'e98580c2-4c0b-428e-9f71-76d04dfeef27',
    sourceSha256:'18f847e19cf68a76d196485c9a7c1c8906cec999241b5e7befaf7246d72b0b20',
    scope:['Stage 1 DPI 400 → 450 → 400 and LOD 1 → 0.7 → 1 mm writes/restoration; captured baseline reads only for other settings'],
  },
  {
    name:'draft-capture', frames:124, captureId:'f8d3bdcf-7006-4719-9029-e05fb2e8cc52',
    sourceSha256:'cf78b174905d6f4364a9a1d056f003e73fd0b0cb965de97323d6176cf80aaf4f',
    scope:['Captured Motion Sync 0 → 1 → 0 and draft recovery trace only'],
  },
  {
    name:'buttons-capture', frames:164, captureId:'a9f3e7d6-c1d5-47e4-b4b3-3f597234464b',
    sourceSha256:'1fb8132c6810f64b64e217ca83c06d7e239193d46a0253f6c316d1423481a49f',
    scope:['Captured physical button 4 configuration 4 → 5 → 4; not click delivery'],
  },
];
for (const fixture of recordings) {
  fixture.source = await readFile(new URL(`../research/artifacts/koone-wired-browser-${fixture.name}-20260908.json`, import.meta.url));
  fixture.capture = captureSchema.parse(JSON.parse(fixture.source.toString('utf8')));
  fixture.evidence = {
    format:'driverless-capture-replay-evidence', version:1,
    sourceSha256:fixture.sourceSha256, captureId:fixture.captureId,
    model:'KO-ONE', firmware:'1.7.1.14; response 01 07 01 0e 00 6a', connection:'wired',
    scope:fixture.scope,
    provenanceReference:'docs/reverse-engineering/koone-live-debug.md; separately attributed physical acquisition',
  };
}
const first = recordings[0];
const bytes = hex => Uint8Array.from(Buffer.from(hex, 'hex'));
const hex = view => Buffer.from(view.buffer, view.byteOffset, view.byteLength).toString('hex');
const makeReal = () => createCaptureReplay({captureSource:first.source, evidenceManifest:first.evidence});
const hasCode = code => error => error.name === 'CaptureReplayError' && error.code === code;

function syntheticCapture(frames) {
  return {
    format:'driverless-hid-capture', version:1,
    captureId:'6aefc2ba-14bb-4d40-aaee-56ae29e2e305',
    startedAt:'2026-09-09T00:00:00.000Z', sourceOrigin:'https://offline.example', stopReason:'manual',
    device:{vendorId:65535, productId:1, collections:[{
      path:'0', usagePage:65280, usage:1,
      input:[{id:3,items:[{size:8,count:4}]}],
      output:[{id:2,items:[{size:8,count:4}]}],
      feature:[{id:5,items:[{size:8,count:4}]}],
    }]},
    frames:frames.map((frame, i) => ({sequence:i, elapsedMs:i * 2, label:'synthetic fixture', status:'ok', ...frame})),
  };
}
function syntheticArgs(capture) {
  const captureSource = JSON.stringify(capture);
  return {
    captureSource,
    evidenceManifest:{
      format:'driverless-capture-replay-evidence', version:1,
      sourceSha256:createHash('sha256').update(captureSource).digest('hex'),
      captureId:capture.captureId, model:'Synthetic device', firmware:'unknown', connection:'unknown',
      scope:['Only the explicit synthetic test trajectory'], provenanceReference:'This test creates synthetic frames; no physical provenance',
    },
  };
}
function mixedCapture() {
  return syntheticCapture([
    {operation:'sendReport', reportId:2, hex:'aabbccdd'},
    {operation:'inputreport', reportId:3, hex:'1201007f'},
    {operation:'inputreport', reportId:3, hex:'1202007e'},
    {operation:'sendFeatureReport', reportId:5, hex:'f0000001'},
    // A nonzero ID and captured raw prefix must not be stripped or appended.
    {operation:'receiveFeatureReport', reportId:5, hex:'05deadbeef'},
  ]);
}

for (const fixture of recordings) {
  test(`strictly replays all ${fixture.frames} original KO-ONE ${fixture.name} frames`, async () => {
    const {device, replay, metadata} = createCaptureReplay({captureSource:fixture.source, evidenceManifest:fixture.evidence});
    assert.equal(metadata.sourceSha256, fixture.sourceSha256);
    assert.equal(metadata.hardwareVerified, false);
    assert.equal(metadata.fullFunctionalityVerified, false);
    assert.equal(metadata.mode, 'captured-trajectory-replay');
    assert.equal(metadata.frameCount, fixture.frames);
    assert.deepEqual(captureDescriptor(device), fixture.capture.device);
    assert.equal(device.vendorId, 0x373e);
    assert.equal(device.productId, 0x006a);
    await device.open();
    for (const frame of fixture.capture.frames) {
      if (frame.operation === 'sendFeatureReport') {
        await device.sendFeatureReport(frame.reportId, bytes(frame.hex));
      } else {
        assert.equal(frame.operation, 'receiveFeatureReport');
        const response = await device.receiveFeatureReport(frame.reportId);
        assert.equal(response.byteLength, 64);
        assert.equal(hex(response), frame.hex, `original response frame ${frame.sequence}`);
      }
      assert.equal(replay.state.cursor, frame.sequence + 1);
    }
    assert.equal(replay.assertComplete(), true);
    assert.equal(replay.state.complete, true);
    assert.deepEqual(replay.transcript.map(frame => frame.hex), fixture.capture.frames.map(frame => frame.hex));
    await device.close();
  });
}

test('one changed byte fails permanently without consuming a captured frame', async () => {
  const {device, replay} = makeReal();
  await device.open();
  const request = bytes(first.capture.frames[0].hex);
  request[63] ^= 1;
  await assert.rejects(device.sendFeatureReport(0, request), hasCode('REQUEST_MISMATCH'));
  assert.equal(replay.state.cursor, 0);
  assert.equal(device.opened, false);
  await assert.rejects(device.sendFeatureReport(0, bytes(first.capture.frames[0].hex)), hasCode('REQUEST_MISMATCH'));
  assert.throws(() => replay.assertComplete(), hasCode('REQUEST_MISMATCH'));
  assert.deepEqual(replay.transcript, []);
});

test('report IDs, operation order, payload length and extra arguments are exact', async t => {
  for (const [name, request] of [
    ['different ID', device => device.sendFeatureReport(1, bytes(first.capture.frames[0].hex))],
    ['receive before send', device => device.receiveFeatureReport(0)],
    ['wrong transport', device => device.sendReport(0, bytes(first.capture.frames[0].hex))],
    ['shortened payload', device => device.sendFeatureReport(0, bytes(first.capture.frames[0].hex).slice(0, 63))],
  ]) {
    await t.test(name, async () => {
      const {device, replay} = makeReal();
      await device.open();
      await assert.rejects(request(device), hasCode('REQUEST_MISMATCH'));
      assert.equal(replay.state.cursor, 0);
    });
  }
  const {device, replay} = makeReal();
  await device.open();
  await device.sendFeatureReport(0, bytes(first.capture.frames[0].hex));
  await assert.rejects(device.receiveFeatureReport(0, new Uint8Array()), hasCode('INVALID_ARGUMENTS'));
  assert.equal(replay.state.cursor, 1);
});

test('source, manifest, outgoing subviews and returned data are isolated from caller mutation', async () => {
  const envelope = Buffer.concat([Buffer.from([99]), first.source, Buffer.from([88])]);
  const view = new DataView(envelope.buffer, envelope.byteOffset + 1, first.source.byteLength);
  const manifest = structuredClone(first.evidence);
  const {device, replay, metadata} = createCaptureReplay({captureSource:view, evidenceManifest:manifest});
  envelope.fill(0);
  manifest.model = 'Forged attribution';
  manifest.scope[0] = 'Everything';
  assert.equal(metadata.attribution.model, 'KO-ONE');
  assert.deepEqual(metadata.attribution.scope, first.scope);
  await device.open();
  const requestEnvelope = Buffer.concat([Buffer.from([42]), Buffer.from(first.capture.frames[0].hex, 'hex'), Buffer.from([43])]);
  const request = new DataView(requestEnvelope.buffer, requestEnvelope.byteOffset + 1, 64);
  const sending = device.sendFeatureReport(0, request);
  requestEnvelope.fill(0);
  await sending;
  const response = await device.receiveFeatureReport(0);
  assert.equal(hex(response), first.capture.frames[1].hex);
  response.setUint8(0, 0);
  assert.equal(replay.transcript[1].hex, first.capture.frames[1].hex);
  assert.throws(() => { metadata.hardwareVerified = true; }, TypeError);
  assert.throws(() => { metadata.attribution.scope.push('All features'); }, TypeError);
  assert.equal(replay.state.cursor, 2);
  await device.close();
});

test('overlapping calls reject both promises without queueing or consuming bytes', async () => {
  const {device, replay} = makeReal();
  await device.open();
  const sending = device.sendFeatureReport(0, bytes(first.capture.frames[0].hex));
  const receiving = device.receiveFeatureReport(0);
  const results = await Promise.allSettled([sending, receiving]);
  assert.ok(results.every(result => result.status === 'rejected' && hasCode('CONCURRENT_CALL')(result.reason)));
  assert.equal(replay.state.cursor, 0);
  assert.equal(replay.state.complete, false);
  assert.deepEqual(replay.transcript, []);
});

test('a method cannot be borrowed by another device instance', async () => {
  const {device, replay} = makeReal();
  await device.open();
  await assert.rejects(Reflect.apply(device.sendFeatureReport, {}, [0, bytes(first.capture.frames[0].hex)]), hasCode('INVALID_RECEIVER'));
  assert.equal(replay.state.cursor, 0);
});

test('closing during an operation aborts it and a closed trajectory cannot reopen', async () => {
  const {device, replay} = makeReal();
  await device.open();
  const sending = device.sendFeatureReport(0, bytes(first.capture.frames[0].hex));
  await device.close();
  await assert.rejects(sending, hasCode('CLOSED_DURING_OPERATION'));
  assert.equal(replay.state.cursor, 0);
  await assert.rejects(device.open(), hasCode('CLOSED_DURING_OPERATION'));
  await device.close();
});

test('output/input replay is explicit, ordered and preserves raw feature replies', async () => {
  const capture = mixedCapture();
  const {device, replay} = createCaptureReplay(syntheticArgs(capture));
  const events = [], onceEvents = [], objectEvents = [];
  device.oninputreport = function(event) {
    assert.equal(this, device);
    assert.equal(event.device, device);
    events.push([event.reportId, hex(event.data)]);
  };
  device.addEventListener('inputreport', event => onceEvents.push(hex(event.data)), {once:true});
  const listener = {handleEvent(event) { objectEvents.push(hex(event.data)); }};
  device.addEventListener('inputreport', listener);
  await device.open();
  await device.sendReport(2, bytes('aabbccdd'));
  assert.deepEqual(events, []);
  assert.equal(replay.state.cursor, 1);
  assert.throws(() => replay.assertComplete(), hasCode('TRACE_INCOMPLETE'));
  await replay.dispatchNextInputReport();
  device.removeEventListener('inputreport', listener);
  await replay.dispatchNextInputReport();
  assert.deepEqual(events, [[3,'1201007f'],[3,'1202007e']]);
  assert.deepEqual(onceEvents, ['1201007f']);
  assert.deepEqual(objectEvents, ['1201007f']);
  await device.sendFeatureReport(5, bytes('f0000001'));
  assert.equal(hex(await device.receiveFeatureReport(5)), '05deadbeef');
  assert.equal(replay.assertComplete(), true);
  assert.deepEqual(replay.transcript.map(frame => frame.capturedElapsedMs), [0,2,4,6,8]);
  await assert.rejects(device.receiveFeatureReport(5), hasCode('TRACE_EXHAUSTED'));
  assert.equal(replay.state.complete, false);
});

test('missing, skipped and injected input reports are refused', async t => {
  await t.test('out of order input', async () => {
    const {device, replay} = createCaptureReplay(syntheticArgs(mixedCapture()));
    await device.open();
    await assert.rejects(replay.dispatchNextInputReport(), hasCode('INPUT_OUT_OF_ORDER'));
    assert.equal(replay.state.cursor, 0);
  });
  await t.test('no listener', async () => {
    const {device, replay} = createCaptureReplay(syntheticArgs(mixedCapture()));
    await device.open();
    await device.sendReport(2, bytes('aabbccdd'));
    await assert.rejects(replay.dispatchNextInputReport(), hasCode('NO_INPUT_LISTENER'));
    assert.equal(replay.state.cursor, 1);
  });
  await t.test('skip pending input', async () => {
    const {device, replay} = createCaptureReplay(syntheticArgs(mixedCapture()));
    await device.open();
    await device.sendReport(2, bytes('aabbccdd'));
    await assert.rejects(device.sendFeatureReport(5, bytes('f0000001')), hasCode('REQUEST_MISMATCH'));
    assert.equal(replay.state.cursor, 1);
  });
  await t.test('injected payload', async () => {
    const {device, replay} = createCaptureReplay(syntheticArgs(mixedCapture()));
    device.oninputreport = () => {};
    await device.open();
    await device.sendReport(2, bytes('aabbccdd'));
    await assert.rejects(replay.dispatchNextInputReport(bytes('1201007f')), hasCode('INVALID_ARGUMENTS'));
    assert.equal(replay.state.cursor, 1);
  });
});

test('captured failures retain error names and can be followed only by recorded retries', async () => {
  const capture = syntheticCapture([
    {operation:'sendFeatureReport', reportId:5, hex:'01020304', status:'error', errorName:'NetworkError'},
    {operation:'sendFeatureReport', reportId:5, hex:'01020304'},
    {operation:'receiveFeatureReport', reportId:5, hex:'', status:'error', errorName:'NotAllowedError'},
    {operation:'sendFeatureReport', reportId:5, hex:'01020304'},
    {operation:'receiveFeatureReport', reportId:5, hex:'88776655'},
  ]);
  const {device, replay} = createCaptureReplay(syntheticArgs(capture));
  await device.open();
  await assert.rejects(device.sendFeatureReport(5, bytes('01020304')),
    error => error.name === 'NetworkError' && error.recordedFailure && error.captureSequence === 0);
  assert.equal(device.opened, true);
  await device.sendFeatureReport(5, bytes('01020304'));
  await assert.rejects(device.receiveFeatureReport(5), {name:'NotAllowedError'});
  await device.sendFeatureReport(5, bytes('01020304'));
  assert.equal(hex(await device.receiveFeatureReport(5)), '88776655');
  assert.equal(replay.assertComplete(), true);
  assert.deepEqual(replay.transcript.map(frame => frame.status), ['error','ok','error','ok','ok']);
});

test('original schema, source hash and external attribution are required', async t => {
  const args = {captureSource:first.source, evidenceManifest:first.evidence};
  assert.throws(() => createCaptureReplay({...args, captureSource:first.source.toString() + ' '}), hasCode('SOURCE_MISMATCH'));
  assert.throws(() => createCaptureReplay({...args, evidenceManifest:{...first.evidence, captureId:recordings[1].captureId}}), hasCode('SOURCE_MISMATCH'));
  assert.throws(() => createCaptureReplay({...args, captureSource:first.capture}), hasCode('INVALID_BUFFER'));
  assert.throws(() => createCaptureReplay({...args, evidenceManifest:undefined}));
  assert.throws(() => createCaptureReplay({...args, evidenceManifest:{...first.evidence, hardwareVerified:true}}));
  for (const [name, change] of [
    ['unrecorded physical claim', capture => { capture.hardwareVerified = true; }],
    ['unknown descriptor report', capture => { capture.frames[0].reportId = 7; }],
    ['non-vendor report', capture => { capture.device.collections[0].usagePage = 1; }],
    ['non-contiguous sequence', capture => { capture.frames[0].sequence = 1; }],
  ]) {
    await t.test(name, () => {
      const capture = mixedCapture(); change(capture);
      assert.throws(() => createCaptureReplay(syntheticArgs(capture)), {name:'ZodError'});
    });
  }
});

test('unfinished and ambiguous capture states are rejected before replay', async t => {
  for (const [name, code, change] of [
    ['active', 'INCOMPLETE_CAPTURE', capture => { capture.stopReason = 'active'; }],
    ['empty', 'INCOMPLETE_CAPTURE', capture => { capture.frames = []; }],
    ['pending', 'PENDING_FRAME', capture => { capture.frames[0].status = 'pending'; }],
    ['reversed time', 'AMBIGUOUS_ORDER', capture => { capture.frames[2].elapsedMs = 0; }],
    ['success with error', 'AMBIGUOUS_FRAME', capture => { capture.frames[0].errorName = 'Error'; }],
    ['failure missing name', 'AMBIGUOUS_FRAME', capture => { capture.frames[0].status = 'error'; }],
    ['input error', 'AMBIGUOUS_FRAME', capture => { capture.frames[1].status = 'error'; capture.frames[1].errorName = 'Error'; }],
    ['failed receive data', 'AMBIGUOUS_FRAME', capture => { capture.frames[4].status = 'error'; capture.frames[4].errorName = 'Error'; }],
    ['missing collection parent', 'INCOMPLETE_DESCRIPTOR', capture => { capture.device.collections[0].path = '0.0'; }],
    ['noncanonical collection path', 'INCOMPLETE_DESCRIPTOR', capture => { capture.device.collections[0].path = '00'; }],
  ]) {
    await t.test(name, () => {
      const capture = mixedCapture(); change(capture);
      assert.throws(() => createCaptureReplay(syntheticArgs(capture)), hasCode(code));
    });
  }
});

test('nested descriptor collections retain independently recorded vendor field usages', async () => {
  const capture = syntheticCapture([{operation:'sendFeatureReport', reportId:5, hex:'01020304'}]);
  capture.device.collections = [
    {path:'0', usagePage:1, usage:0, input:[], output:[], feature:[]},
    {path:'0.0', usagePage:12, usage:1, input:[], output:[], feature:[{id:5,items:[{size:8,count:4}]}]},
  ];
  capture.vendorFeatureUsages = [{path:'0.0', reportId:5, itemUsages:[[0xff000001]]}];
  const {device, replay} = createCaptureReplay(syntheticArgs(capture));
  assert.deepEqual(captureDescriptor(device), capture.device);
  assert.deepEqual(captureVendorFeatureUsages(device), capture.vendorFeatureUsages);
  await device.open();
  await device.sendFeatureReport(5, bytes('01020304'));
  assert.equal(replay.assertComplete(), true);
  await device.close();
});

test('listener exceptions and unsupported asynchronous delivery fail the trajectory', async t => {
  for (const asynchronous of [false, true]) {
    await t.test(asynchronous ? 'async callback' : 'throwing callback', async () => {
      const {device, replay} = createCaptureReplay(syntheticArgs(mixedCapture()));
      device.oninputreport = asynchronous ? async () => { throw new Error('callback failure'); } : () => { throw new Error('callback failure'); };
      await device.open();
      await device.sendReport(2, bytes('aabbccdd'));
      await assert.rejects(replay.dispatchNextInputReport(), asynchronous ? hasCode('ASYNC_LISTENER') : /callback failure/);
      assert.equal(replay.state.complete, false);
      assert.equal(device.opened, false);
    });
  }
});

test('every falsy thrown value on the final input frame remains a terminal failure', async t => {
  for (const thrown of [undefined, null, false, 0, '']) {
    await t.test(`throw ${String(thrown) || 'empty string'}`, async () => {
      const capture = syntheticCapture([{operation:'inputreport', reportId:3, hex:'1201007f'}]);
      const {device, replay} = createCaptureReplay(syntheticArgs(capture));
      device.oninputreport = () => { throw thrown; };
      await device.open();
      await assert.rejects(replay.dispatchNextInputReport(), error =>
        hasCode('NON_ERROR_THROW')(error) && error.cause === thrown);
      assert.equal(replay.state.cursor, 1);
      assert.equal(replay.state.complete, false);
      assert.equal(replay.state.failure.code, 'NON_ERROR_THROW');
      assert.equal(device.opened, false);
      assert.throws(() => replay.assertComplete(), hasCode('NON_ERROR_THROW'));
    });
  }
});

test('the existing recorder can observe the virtual device without any real HID access', async () => {
  const capture = syntheticCapture([
    {operation:'sendFeatureReport', reportId:5, hex:'11223344'},
    {operation:'receiveFeatureReport', reportId:5, hex:'44332211'},
  ]);
  const {device, replay} = createCaptureReplay(syntheticArgs(capture));
  await device.open();
  let now = 0;
  const recorder = createProtocolRecorder(device, {sourceOrigin:'https://offline.example', now:() => now++});
  try {
    await device.sendFeatureReport(5, bytes('11223344'));
    await device.receiveFeatureReport(5);
    assert.equal(replay.assertComplete(), true);
    recorder.stop();
    const observed = captureSchema.parse(recorder.snapshot());
    assert.deepEqual(observed.frames.map(frame => [frame.operation, frame.reportId, frame.hex]),
      capture.frames.map(frame => [frame.operation, frame.reportId, frame.hex]));
  } finally {
    recorder.stop();
    await device.close();
  }
});
