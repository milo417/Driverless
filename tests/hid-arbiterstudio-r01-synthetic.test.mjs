import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as c from '../lib/protocols/arbiterstudio-r01-codec.ts';
import * as m from '../lib/protocols/arbiterstudio-r01-models.ts';
import { AkitsuOfflineReplaySession } from '../lib/protocols/arbiterstudio-r01-session.ts';
import { SMALL, MEDIUM, LAYOUT, reply, dpiReply, buttonReply, buttonBaseline } from './helpers/arbiterstudio-r01-fixtures.mjs';

const rejects = (fn, code) => assert.throws(fn, error => error instanceof m.ArbiterStudioR01Error && error.code === code);
const scalarRead = (raw, field = 'angleSnap', context = SMALL, layout = LAYOUT) => c.decodeAkitsuScalarReply(context, field, raw, layout);
const replay = () => new AkitsuOfflineReplaySession(SMALL, LAYOUT);

test('synthetic: third model and its IDs never become candidates', () => {
  rejects(() => m.akitsuModel('TD006_3950'), 'MODEL');
  assert.equal(m.declaredAkitsuCandidate(0x373e, 0x0038), undefined);
  assert.equal(m.declaredAkitsuCandidate(0x373e, 0x0039), undefined);
  assert.equal(m.declaredAkitsuCandidate(0x371c, 0x0067), undefined);
});

test('synthetic: explicit model connection protocol and profile are mandatory', () => {
  for (const protocol of [undefined, 'auto', '']) rejects(() => c.encodeAkitsuScalarRead({ ...SMALL, protocol }, 'pollingHz'), 'ENUM');
  rejects(() => c.encodeAkitsuScalarRead({ ...MEDIUM, protocol: 'legacy' }, 'pollingHz'), 'UNSUPPORTED');
  rejects(() => c.encodeAkitsuScalarRead({ ...SMALL, connection: 'bluetooth' }, 'pollingHz'), 'ENUM');
  for (const profile of [0, 4, 1.5, NaN, '1']) rejects(() => c.encodeAkitsuScalarRead({ ...SMALL, profile }, 'pollingHz'), 'RANGE');
});

test('synthetic: prototype keys and undeclared feature switches are rejected', () => {
  for (const field of ['__proto__', 'constructor', 'independentXY', 'hyperMode', 'combineKey']) rejects(() => c.encodeAkitsuScalarRead(SMALL, field), 'ENUM');
  rejects(() => c.encodeAkitsuScalarRead(SMALL, 'tracking20k'), 'UNSUPPORTED');
  assert.equal(c.encodeAkitsuScalarWrite(MEDIUM, 'tracking20k', true)[7], 1);
});

test('synthetic: model declarations cannot be mutated', () => {
  assert.ok(Object.isFrozen(m.AKITSU_MODELS));
  assert.ok(Object.isFrozen(m.AKITSU_MODELS.TD006.physicalButtons));
  assert.throws(() => { m.AKITSU_MODELS.TD006.dpiMax = 99999; }, TypeError);
  assert.throws(() => m.AKITSU_MODELS.TD006.lod.push(0.7), TypeError);
});

test('synthetic: polling follows connection declarations', () => {
  const wired = { ...SMALL, connection: 'wired' };
  for (const value of [125, 250, 2000, 4000, 8000, '1000', NaN]) rejects(() => c.encodeAkitsuScalarWrite(wired, 'pollingHz', value), 'ENUM');
  assert.equal(c.encodeAkitsuScalarWrite(wired, 'pollingHz', 1000)[7], 1);
  assert.equal(scalarRead(reply([[8, 128]]), 'pollingHz', wired).known, false);
});

test('synthetic: TD006 Motion Sync requires a baseline and rejects 8K', () => {
  rejects(() => c.encodeAkitsuScalarWrite({ ...SMALL, observedPollingHz: undefined }, 'motionSync', true), 'BASELINE');
  rejects(() => c.encodeAkitsuScalarWrite({ ...SMALL, observedPollingHz: 8000 }, 'motionSync', true), 'UNSUPPORTED');
  assert.equal(c.encodeAkitsuScalarWrite({ ...SMALL, observedPollingHz: 8000 }, 'motionSync', false)[7], 0);
});

