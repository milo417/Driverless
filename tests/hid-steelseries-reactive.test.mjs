import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AeroxDevice } from './helpers/steelseries-aerox-device.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', resolve: { alias: { '@': root } }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const reactive = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-reactive.ts');
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-codec.ts');
const { createMouseSession } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { canApplyHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const vector = JSON.parse(readFileSync(new URL('./fixtures/steelseries-aerox-reactive.json', import.meta.url), 'utf8'));
const consent = { confirm: true };
const edit = () => ({ ...vector.edit });
const groupId = reactive.AEROX3_REACTIVE_GROUP;
const command = values => ({ kind: 'settingGroup', groupId, values });
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const fields = bytes => Object.fromEntries(vector.fieldOrder.map((key, index) => [key, bytes[index]]));
const group = state => state.settingGroups.find(item => item.id === groupId);
const session = device => createMouseSession(device, { confirmRead: true, timeoutMs: 100, hidApi: new EventTarget() });
const preserve = d => ({ table: d.snapshot().table, buttons: [...d.buttonBytes], polling: d.poll, brightness: d.brightness, defaultLighting: d.defaultLighting, increment: d.reactiveIncrement, effect: [...d.lightingEffect] });
function independentWindows(d) {
  const set = d.sent.findIndex(row => row[0] === 0x26), save = d.sent.findIndex(row => row[0] === 0x11);
  assert.ok(set >= 0 && save > set);
  for (const window of [d.sent.slice(set + 1, save), d.sent.slice(save + 1)]) {
    for (const id of [0xad, 0xae, 0xab, 0xa3, 0xaa, 0xa6]) assert.equal(window.filter(row => row[0] === id).length, 2);
    assert.equal(window.filter(row => row[0] === 0xac).length, 10);
  }
  assert.ok(d.sent.every(row => row[0] !== 0x27 && row[0] !== 0xa7));
}

test('A6 decodes exactly five native fields, copies bytes, and rejects framing errors', () => {
  const bytes = frame(...vector.replyPrefix), decoded = reactive.decodeAeroxReactive(bytes);
  assert.deepEqual([...decoded], vector.replyPrefix.slice(1)); decoded[2] = 99; assert.equal(bytes[3], 0);
  for (const bad of [bytes.slice(0, 6), frame(0x26, ...vector.initial), frame(0, ...vector.replyPrefix)]) assert.throws(() => reactive.decodeAeroxReactive(bad));
  bytes[63] = 1; assert.throws(() => reactive.decodeAeroxReactive(bytes));
});

test('native group states channel uncertainty, exposes all five fields and no guessed RGB picker', () => {
  const bytes = Uint8Array.from(vector.initial), result = reactive.aeroxReactiveGroup(bytes);
  assert.equal(result.id, groupId); assert.deepEqual(result.fields.map(field => field.key), vector.fieldOrder);
  assert.equal(result.color, undefined); assert.match(result.description.en, /RGB.*unverified/);
  assert.deepEqual(result.fields.slice(2).map(({ min, max, step }) => [min, max, step]), [[0, 255, 1], [0, 255, 1], [0, 255, 1]]);
  result.fields[2].current = 88; assert.equal(bytes[2], 11);
});

test('26 encoder matches literal native vector and preserves every other observed setting', () => {
  const config = new AeroxDevice().snapshot(), before = structuredClone(config);
  const result = reactive.encodeAeroxReactive(config, edit());
  assert.deepEqual(result.frame, frame(...vector.expectedSetPrefix)); assert.deepEqual(config, before);
  assert.deepEqual(result.expected, { ...before, reactive: Uint8Array.from(vector.expectedSetPrefix.slice(1)) });
  result.expected.buttons[0] = 255; result.expected.reactive[0] = 0; assert.deepEqual(config, before);
});

test('complete-field validation rejects absent, extra, inherited, noninteger or out-of-range values', () => {
  const config = new AeroxDevice().snapshot();
  for (const values of [null, {}, { ...edit(), extra: 1 }, Object.create(edit()), [1, 1, 0, 128, 255]]) assert.throws(() => reactive.encodeAeroxReactive(config, values));
  for (const key of vector.fieldOrder) {
    const missing = edit(); delete missing[key]; assert.throws(() => reactive.encodeAeroxReactive(config, missing));
    for (const value of [-1, NaN, Infinity, 0.5, '1', true, undefined, key === 'enabled' || key === 'randomColor' ? 2 : 256]) assert.throws(() => reactive.encodeAeroxReactive(config, { ...edit(), [key]: value }));
  }
});

test('both boolean values and byte endpoints are explicit, including dormant fixed colors', () => {
  const config = new AeroxDevice().snapshot();
  for (const enabled of [0, 1]) for (const randomColor of [0, 1]) {
    const values = { enabled, randomColor, component1: 255, component2: 0, component3: 255 };
    assert.deepEqual([...reactive.encodeAeroxReactive(config, values).frame.slice(0, 6)], [0x26, enabled, randomColor, 255, 0, 255]);
  }
});

test('well-framed unknown reactive flags are retained as raw values and cannot be edited', () => {
  for (const bytes of [[2, 0, 1, 2, 3], [1, 255, 3, 2, 1]]) {
    const observed = reactive.decodeAeroxReactive(frame(0xa6, ...bytes));
    assert.deepEqual([...observed], bytes); assert.equal(reactive.aeroxReactiveGroup(observed), null);
    assert.throws(() => reactive.encodeAeroxReactive({ ...new AeroxDevice().snapshot(), reactive: observed }, edit()));
  }
  for (const bytes of [null, [], new Uint8Array(4), new Uint8Array(6)]) assert.equal(reactive.aeroxReactiveGroup(bytes), null);
});

test('formal connection queries A6 twice without mode writes and publishes independently read fields', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const state = await s.connect();
    assert.deepEqual(group(state).fields.map(field => field.current), vector.initial);
    assert.equal(d.sent.filter(row => row[0] === 0xa6).length, 2); assert.equal(d.writes().length, 0);
    assert.ok(d.sent.every(row => ![0x27, 0xa7, 0x26].includes(row[0])));
    assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'defaultLighting'), false);
  } finally { await s.disconnect(); }
});

