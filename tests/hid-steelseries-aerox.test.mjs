import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AeroxDevice, aeroxChannel, fixtureKind } from './helpers/steelseries-aerox-device.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-codec.ts');
const { createSteelSeriesAerox3Session, matchSteelSeriesAerox3Adapter } = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-session.ts');
const { matchSteelSeriesAdapter } = await vite.ssrLoadModule('/lib/protocols/steelseries-session.ts');
const { canApplyHardwareCommand, canDispatchHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const consent = { confirm: true };
const pairs = (...values) => values.map(x => ({ x, y: x }));
const session = (device, options = {}) => createSteelSeriesAerox3Session(device, { confirmRead: true, timeoutMs: 100, ...options });
const frame = (...bytes) => { const result = new Uint8Array(64); result.set(bytes); return result; };
const config = () => ({ table: { count: 3, active: 1, codes: [8, 18, 36, 245, 0] }, reactive: Uint8Array.from([0, 0, 11, 22, 33]), pollingCode: 1, brightness: 60, buttons: Uint8Array.from([1, 2, 3, 4, 5, 48, 49, 50].flatMap(code => [code, 0, 0, 0, 0])) });
const groupCommand = value => ({ kind: 'settingGroup', groupId: codec.AEROX3_BRIGHTNESS_GROUP, values: { brightness: value } });
const never = () => assert.fail('Rendering must not perform I/O');

function assertReadWindows(device, setCommand) {
  const set = device.sent.findIndex(row => row[0] === setCommand);
  const save = device.sent.findIndex(row => row[0] === 0x11);
  assert.ok(set >= 0 && save > set);
  for (const window of [device.sent.slice(set + 1, save), device.sent.slice(save + 1)]) {
    for (const command of [0xad, 0xae, 0xab, 0xa3, 0xaa, 0xa6]) assert.equal(window.filter(row => row[0] === command).length, 2);
    assert.equal(window.filter(row => row[0] === 0xac).length, 10);
  }
}

test('Aerox codec uses exact 64-byte command framing and copied DataView windows', () => {
  const command = codec.aeroxCommand(0x2b, 2);
  assert.equal(command.length, 64); assert.deepEqual([...command.slice(0, 3)], [0x2b, 2, 0]);
  for (const value of [-1, 256, 1.2, NaN, '2']) assert.throws(() => codec.aeroxCommand(0x2b, value));
  assert.throws(() => codec.aeroxCommand(0x2d, ...new Array(64).fill(0)));
  const bytes = new Uint8Array(72); bytes.set(command, 4);
  const copy = codec.aeroxInput(new DataView(bytes.buffer, 4, 64)); copy[0] = 0;
  assert.equal(bytes[4], 0x2b);
  for (const size of [32, 63, 65]) assert.throws(() => codec.aeroxInput(new DataView(new ArrayBuffer(size))));
});

test('Aerox firmware gate includes the build suffix and validates reply padding', () => {
  const bytes = frame(0x90); bytes.set(new TextEncoder().encode('1.0.22 +1922679c'), 1);
  codec.verifyAeroxFirmware(bytes);
  for (const at of [0, 1, 10, 63]) { const bad = bytes.slice(); bad[at] ^= 1; assert.throws(() => codec.verifyAeroxFirmware(bad)); }
  assert.throws(() => codec.aeroxReply(frame(0x2b, 2), 0xab, 1));
  codec.verifyAeroxAck(frame(0x2b, 0), 0x2b);
  assert.throws(() => codec.verifyAeroxAck(frame(0x2b, 1), 0x2b));
});

test('Aerox complete table is zero-based and preserves opaque disabled codes', () => {
  assert.deepEqual(codec.decodeAeroxTable(frame(0xad, 3, 1, 8, 18, 36, 245, 0)), config().table);
  for (const bytes of [frame(0xad, 0, 0), frame(0xad, 6, 0), frame(0xad, 3, 3, 8, 18, 36), frame(0xad, 3, 1, 8, 255, 36), frame(0x1b, 3, 1, 8, 18, 36)]) assert.throws(() => codec.decodeAeroxTable(bytes));
  const padding = frame(0xad, 3, 1, 8, 18, 36); padding[63] = 1;
  assert.throws(() => codec.decodeAeroxTable(padding));
  codec.verifyAeroxSlot(frame(0xac, 0, 245), config().table, 3);
  assert.throws(() => codec.verifyAeroxSlot(frame(0xac, 1, 245), config().table, 3));
});

test('Aerox encoders preserve hidden slots and all unrelated observed fields', () => {
  const before = config(), saved = structuredClone(before);
  const dpi = codec.encodeAeroxDpi(before, 2, 1600);
  assert.deepEqual([...dpi.frame.slice(0, 8)], [0x2d, 3, 1, 8, 36, 36, 245, 0]);
  const active = codec.encodeAeroxActiveStage(before, 1);
  assert.deepEqual([...active.frame.slice(0, 8)], [0x2d, 3, 0, 8, 18, 36, 245, 0]);
  const reduced = codec.encodeAeroxTable(before, pairs(400, 800));
  assert.deepEqual([...reduced.frame.slice(0, 8)], [0x2d, 2, 1, 8, 18, 36, 245, 0]);
  const expanded = codec.encodeAeroxTable(before, pairs(200, 400, 800, 1600, 8500));
  assert.deepEqual([...expanded.frame.slice(0, 8)], [0x2d, 5, 1, 4, 8, 18, 36, 197]);
  assert.deepEqual([...codec.encodeAeroxPolling(before, 500).frame.slice(0, 3)], [0x2b, 2, 0]);
  assert.deepEqual([...codec.encodeAeroxBrightness(before, 0).frame.slice(0, 3)], [0x23, 0, 0]);
  dpi.expected.table.codes[0] = 0; reduced.expected.table.codes[1] = 0;
  assert.deepEqual(before, saved);
});

test('Aerox table and scalar validation rejects sparse, unlinked and out-of-range inputs', () => {
  const sparse = new Array(3); sparse[0] = { x: 400, y: 400 }; sparse[2] = { x: 1600, y: 1600 };
  for (const rows of [null, [], pairs(800), pairs(400, 850), pairs(400, 8600), pairs(400, NaN), sparse, [null, null], [{ x: 400, y: 400 }, { x: 800, y: 900 }]]) assert.throws(() => codec.encodeAeroxTable(config(), rows));
  for (const value of [-1, 101, 50.5, NaN, '50']) assert.throws(() => codec.encodeAeroxBrightness(config(), value));
  for (const value of [0, 3.5, 5]) assert.throws(() => codec.encodeAeroxActiveStage(config(), value));
  assert.throws(() => codec.encodeAeroxPolling(config(), 8000));
});

test('Aerox discovery rejects bootloader, adjacent identity, sync, report and Rival 3 layouts', () => {
  const d = new AeroxDevice();
  assert.equal(matchSteelSeriesAerox3Adapter(d)?.adapterId, 'steelseries-aerox3');
  assert.equal(matchSteelSeriesAdapter(d), null);
  for (const pid of [0x1824, 0x1837, 0x1838]) { d.productId = pid; assert.equal(matchSteelSeriesAerox3Adapter(d), null); }
  d.productId = 0x1836;
  for (const mutate of [c => c.usagePage = 0xff00, c => c.children.push(aeroxChannel()), c => c.inputReports[0].items[0].reportCount = 32, c => c.outputReports[0].reportId = 1, c => c.featureReports[0].items[0].reportCount = 513]) {
    d.collections = [aeroxChannel()]; mutate(d.collections[0]); assert.equal(matchSteelSeriesAerox3Adapter(d), null);
  }
});

test('Aerox read consent fails before opening or sending', async () => {
  const d = new AeroxDevice(), s = createSteelSeriesAerox3Session(d);
  try { await assert.rejects(s.connect(), /confirmation/); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0); }
  finally { await s.disconnect(); }
});