test('synthetic: scalar range and boolean coercion failures are explicit', () => {
  for (const value of [-1, 16, 2.5, NaN]) rejects(() => c.encodeAkitsuScalarWrite(SMALL, 'debounceMs', value), 'RANGE');
  for (const value of [0, 31, 1.5]) rejects(() => c.encodeAkitsuScalarWrite(SMALL, 'sleepMinutes', value), 'RANGE');
  for (const value of [0, 1, 'true', null]) rejects(() => c.encodeAkitsuScalarWrite(SMALL, 'angleSnap', value), 'ENUM');
  rejects(() => c.encodeAkitsuScalarWrite(SMALL, 'lodMm', 0.7), 'ENUM');
  rejects(() => c.encodeAkitsuScalarWrite(MEDIUM, 'lodMm', 1.5), 'ENUM');
});

test('synthetic: ambiguous status 2 preserves the failed raw frame', () => {
  const raw = reply([[1, 2], [8, 1]]);
  assert.throws(() => scalarRead(raw), error => {
    assert.equal(error.code, 'AMBIGUOUS_STATUS');
    assert.deepEqual(error.raw, raw);
    raw[8] = 99;
    assert.equal(error.raw[8], 1);
    return true;
  });
});

test('synthetic: unknown error and busy statuses never become success', () => {
  for (const status of [0, 1, 160, 162, 255]) rejects(() => scalarRead(reply([[1, status]])), 'STATUS');
});

test('synthetic: unknown scalar enum values are opaque and retained', () => {
  const raw = reply([[8, 7], [40, 183]]);
  const decoded = scalarRead(raw);
  assert.equal(decoded.known, false);
  assert.equal(decoded.value, undefined);
  assert.equal(decoded.wireValue, 7);
  assert.deepEqual(decoded.raw, raw);
  assert.equal(decoded.correlation, 'not-proven');
});

test('synthetic: all observed sleep disable sentinels keep their wire values', () => {
  for (const [high, low, value] of [[255, 255, 65535], [255, 0, 65280], [0, 0, 0]]) {
    const parsed = scalarRead(reply([[8, high], [9, low]]), 'sleepMinutes');
    assert.equal(parsed.value, null);
    assert.equal(parsed.wireValue, value);
  }
  const unusual = scalarRead(reply([[8, 0], [9, 61]]), 'sleepMinutes');
  assert.equal(unusual.known, false);
  assert.equal(unusual.wireValue, 61);
});

for (const hidIndex of [0, 1]) for (const byteLength of [64, 65]) {
  test(`synthetic: explicit framing hidIndex=${hidIndex} length=${byteLength}`, () => {
    const layout = { hidIndex, byteLength };
    const raw = reply([[8, 135]], layout);
    assert.equal(scalarRead(raw, 'lodMm', MEDIUM, layout).value, 0.7);
    assert.equal(c.decodeAkitsuDpiReply(SMALL, dpiReply(5, layout), layout).stages[4].x, 6400);
    assert.equal(c.decodeAkitsuButtonReply(SMALL, 1, buttonReply(1, [1], layout), layout).action.code, 1);
  });
}

test('synthetic: reply length and framing mismatch fail before decoding', () => {
  for (const length of [0, 8, 63, 65, 128]) rejects(() => scalarRead(new Uint8Array(length)), 'LENGTH');
  rejects(() => scalarRead(reply(), 'angleSnap', SMALL, { hidIndex: 2, byteLength: 64 }), 'FRAME');
  rejects(() => scalarRead(reply(), 'angleSnap', SMALL, { hidIndex: 0, byteLength: 63 }), 'FRAME');
  rejects(() => scalarRead([0, 161]), 'FRAME');
});

test('synthetic: DataView and Uint8Array offsets exclude backing-buffer neighbors', () => {
  const backing = new Uint8Array(90).fill(238);
  backing.set(reply([[8, 1]]), 13);
  const parsed = scalarRead(new DataView(backing.buffer, 13, 64));
  assert.equal(parsed.value, true);
  assert.equal(parsed.raw.length, 64);
  const parsed2 = scalarRead(backing.subarray(13, 77));
  backing[21] = 0;
  assert.equal(parsed.raw[8], 1);
  assert.equal(parsed2.raw[8], 1);
});

