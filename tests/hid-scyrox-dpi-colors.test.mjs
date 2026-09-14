import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {ScyroxColorDevice} from './helpers/scyrox-color-device.mjs';
import {SCYROX_SETTINGS_CASES} from './helpers/scyrox-settings-device.mjs';

const vite = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom', optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false}});
after(() => vite.close());
const {createScyroxSession} = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const codec = await vite.ssrLoadModule('/lib/protocols/scyrox-codec.ts');
const {canApplyHardwareCommand} = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const consent = {confirm: true}, client = device => createScyroxSession(device, {confirmRead: true, timeoutMs: 100, settleMs: 0});
const group = (state, stage) => state.settingGroups?.find(row => row.id === `dpiColor:${stage}`);
const color = (state, stage) => Object.fromEntries(group(state, stage).fields.map(field => [field.key, field.current]));

for (const variant of SCYROX_SETTINGS_CASES) for (const receiver of [false, true]) test(`Scyrox MID ${variant.mid} ${receiver ? 'receiver' : 'wired'} stores RGB without enabling a slot or light`, async () => {
  const device = new ScyroxColorDevice({...variant, receiver}), session = client(device);
  try {
    let state = await session.connect(); const before = device.memory.slice();
    assert.deepEqual(state.settingGroups.filter(row => row.id.startsWith('dpiColor:')).map(row => row.id), [1, 2, 3, 4, 5].map(stage => `dpiColor:${stage}`));
    assert.deepEqual(color(state, 1), {r: 17, g: 34, b: 51});
    assert.deepEqual(group(state, 5).color, {r: 'r', g: 'g', b: 'b'}); assert.equal(group(state, 5).section, 'lighting');
    state = await session.setSettingGroup('dpiColor:5', {r: 1, g: 254, b: 128}, consent);
    assert.deepEqual(color(state, 5), {r: 1, g: 254, b: 128});
    assert.equal(device.writes().length, 1); assert.deepEqual([...device.writes()[0].slice(0, 10)], [7, 0, 0, 60, 4, 1, 254, 128, 214, 0]);
    before.set([1, 254, 128, 214], 60); assert.deepEqual(device.memory, before);
    assert.equal(state.telemetry.dpiStages.length, 3); assert.equal(state.activeDpiStage.current, 2); assert.equal(device.memory[82], 0);
    const firstWrite = device.io.indexOf(device.writes()[0]); assert.equal(device.io[firstWrite + 1][0], 8); assert.equal(device.io[firstWrite + 1][3], 60);
    for (const value of [0, 255]) {
      state = await session.setSettingGroup('dpiColor:1', {r: value, g: value, b: value}, consent);
      assert.deepEqual(color(state, 1), {r: value, g: value, b: value});
    }
    const writes = device.writes().length; await session.setSettingGroup('dpiColor:1', {r: 255, g: 255, b: 255}, consent); assert.equal(device.writes().length, writes);
  } finally {await session.disconnect();}
});

test('Scyrox RGB address boundaries are independent from DPI and effect records', () => {
  for (const address of [44, 48, 52, 56, 60]) assert.equal(codec.encodeScyroxWrite(address, Uint8Array.of(1, 2, 3, 79))[4], 4);
  for (const address of [43, 45, 61, 64, 68, 72, 76, 78, 80, 82]) assert.throws(() => codec.encodeScyroxWrite(address, Uint8Array.of(1, 2, 3, 79)));
  assert.throws(() => codec.encodeScyroxWrite(44, Uint8Array.of(1, 2, 3, 80)));
  assert.throws(() => codec.encodeScyroxWrite(44, Uint8Array.of(1, 2, 82)));
});

