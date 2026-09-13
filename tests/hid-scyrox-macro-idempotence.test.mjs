import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {ScyroxSettingsDevice, SCYROX_SETTINGS_CASES} from './helpers/scyrox-settings-device.mjs';

const vite = await createServer({root:fileURLToPath(new URL('..', import.meta.url)), configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false, ws:false}});
after(() => vite.close());
const {createScyroxSession} = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const consent = {confirm:true}, slot = 4, address = 768 + (slot - 1) * 384;
const events = () => [{type:'key', usage:4, pressed:true}, {type:'delay', milliseconds:10}, {type:'key', usage:4, pressed:false}, {type:'delay', milliseconds:20}];
function seeded(options = {}) {
  const device = new ScyroxSettingsDevice(options);
  const raw = new Uint8Array(384); raw.fill(0xa7); raw[0] = 1; raw[1] = 77;
  const data = [2, 0x81, 4, 0, 0, 10, 0x41, 4, 0, 0, 20];
  data.push((85 - data.reduce((sum, value) => sum + value, 0)) & 255);
  raw.set(data, 31); device.memory.set(raw, address);
  device.memory.set([6, 3, 2, 74], 108);
  return device;
}
const create = device => createScyroxSession(device, {confirmRead:true, timeoutMs:100, settleMs:0});

for (const row of SCYROX_SETTINGS_CASES) for (const receiver of [false, true]) test(`Scyrox MID ${row.mid} ${receiver ? 'receiver' : 'wired'} unchanged macro keeps binding and emits no SET`, async () => {
  const device = seeded({...row, receiver}), session = create(device);
  try {
    const initial = await session.connect(), memory = device.memory.slice();
    assert.deepEqual(initial.macros.slots[3].events, events());
    assert.equal(initial.macros.slots[3].references, 1);
    const state = await session.setMacro(slot, events(), consent);
    assert.equal(device.writes().length, 0);
    assert.deepEqual(device.memory, memory);
    assert.deepEqual(state.macros.slots[3].events, events());
    assert.deepEqual(state.buttonActions.buttons[3].macro, {slot:4, mode:'repeat', repeat:2});
  } finally {await session.disconnect();}
});

test('Scyrox identical macro rejects external drift before any binding write', async () => {
  const device = seeded(), session = create(device);
  try {
    await session.connect(); device.scalar(169, 9);
    await assert.rejects(session.setMacro(slot, events(), consent), /changed|refresh/i);
    assert.equal(device.writes().length, 0);
    assert.deepEqual([...device.memory.slice(108, 112)], [6, 3, 2, 74]);
  } finally {await session.disconnect();}
});

test('Scyrox unchanged macro still verifies the complete target including its unused tail', async () => {
  const device = seeded(), session = create(device);
  try {
    await session.connect(); let tailReads = 0;
    device.beforeRead = request => {
      if (request[2] * 256 + request[3] === address + 380 && ++tailReads === 2) device.memory[address + 383] ^= 1;
    };
    await assert.rejects(session.setMacro(slot, events(), consent), /slot|macro|changed/i);
    assert.equal(device.writes().length, 0);
  } finally {await session.disconnect();}
});

test('Scyrox no-op captures the submitted events and keeps consent checks', async () => {
  const device = seeded(), session = create(device);
  try {
    await session.connect(); const count = device.io.length;
    await assert.rejects(session.setMacro(slot, events()), /Confirm/i);
    assert.equal(device.io.length, count);
    const values = events(), pending = session.setMacro(slot, values, consent); values[1].milliseconds = 999;
    assert.deepEqual((await pending).macros.slots[3].events, events());
    assert.equal(device.writes().length, 0);
  } finally {await session.disconnect();}
});

test('Scyrox changed macro and deletion retain the existing independent verification', async () => {
  const device = seeded(), session = create(device);
  try {
    await session.connect(); const changed = events(); changed[1].milliseconds = 11;
    const state = await session.setMacro(slot, changed, consent);
    assert.deepEqual(state.macros.slots[3].events, changed);
    assert.deepEqual([...device.memory.slice(108, 112)], [6, 3, 2, 74]);
    assert.ok(device.writes().length > 0);
    await session.deleteMacro(slot, consent);
    assert.ok(device.memory.slice(address, address + 384).every(value => value === 0));
    assert.deepEqual([...device.memory.slice(108, 112)], [0, 0, 0, 85]);
    assert.ok(device.writes().every(request => {
      const a = request[2] * 256 + request[3];
      return a === 108 || a >= address && a + request[4] <= address + 384;
    }));
  } finally {await session.disconnect();}
});