test('synthetic: DPI template changes exactly four bytes and preserves opaque fields', () => {
  const template = c.makeAkitsuDpiWriteTemplate(SMALL, dpiReply(), LAYOUT).bytes;
  template[0] = 91; template[1] = 92;
  for (let i = 32; i < 64; i++) template[i] = i + 80;
  const frozen = template.slice();
  const changed = c.patchAkitsuDpiWriteTemplate(SMALL, template, 3, 25550);
  for (let i = 0; i < 64; i++) if (i < 16 || i > 19) assert.equal(changed[i], frozen[i], `offset ${i}`);
  assert.deepEqual([...changed.slice(16, 20)], [99, 206, 99, 206]);
  assert.deepEqual(template, frozen);
});

test('synthetic: DPI setters enforce model maxima step and stage bounds', () => {
  const template = c.makeAkitsuDpiWriteTemplate(SMALL, dpiReply(), LAYOUT).bytes;
  for (const dpi of [0, 49, 51, 26050, Infinity, 100.5]) rejects(() => c.patchAkitsuDpiWriteTemplate(SMALL, template, 1, dpi), 'RANGE');
  for (const stage of [0, 6, 1.5]) rejects(() => c.patchAkitsuDpiWriteTemplate(SMALL, template, stage, 800), 'RANGE');
  assert.equal(c.patchAkitsuDpiWriteTemplate(MEDIUM, template, 5, 30000)[24], 117);
  rejects(() => c.encodeAkitsuActiveStageWrite(SMALL, 5, 4), 'RANGE');
});

test('synthetic: invalid DPI write headers and truncated templates are rejected', () => {
  const template = c.makeAkitsuDpiWriteTemplate(SMALL, dpiReply(), LAYOUT).bytes;
  rejects(() => c.patchAkitsuDpiWriteTemplate(SMALL, template.subarray(0, 63), 1, 800), 'LENGTH');
  for (const offset of [2, 3, 4, 5, 6]) {
    const changed = template.slice(); changed[offset] ^= 64;
    rejects(() => c.patchAkitsuDpiWriteTemplate(SMALL, changed, 1, 800), 'FRAME');
  }
});

test('synthetic: sixth DPI slot is readable but never enables six-stage writes', () => {
  const raw = dpiReply(6);
  const decoded = c.decodeAkitsuDpiReply(SMALL, raw, LAYOUT);
  assert.equal(decoded.stages.length, 6);
  assert.ok(decoded.warnings.some(warning => warning.includes('five-stage')));
  rejects(() => c.makeAkitsuDpiWriteTemplate(SMALL, raw, LAYOUT), 'RANGE');
  rejects(() => c.encodeAkitsuActiveStageWrite(SMALL, 6, 6), 'RANGE');
});

test('synthetic: nonstandard stored DPI axes remain intact and do not enable XY writes', () => {
  const raw = dpiReply(); raw[11] = 255; raw[12] = 255;
  const decoded = c.decodeAkitsuDpiReply(SMALL, raw, LAYOUT);
  assert.deepEqual(decoded.stages[0], { x: 400, y: 65535 });
  assert.ok(decoded.warnings.length >= 2);
  const template = c.makeAkitsuDpiWriteTemplate(SMALL, raw, LAYOUT).bytes;
  const changed = c.patchAkitsuDpiWriteTemplate(SMALL, template, 2, 800);
  assert.deepEqual([...changed.slice(8, 12)], [1,144,255,255]);
  assert.equal(m.AKITSU_MODELS.TD006.independentXY, false);
});

test('synthetic: malformed DPI count and wrong opcode fail with source bytes', () => {
  for (const count of [0, 7, 255]) rejects(() => c.decodeAkitsuDpiReply(SMALL, dpiReply(count), LAYOUT), 'RANGE');
  const raw = dpiReply(); raw[6] = 130;
  rejects(() => c.decodeAkitsuDpiReply(SMALL, raw, LAYOUT), 'OPCODE');
});

test('synthetic: active stage and profile unknown values remain opaque', () => {
  assert.equal(c.decodeAkitsuActiveStageReply(SMALL, reply([[8, 6]]), LAYOUT).known, false);
  const profile = c.decodeAkitsuProfileReply(reply([[7, 99], [60, 53]]), LAYOUT);
  assert.equal(profile.profile, 99);
  assert.equal(profile.known, false);
  assert.equal(profile.raw[60], 53);
});