for (const stage of [1, 3, 5]) test(`Scyrox bad color ${stage} is isolated without blocking another stored color`, async () => {
  const device = new ScyroxColorDevice(); device.memory[44 + (stage - 1) * 4 + 3] ^= 1; const session = client(device);
  try {
    const state = await session.connect(), before = device.memory.slice(), io = device.io.length;
    assert.equal(group(state, stage), undefined); assert.equal(state.pollingRate.current, 1000);
    await assert.rejects(session.setSettingGroup(`dpiColor:${stage}`, {r: 9, g: 8, b: 7}, consent)); assert.equal(device.io.length, io);
    await session.setSettingGroup('dpiColor:2', {r: 9, g: 8, b: 7}, consent); before.set([9, 8, 7, 61], 48); assert.deepEqual(device.memory, before);
  } finally {await session.disconnect();}
});

test('Scyrox color payload validation and fixed-profile operation remain exact', async () => {
  const device = new ScyroxColorDevice({fixedProfile: true}), session = client(device);
  try {
    const state = await session.connect(), io = device.io.length;
    for (const values of [{r: -1, g: 2, b: 3}, {r: 256, g: 2, b: 3}, {r: 1.5, g: 2, b: 3}, {r: NaN, g: 2, b: 3}, {r: '1', g: 2, b: 3}, {r: 1, g: 2}, {r: 1, g: 2, b: 3, mode: 1}, Object.create({r: 1, g: 2, b: 3})]) await assert.rejects(session.setSettingGroup('dpiColor:1', values, consent));
    for (const id of ['dpiColor:0', 'dpiColor:6', 'dpiColor:01', 'dpiColor:1.0', 'dpiColor:-1']) await assert.rejects(session.setSettingGroup(id, {r: 1, g: 2, b: 3}, consent));
    await assert.rejects(session.setSettingGroup('dpiColor:1', {r: 1, g: 2, b: 3})); assert.equal(device.io.length, io);
    assert.equal(canApplyHardwareCommand(state, {kind: 'settingGroup', groupId: 'dpiColor:1', values: {r: 0, g: 255, b: 255}}), true);
    const next = await session.setSettingGroup('dpiColor:1', {r: 0, g: 255, b: 255}, consent); assert.equal(next.settingsTarget, state.settingsTarget); assert.equal(device.writes().length, 1);
  } finally {await session.disconnect();}
});

for (const fault of ['ignored', 'other-color', 'dpi', 'light', 'profile', 'pairing', 'missing-get']) test(`Scyrox RGB ${fault} cannot pass as a verified edit`, async () => {
  const device = new ScyroxColorDevice(), session = client(device);
  try {
    await session.connect(); let publications = 0; session.addEventListener('statechange', () => publications++);
    if (fault === 'ignored') device.ignoreWrite = true;
    device.afterWrite = () => {
      if (fault === 'other-color') device.color(3, 20, 30, 40);
      if (fault === 'dpi') device.dpi(1, 1200, 1300);
      if (fault === 'light') device.scalar(82, 1);
      if (fault === 'profile') device.profile++;
      if (fault === 'pairing') device.rfid[0]++;
      if (fault === 'missing-get') device.onSend = frame => frame[0] === 8 ? false : undefined;
    };
    await assert.rejects(session.setSettingGroup('dpiColor:1', {r: 9, g: 8, b: 7}, consent)); assert.equal(device.writes().length, 1); assert.equal(publications, 0);
  } finally {await session.disconnect();}
});

test('Scyrox RGB captures its request and rejects stale queued writes', async () => {
  const device = new ScyroxColorDevice(), session = client(device);
  try {
    await session.connect(); const values = {r: 7, g: 8, b: 9}, first = session.setSettingGroup('dpiColor:2', values, consent), second = session.setSettingGroup('dpiColor:3', {r: 1, g: 2, b: 3}, consent);
    values.r = 200; const result = await Promise.allSettled([first, second]); assert.equal(result[0].status, 'fulfilled'); assert.equal(result[1].status, 'rejected'); assert.equal(device.writes().length, 1); assert.deepEqual([...device.memory.slice(48, 52)], [7, 8, 9, 61]);
  } finally {await session.disconnect();}
});