test('Aerox connect verifies firmware and two complete independent snapshots without writes', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const state = await s.connect();
    assert.match(fixtureKind, /not a hardware capture/);
    assert.equal(state.dpi.current, 800); assert.equal(state.activeDpiStage.current, 2);
    assert.equal(state.pollingRate.current, 1000); assert.equal(state.settingGroups[0].fields[0].current, 60);
    assert.deepEqual(state.telemetry.dpiStages, pairs(400, 800, 1600)); assert.equal(state.hardwareVerified, false);
    assert.deepEqual(d.sent.map(row => row[0]), [0, 1].flatMap(() => [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xa3, 0xaa, 0xa6, 0x90]));
    assert.equal(d.writes().length, 0);
    state.telemetry.dpiStages[0].x = 8500;
    const reread = await s.read(); assert.equal(reread.telemetry.dpiStages[0].x, 400);
  } finally { await s.disconnect(); }
});

test('Aerox unreviewed firmware sends only the firmware GET and exposes no settings', async () => {
  const d = new AeroxDevice(); d.firmware = '1.0.22 +00000000'; const s = session(d);
  try { await assert.rejects(s.connect(), /firmware/); assert.deepEqual(d.sent.map(row => row[0]), [0x90]); }
  finally { await s.disconnect(); }
});