test('synthetic: extra physical buttons stay Small-only', () => {
  for (const id of [28, 35]) {
    assert.equal(c.encodeAkitsuButtonRead(SMALL, id)[7], id);
    rejects(() => c.encodeAkitsuButtonRead(MEDIUM, id), 'ENUM');
  }
  for (const id of [0, 6, 20, 255]) rejects(() => c.encodeAkitsuButtonRead(SMALL, id), 'ENUM');
});

test('synthetic: button action unknown fields are retained without reinterpretation', () => {
  const raw = buttonReply(238, [17, 34, 51]); raw[63] = 209;
  const decoded = c.decodeAkitsuButtonReply(SMALL, 3, raw, LAYOUT);
  assert.equal(decoded.action, undefined);
  assert.deepEqual([...decoded.payload], [17,34,51]);
  assert.deepEqual(decoded.raw, raw);
  assert.equal(decoded.payloadLengthBasis, 'request-layout-derived-not-hardware-verified');
});

test('synthetic: oversized button reply payload is rejected', () => {
  const raw = buttonReply(); raw[11] = 255;
  rejects(() => c.decodeAkitsuButtonReply(SMALL, 1, raw, LAYOUT), 'LENGTH');
});

test('synthetic: button writes require complete unique baselines', () => {
  const baseline = buttonBaseline();
  rejects(() => c.encodeAkitsuButtonWrite(SMALL, 2, { kind: 'disabled' }, baseline.slice(0, 5)), 'BASELINE');
  baseline[6] = baseline[0];
  rejects(() => c.encodeAkitsuButtonWrite(SMALL, 2, { kind: 'disabled' }, baseline), 'BASELINE');
});

test('synthetic: last known left click cannot be removed', () => {
  rejects(() => c.encodeAkitsuButtonWrite(SMALL, 1, { kind: 'disabled' }, buttonBaseline()), 'LEFT_BUTTON');
  const baseline = buttonBaseline(); baseline[1].frame = buttonReply(1, [1]);
  const bytes = c.encodeAkitsuButtonWrite(SMALL, 1, { kind: 'disabled' }, baseline);
  assert.equal(bytes[9], 0);
  assert.equal(bytes[10], 0);
});

test('synthetic: unknown button actions do not satisfy the left-click guard', () => {
  const baseline = buttonBaseline(); baseline[0].frame = buttonReply(238, [1]);
  rejects(() => c.encodeAkitsuButtonWrite(SMALL, 2, { kind: 'disabled' }, baseline), 'LEFT_BUTTON');
  rejects(() => c.encodeAkitsuButtonWrite(SMALL, 2, { kind: 'unknown' }, baseline), 'UNSUPPORTED');
  rejects(() => c.encodeAkitsuButtonWrite(SMALL, 2, { kind: 'mouse', code: 255 }, baseline), 'ENUM');
});

test('synthetic: unrelated opaque button baselines are unchanged by a write plan', () => {
  const baseline = buttonBaseline(); baseline[2].frame = buttonReply(238, [91,92,93]);
  const frozen = baseline.map(entry => entry.frame.slice());
  const bytes = c.encodeAkitsuButtonWrite(SMALL, 2, { kind: 'mouse', code: 17 }, baseline);
  assert.equal(bytes[11], 17);
  baseline.forEach((entry, i) => assert.deepEqual(entry.frame, frozen[i]));
});