for (const defaultLighting of [0, 1]) test(`native reactive write with unobserved default mode ${defaultLighting} preserves mode and all unrelated values`, async () => {
  const d = new AeroxDevice(); d.defaultLighting = defaultLighting; d.buttonBytes[39] = 199;
  const before = preserve(d), s = session(d);
  try {
    const initial = await s.connect(); assert.equal(canApplyHardwareCommand(initial, command(edit())), true);
    const state = await performHardwareCommand(s, command(edit()));
    assert.deepEqual(group(state).fields.map(field => field.current), vector.expectedSetPrefix.slice(1));
    assert.deepEqual(d.reactiveBytes, d.persisted.reactive); assert.deepEqual(preserve(d), before);
    assert.deepEqual(d.writes().map(row => row[0]), [0x26, 0x11]); independentWindows(d);
  } finally { await s.disconnect(); }
});

test('disabled reactive settings retain all color bytes, and no-op requests never write or save', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect(); const values = { enabled: 0, randomColor: 1, component1: 255, component2: 0, component3: 73 };
    await s.setSettingGroup(groupId, values, consent); assert.deepEqual([...d.reactiveBytes], [0, 1, 255, 0, 73]);
    const count = d.writes().length; await s.setSettingGroup(groupId, values, consent); assert.equal(d.writes().length, count);
    assert.equal(d.saveCalls, 1);
  } finally { await s.disconnect(); }
});

test('invalid group requests and missing confirmation do zero I/O without closing a ready session', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const state = await s.connect(), sent = d.sent.length;
    assert.equal(canApplyHardwareCommand(state, command({ ...edit(), component1: 256 })), false);
    await assert.rejects(s.setSettingGroup(groupId, edit()), /confirmation/);
    for (const values of [{}, { ...edit(), enabled: 2 }, { ...edit(), component2: 3.5 }]) await assert.rejects(s.setSettingGroup(groupId, values, consent));
    assert.equal(d.sent.length, sent); assert.equal(d.opened, true);
  } finally { await s.disconnect(); }
});

for (const field of ['reactive', 'buttons']) test(`stale ${field} bytes reject a reactive draft before SET or SAVE`, async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect(); if (field === 'reactive') d.reactiveBytes[4] ^= 1; else d.buttonBytes[39] ^= 1;
    await assert.rejects(s.setSettingGroup(groupId, edit(), consent), /since display/);
    assert.equal(d.writes().length, 0); const sent = d.sent.length;
    await assert.rejects(s.setSettingGroup(groupId, edit(), consent), /Read Aerox/); assert.equal(d.sent.length, sent);
    await s.read(); await s.setSettingGroup(groupId, edit(), consent); assert.equal(d.saveCalls, 1);
  } finally { await s.disconnect(); }
});

test('reactive changes also invalidate stale existing DPI writes', async () => {
  const d = new AeroxDevice(), s = session(d);
  try { await s.connect(); d.reactiveBytes[2] ^= 1; await assert.rejects(s.setDpi(1600, consent), /since display/); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); }
});

test('queued drafts retain invocation values and cannot silently use the previous write result', async () => {
  const d = new AeroxDevice(), s = session(d), values = edit();
  try {
    await s.connect(); const first = s.setSettingGroup(groupId, values, consent), second = s.setSettingGroup(groupId, { ...values, component1: 19 }, consent);
    values.component3 = 17;
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    assert.deepEqual([...d.reactiveBytes], [1, 1, 0, 128, 255]); assert.deepEqual(d.writes().map(row => row[0]), [0x26, 0x11]);
  } finally { await s.disconnect(); }
});