test('Aerox shared whole-table command uses 2D, independent GETs and SAVE 11', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const initial = await s.connect(), command = { kind: 'dpiTable', stages: pairs(200, 400, 800, 1600, 8500) };
    assert.equal(canApplyHardwareCommand(initial, command), true); assert.equal(canDispatchHardwareCommand(initial, s, command), true);
    const state = await performHardwareCommand(s, command);
    assert.deepEqual(d.codes, [4, 8, 18, 36, 197]); assert.equal(d.active, 1);
    assert.deepEqual(state.telemetry.dpiStages, command.stages); assert.equal(state.dpi.current, 400);
    assert.deepEqual(d.writes().map(row => row[0]), [0x2d, 0x11]); assertReadWindows(d, 0x2d);
  } finally { await s.disconnect(); }
});

test('Aerox stage editing, selection and polling use their own native frame shapes', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect();
    let state = await s.setDpiStage(1, 200, consent); assert.equal(state.dpi.current, 800);
    state = await s.setActiveDpiStage(1, consent); assert.equal(state.dpi.current, 200);
    state = await s.setDpi(400, consent); assert.equal(state.dpi.current, 400);
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500);
    assert.deepEqual(d.codes.slice(3), [245, 0]);
    assert.deepEqual(d.writes().map(row => row[0]), [0x2d, 0x11, 0x2d, 0x11, 0x2d, 0x11, 0x2b, 0x11]);
    assert.ok(d.writes().every(row => row.length === 64));
  } finally { await s.disconnect(); }
});

test('Aerox shared brightness group preserves DPI, polling, buttons and the current effect', async () => {
  const d = new AeroxDevice(), s = session(d), codes = [...d.codes], buttons = [...d.opaqueButtons], effect = [...d.lightingEffect];
  try {
    const initial = await s.connect(), command = groupCommand(25);
    assert.equal(canApplyHardwareCommand(initial, command), true); assert.equal(canDispatchHardwareCommand(initial, s, command), true);
    const state = await performHardwareCommand(s, command);
    assert.equal(state.settingGroups[0].fields[0].current, 25); assert.equal(d.poll, 1);
    assert.deepEqual(d.codes, codes); assert.deepEqual(d.opaqueButtons, buttons); assert.deepEqual(d.lightingEffect, effect);
    assert.deepEqual(d.writes().map(row => row[0]), [0x23, 0x11]); assertReadWindows(d, 0x23);
  } finally { await s.disconnect(); }
});