test('synthetic: replay has no live transport imports or hidden write executor', () => {
  for (const name of ['models', 'codec', 'session']) {
    const source = fs.readFileSync(new URL(`../lib/protocols/arbiterstudio-r01-${name}.ts`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /navigator\.|requestDevice\(|sendFeatureReport\(|receiveFeatureReport\(|sendReport\(/);
  }
  const session = replay();
  assert.equal(session.hardwareValidated, false);
  assert.equal(session.qualification, 'offline-source-derived-unregistered');
  assert.equal(session.sendReport, undefined);
});

test('synthetic: replay supports all ordinary read selectors with no I/O', () => {
  const selections = [
    [{ kind: 'scalar', field: 'angleSnap' }, reply([[8, 1]])],
    [{ kind: 'dpi' }, dpiReply()],
    [{ kind: 'activeStage' }, reply([[8, 1]])],
    [{ kind: 'identity' }, reply([[9,55],[10,62],[11,0],[12,9]])],
    [{ kind: 'profile' }, reply([[7, 1]])],
    [{ kind: 'dpiColors' }, reply()],
    [{ kind: 'button', button: 1 }, buttonReply()],
  ];
  const session = replay();
  for (const [selection, bytes] of selections) {
    const request = session.beginRead(selection, 100, 50);
    assert.equal(request.data.length, 64);
    assert.equal(request.reportId, 0);
    const result = session.acceptReply(request.token, bytes, 110);
    assert.equal(result.hardwareValidated, false);
    assert.equal(result.wireCorrelationProven, false);
    assert.equal(session.state, 'ready');
    assert.equal(session.pendingCount, 0);
  }
});

test('synthetic: replay rejects concurrent reads and stale tokens', () => {
  const session = replay();
  const first = session.beginRead({ kind: 'profile' }, 100);
  rejects(() => session.beginRead({ kind: 'dpi' }, 100), 'STATE');
  rejects(() => session.acceptReply(first.token + 1, reply([[7, 1]]), 101), 'TOKEN');
  assert.equal(session.pendingCount, 1);
  session.acceptReply(first.token, reply([[7, 1]]), 102);
  rejects(() => session.acceptReply(first.token, reply(), 103), 'STATE');
});

test('synthetic: replay snapshots caller context layout and selection', () => {
  const context = { ...SMALL }; const layout = { ...LAYOUT }; const selection = { kind: 'scalar', field: 'pollingHz' };
  const session = new AkitsuOfflineReplaySession(context, layout);
  context.profile = 3; layout.hidIndex = 1;
  const request = session.beginRead(selection, 100);
  selection.field = 'sleepMinutes';
  assert.equal(request.data[6], 1);
  assert.equal(session.acceptReply(request.token, reply([[8, 2]]), 101).result.value, 500);
});

test('synthetic: disconnect clears pending state and rejects late replies', () => {
  const session = replay(); const request = session.beginRead({ kind: 'dpi' }, 100);
  session.disconnect(); session.disconnect();
  assert.equal(session.pendingCount, 0);
  rejects(() => session.acceptReply(request.token, dpiReply(), 101), 'DISCONNECTED');
  rejects(() => session.beginRead({ kind: 'dpi' }, 102), 'STATE');
});

test('synthetic: exact deadline is a terminal timeout with no retry', () => {
  const session = replay(); const request = session.beginRead({ kind: 'profile' }, 100, 10);
  rejects(() => session.acceptReply(request.token, reply([[7, 1]]), 110), 'TIMEOUT');
  assert.equal(session.state, 'failed'); assert.equal(session.pendingCount, 0);
  rejects(() => session.beginRead({ kind: 'profile' }, 111), 'STATE');
});

test('synthetic: clock rollback and deadline overflow fail explicitly', () => {
  const session = replay(); const request = session.beginRead({ kind: 'profile' }, 100, 10);
  rejects(() => session.acceptReply(request.token, reply([[7, 1]]), 99), 'TIME_ORDER');
  assert.equal(session.pendingCount, 0);
  const fresh = replay();
  rejects(() => fresh.beginRead({ kind: 'profile' }, Number.MAX_SAFE_INTEGER, 10), 'RANGE');
  assert.equal(fresh.state, 'ready');
});

test('synthetic: read failures and malformed replies terminate replay', () => {
  const session = replay(); const request = session.beginRead({ kind: 'dpi' }, 100);
  rejects(() => session.failRead(request.token, 'injected read failure'), 'READ_FAILED');
  assert.equal(session.pendingCount, 0); assert.equal(session.state, 'failed');
  const fresh = replay(); const next = fresh.beginRead({ kind: 'dpi' }, 100);
  rejects(() => fresh.acceptReply(next.token, new Uint8Array(5), 101), 'LENGTH');
  assert.equal(fresh.state, 'failed'); assert.equal(fresh.pendingCount, 0);
});