for (const fault of ['ignored', 'live-component', 'post-save']) test(`reactive ${fault} cannot pass on ACK or publish an optimistic state`, async () => {
  const d = new AeroxDevice(), s = session(d); let publications = 0;
  s.addEventListener('statechange', () => publications++);
  try {
    await s.connect();
    if (fault === 'ignored') d.ignoreSettings.add(0x26);
    d.onReply = (_reply, request) => { if (fault !== 'ignored' && request[0] === (fault === 'post-save' ? 0x11 : 0x26)) d.reactiveBytes[4] ^= 1; };
    await assert.rejects(s.setSettingGroup(groupId, edit(), consent), /readback mismatch/);
    assert.equal(publications, 1); assert.equal(d.saveCalls, fault === 'post-save' ? 1 : 0);
    assert.equal(d.sent.filter(row => row[0] === 0x26).length, 1);
    d.onReply = undefined; assert.ok(group(await s.read()));
  } finally { await s.disconnect(); }
});

test('unsupported reactive values remove only this group and fresh read restores it', async () => {
  const d = new AeroxDevice(); d.reactiveBytes[0] = 2; const s = session(d);
  try {
    let state = await s.connect(); assert.equal(group(state), undefined); assert.equal(state.dpi.current, 800);
    assert.equal(state.pollingRate.current, 1000); assert.equal(state.buttonActions.buttons.length, 6);
    assert.equal(state.settingGroups[0].id, codec.AEROX3_BRIGHTNESS_GROUP); assert.deepEqual(state.featureIssues.map(issue => issue.feature), ['lighting']);
    const sent = d.sent.length; await assert.rejects(s.setSettingGroup(groupId, edit(), consent)); assert.equal(d.sent.length, sent);
    await s.setButtonAction(2, 'mouse:middle', consent); assert.equal(d.reactiveBytes[0], 2);
    d.reactiveBytes[0] = 0; state = await s.read(); assert.ok(group(state)); assert.deepEqual(state.featureIssues, []);
  } finally { await s.disconnect(); }
});

test('unsupported polling and brightness do not disable reactive writes', async () => {
  const d = new AeroxDevice(); d.poll = 9; d.brightness = 101; const s = session(d);
  try {
    await s.connect(); const state = await s.setSettingGroup(groupId, edit(), consent);
    assert.ok(group(state)); assert.equal(state.pollingRate, undefined); assert.equal(d.poll, 9); assert.equal(d.brightness, 101);
    assert.deepEqual(state.featureIssues.map(issue => issue.feature), ['polling-rate', 'lighting']);
  } finally { await s.disconnect(); }
});

test('zero brightness preserves configuration without claiming a visible effect or durable persistence', async () => {
  const d = new AeroxDevice(); d.brightness = 0; d.ignoreSave = true; const s = session(d);
  try {
    await s.connect(); const state = await s.setSettingGroup(groupId, edit(), consent);
    assert.equal(d.brightness, 0); assert.deepEqual([...d.persisted.reactive], vector.initial);
    assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
    assert.match(group(state).description.en, /Zero brightness/);
  } finally { await s.disconnect(); }
});

for (const fault of ['short', 'padding', 'wrong-command', 'timeout']) test(`A6 ${fault} fails transport without a cached or invented reactive value`, async () => {
  const d = new AeroxDevice(), s = session(d);
  d.onReply = (reply, request) => {
    if (request[0] !== 0xa6) return;
    if (fault === 'timeout') return false;
    if (fault === 'padding') reply[63] = 1;
    if (fault === 'wrong-command') reply[0] = 0x26;
    if (fault === 'short') { d.emitReply(reply.slice(0, 6)); return false; }
  };
  try { await assert.rejects(s.connect()); const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('unstable A6 snapshots fail before publishing and can be re-read once stable', async () => {
  const d = new AeroxDevice(), s = session(d); let reads = 0;
  d.onReply = (reply, request) => { if (request[0] === 0xa6 && ++reads === 2) reply[5] ^= 1; };
  try { await assert.rejects(s.connect(), /changed during read/); assert.equal(d.writes().length, 0); d.onReply = undefined; assert.ok(group(await s.read())); }
  finally { await s.disconnect(); }
});

test('cancel immediately after SET26 prevents SAVE and subsequent writes', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x26) { s.cancel(); return false; } };
    await assert.rejects(s.setSettingGroup(groupId, edit(), consent), /cancelled/); assert.equal(d.saveCalls, 0);
    const count = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, count);
  } finally { await s.disconnect(); }
});

test('real unified group renders native labels, all five controls and busy/stale locks without I/O', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const state = await s.connect(), sent = d.sent.length;
    const render = extra => visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls, { state, connected: true, initialTab: 'lighting', onApply: () => assert.fail('SSR wrote'), onApplyCommand: () => assert.fail('SSR wrote'), ...extra })));
    const html = render({});
    for (const label of ['自定义反应式灯效', '随机颜色', '原生颜色分量 1', '原生颜色分量 2', '原生颜色分量 3']) assert.ok(html.includes(label));
    assert.match(html, /max="255"/); assert.doesNotMatch(html, /type="color"/);
    for (const extra of [{ busy: true }, { readbackStale: true }]) for (const tag of render(extra).match(/<(?:input|select)\b[^>]*>/g) ?? []) assert.match(tag, /disabled/);
    assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});