test('Aerox invalid edits and absent consent do zero I/O; unchanged values never save', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const state = await s.connect(), sent = d.sent.length;
    await assert.rejects(s.setDpi(1600));
    for (const value of [199, 850, 8501, NaN]) await assert.rejects(s.setDpi(value, consent));
    for (const values of [{}, { brightness: 101 }, { brightness: 50, extra: 1 }, null]) await assert.rejects(s.setSettingGroup(codec.AEROX3_BRIGHTNESS_GROUP, values, consent));
    await assert.rejects(s.setSettingGroup('other-group', { brightness: 50 }, consent));
    await assert.rejects(s.setDpiTable(pairs(400), consent)); assert.equal(d.sent.length, sent);
    await s.setDpiTable(state.telemetry.dpiStages, consent); await s.setPollingRate(1000, consent);
    assert.equal(d.writes().length, 0);
  } finally { await s.disconnect(); }
});

test('Aerox freezes submitted data and rejects queued edits from an older display', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect(); const values = pairs(400, 1600, 3200, 6400);
    const first = s.setDpiTable(values, consent), second = s.setPollingRate(500, consent);
    values[1].x = 200; values[1].y = 200; values.pop();
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[0].value.dpi.current, 1600);
    assert.equal(results[1].status, 'rejected'); assert.equal(d.count, 4); assert.equal(d.poll, 1);
    assert.deepEqual(d.writes().map(row => row[0]), [0x2d, 0x11]);
    await s.read(); await s.setPollingRate(500, consent); assert.equal(d.poll, 2);
  } finally { await s.disconnect(); }
});

test('Aerox well-framed optional domain failures remain local and recover on a fresh read', async () => {
  const d = new AeroxDevice(); d.poll = 9; d.brightness = 101; const s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.pollingRate, undefined); assert.deepEqual(state.settingGroups.map(group => group.id), ['steelseries-aerox3-reactive']);
    assert.deepEqual(state.featureIssues.map(issue => issue.feature), ['polling-rate', 'lighting']); assert.equal(state.dpi.current, 800);
    const sent = d.sent.length;
    await assert.rejects(s.setPollingRate(500, consent)); await assert.rejects(s.setSettingGroup(codec.AEROX3_BRIGHTNESS_GROUP, { brightness: 50 }, consent));
    assert.equal(d.sent.length, sent);
    state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.poll, 9); assert.equal(d.brightness, 101);
    d.poll = 2; d.brightness = 40; state = await s.read();
    assert.deepEqual(state.featureIssues, []); assert.equal(state.pollingRate.current, 500); assert.equal(state.settingGroups[0].fields[0].current, 40);
  } finally { await s.disconnect(); }
});

for (const command of [0x2d, 0x2b, 0x23]) test(`Aerox ACK for ignored SET ${command.toString(16)} cannot pass independent live readback`, async () => {
  const d = new AeroxDevice(), s = session(d); let publications = 0;
  s.addEventListener('statechange', () => publications++);
  try {
    await s.connect(); d.ignoreSettings.add(command);
    const write = command === 0x2d ? s.setDpi(1600, consent) : command === 0x2b ? s.setPollingRate(500, consent) : s.setSettingGroup(codec.AEROX3_BRIGHTNESS_GROUP, { brightness: 20 }, consent);
    await assert.rejects(write, /live readback/); assert.equal(d.saveCalls, 0); assert.equal(publications, 1);
    assert.equal(d.opened, true); const count = d.sent.length;
    await assert.rejects(s.setDpi(2000, consent), /Read Aerox/); assert.equal(d.sent.length, count);
    await s.read(); assert.equal(publications, 2);
  } finally { await s.disconnect(); }
});

test('Aerox detects post-save changes without publishing an optimistic success', async () => {
  const d = new AeroxDevice(), s = session(d); let publications = 0;
  s.addEventListener('statechange', () => publications++);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x11) d.poll = 2; };
    await assert.rejects(s.setDpi(1600, consent), /post-save/); assert.equal(d.saveCalls, 1); assert.equal(publications, 1);
    const state = await s.read(); assert.equal(state.pollingRate.current, 500);
  } finally { await s.disconnect(); }
});

test('Aerox live post-save equality never claims power-cycle persistence', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect(); d.ignoreSave = true;
    const state = await s.setDpi(1600, consent);
    assert.equal(state.dpi.current, 1600); assert.equal(d.persisted.table.codes[1], 18);
    assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
  } finally { await s.disconnect(); }
});

for (const fault of ['wrong-command', 'short', 'padding', 'slot', 'active', 'timeout']) test(`Aerox ${fault} response blocks settings and closes unsafe transport`, async () => {
  const d = new AeroxDevice(), s = session(d);
  d.onReply = (reply, request) => {
    if (request[0] === 0x90 && fault === 'wrong-command') reply[0] = 0xad;
    if (request[0] === 0x90 && fault === 'short') { d.emitReply(reply.slice(0, 32)); return false; }
    if (request[0] === 0x90 && fault === 'padding') reply[63] = 1;
    if (request[0] === 0xac && fault === 'slot') reply[2] ^= 1;
    if (request[0] === 0xae && fault === 'active') reply[1] = 0;
    if (request[0] === 0xab && fault === 'timeout') return false;
  };
  try { await assert.rejects(s.connect()); const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Aerox cancellation after a setting command prevents save and later traffic', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    await s.connect(); d.onSend = request => { if (request[0] === 0x2d) { s.cancel(); return false; } };
    await assert.rejects(s.setDpi(1600, consent), /cancelled/); assert.equal(d.saveCalls, 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});

test('Aerox ownership prevents a second session from closing the first handle', async () => {
  const d = new AeroxDevice(), first = session(d), second = session(d);
  try {
    const results = await Promise.allSettled([first.connect(), second.connect()]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    await second.disconnect(); assert.equal(d.opened, true); assert.equal(d.closeCalls, 0);
    await first.read();
  } finally { await first.disconnect(); await second.disconnect(); }
});

test('Aerox cancellation during open closes the late handle', async () => {
  const d = new AeroxDevice(); let release; d.onOpen = () => new Promise(resolve => { release = resolve; });
  const s = session(d), connecting = s.connect(); void connecting.catch(() => undefined);
  await new Promise(resolve => setImmediate(resolve)); s.cancel(); release();
  await assert.rejects(connecting, /cancelled/); await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1);
});

test('Aerox shared controls render native limits and lock edits while busy or stale', async () => {
  const d = new AeroxDevice(), s = session(d);
  try {
    const state = await s.connect(), sent = d.sent.length;
    const render = props => visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls, { state, connected: true, initialTab: 'performance', onApply: never, onApplyCommand: never, ...props })));
    const performance = render({}); assert.match(performance, /保存全部/); assert.match(performance, /max="8500"/); assert.match(performance, /step="100"/);
    const lighting = render({ initialTab: 'lighting' }); assert.match(lighting, /Aerox 灯光亮度/); assert.match(lighting, /max="100"/);
    for (const props of [{ busy: true }, { connected: false, readbackStale: true }]) {
      for (const input of render(props).match(/<input\b[^>]*type="number"[^>]*>/g) || []) assert.match(input, /disabled=""/);
    }
    assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test('publication cancellation rejects '+operation+' after a state subscriber closes the session', async () => {
  const device = new AeroxDevice(); let io = 0;
  for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
    const original = device[method].bind(device); device[method] = (...args) => { io++; return original(...args); };
  }
  const current = session(device, {timeoutMs: 1000});
  try {
    const state = operation === 'connect' ? undefined : await current.connect();
    let published = 0, disconnected = 0;
    current.addEventListener('disconnect', () => disconnected++);
    current.addEventListener('statechange', () => { published++; current.cancel(); }, {once: true});
    const pending = operation === 'connect' ? current.connect() : operation === 'read' ? current.read()
      : current.setPollingRate(operation === 'no-op' ? state.pollingRate.current : state.pollingRate.current === 500 ? 1000 : 500, {confirm: true});
    await assert.rejects(pending, /cancel/i);
    const stoppedAt = io; await assert.rejects(current.read(), /cancel/i);
    assert.equal(io, stoppedAt); assert.equal(published, 1); assert.equal(disconnected, 1);
  } finally { await current.disconnect(); assert.equal(device.opened, false); }
});

test('capture-once: Aerox linked table validates the exact axis value it encodes',()=>{
 let reads=0;const row={get x(){return ++reads===1?400:800;},y:400};
 const edit=codec.encodeAeroxTable(config(),[row,{x:800,y:800},{x:1600,y:1600}]);
 assert.equal(reads,1);assert.equal(edit.expected.table.codes[0],8);assert.equal(edit.frame[3],8);
});
test('capture-once: Aerox requested no-op preserves all current raw fields',async()=>{
 const d=new AeroxDevice(),s=session(d);try{
  const state=await s.connect(),before=d.snapshot(),rows=structuredClone(state.telemetry.dpiStages);let reads=0;
  rows[0]={get x(){return ++reads===1?400:800;},y:400};await s.setDpiTable(rows,consent);
  assert.equal(reads,1);assert.equal(d.saveCalls,0);assert.equal(d.sent.filter(q=>[0x2d,0x11].includes(q[0])).length,0);assert.deepEqual(d.snapshot(),before);
 }finally{await s.disconnect();}
});
test('capture-once: Aerox accessor exceptions reject the promise before I/O',async()=>{
 const d=new AeroxDevice(),s=session(d);try{
  const state=await s.connect(),rows=structuredClone(state.telemetry.dpiStages),sent=d.sent.length,failure=new Error('caller axis failed');
  rows[0]={get x(){throw failure;},y:400};let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,consent);});await assert.rejects(pending,error=>error===failure);assert.equal(d.sent.length,sent);
 }finally{await s.disconnect();}
});

for(const mode of ['invalid-tail','valid-tail','sparse-tail','no-op-growth'])test(`DPI table outer capture aerox: ${mode} cannot change the captured row list`,async()=>{
  const d=new AeroxDevice(),s=session(d);
  try{
    const before=await s.connect(),rows=structuredClone(before.telemetry.dpiStages),last=rows.length-1;
    if(mode==='invalid-tail')rows[last]={x:NaN,y:NaN};
    if(mode==='valid-tail')rows[last]={x:1200,y:1200};
    if(mode==='sparse-tail')delete rows[last];
    const expected=mode==='valid-tail'?rows.map(row=>({...row})):undefined;if(expected)expected[0]={x:800,y:800};
    let xReads=0,yReads=0;
    rows[0]={get x(){xReads++;if(mode==='no-op-growth')rows.push({x:1600,y:1600});else{rows[last]={x:NaN,y:NaN};rows.length=1;}return mode==='no-op-growth'?400:800;},get y(){yReads++;return mode==='no-op-growth'?400:800;}};
    const sent=d.sent.length;
    if(mode==='invalid-tail'||mode==='sparse-tail'){
      let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,consent);});await assert.rejects(pending);assert.equal(d.sent.length,sent);assert.equal(d.opened,true);
    }else{
      const after=await s.setDpiTable(rows,consent);assert.equal(xReads,1);assert.equal(yReads,1);assert.deepEqual(after.telemetry.dpiStages,expected??before.telemetry.dpiStages);assert.equal(after.telemetry.activeStage,before.telemetry.activeStage);
      assert.deepEqual(d.codes.slice(3),[245,0]);if(mode==='no-op-growth'){assert.equal(d.saveCalls,0);assert.equal(d.sent.filter(q=>[0x2d,0x11].includes(q[0])).length,0);}else assert.equal(d.saveCalls,1);
    }
  }finally{await s.disconnect();}
});
