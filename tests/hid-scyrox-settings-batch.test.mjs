import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ScyroxSettingsDevice } from './helpers/scyrox-settings-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { createScyroxSession } = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const codec = await vite.ssrLoadModule('/lib/protocols/scyrox-codec.ts');
const { canApplyHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const consent = { confirm: true };
const client = device => createScyroxSession(device, { timeoutMs: 1000, settleMs: 0 });
const group = (state, id) => state.settingGroups?.find(value => value.id === id);
const address = frame => frame[2] * 256 + frame[3];

for (const variant of [
  { mid: 1, sensor: '3950', receiver: false },
  { mid: 5, sensor: '3955', receiver: true }
])
  test(`Scyrox MID ${variant.mid} ${variant.receiver ? 'receiver' : 'wired'} applies angle and stage-count changes`, async () => {
    const device = new ScyroxSettingsDevice(variant),
      session = client(device);
    try {
      let state = await session.connect();
      const original = device.memory.slice();
      assert.equal(group(state, 'angleTune').fields[0].current, 0);
      assert.deepEqual(group(state, 'stageCount').fields[0].options, [2, 3, 4, 5]);
      state = await session.setSettingGroup('angleTune', { degrees: -30 }, consent);
      assert.equal(group(state, 'angleTune').fields[0].current, -30);
      assert.deepEqual(device.writes().map(address), [191, 189]);
      assert.deepEqual([...device.writes()[0].slice(0, 8)], [7, 0, 0, 191, 2, 1, 84, 0]);
      assert.deepEqual([...device.writes()[1].slice(0, 8)], [7, 0, 0, 189, 2, 226, 115, 0]);
      const expected = original.slice();
      expected.set([1, 84], 191);
      expected.set([226, 115], 189);
      assert.deepEqual(device.memory, expected);
      state = await session.setSettingGroup('angleTune', { degrees: 30 }, consent);
      assert.equal(group(state, 'angleTune').fields[0].current, 30);
      assert.equal(device.writes().length, 3);
      state = await session.setSettingGroup('stageCount', { count: 5 }, consent);
      assert.equal(state.telemetry.dpiStages.length, 5);
      assert.equal(state.activeDpiStage.current, 2);
      assert.deepEqual([...device.writes().at(-1).slice(0, 8)], [7, 0, 0, 2, 2, 5, 80, 0]);
      assert.deepEqual(state.telemetry.dpiStages[4], { x: 2000, y: 2250 });
      state = await session.setSettingGroup('stageCount', { count: 2 }, consent);
      assert.equal(state.telemetry.dpiStages.length, 2);
      assert.equal(device.memory[4], 1);
      expected.set([30, 55], 189);
      expected.set([2, 83], 2);
      assert.deepEqual(device.memory, expected);
      const writes = device.writes().length;
      await session.setSettingGroup('angleTune', { degrees: 30 }, consent);
      await session.setSettingGroup('stageCount', { count: 2 }, consent);
      assert.equal(device.writes().length, writes);
    } finally {
      await session.disconnect();
    }
  });

test('Scyrox exact scalar addresses do not broaden arbitrary EEPROM writes', () => {
  for (const [position, values] of [
    [2, [5, 80]],
    [189, [226, 115]],
    [191, [1, 84]]
  ])
    assert.equal(codec.encodeScyroxWrite(position, Uint8Array.from(values))[0], 7);
  for (const position of [3, 188, 190, 192, 225, 227, 229])
    assert.throws(() => codec.encodeScyroxWrite(position, Uint8Array.of(1, 84)));
});

for (const fault of ['angle-checksum', 'enable-checksum', 'unknown-enable', 'unknown-angle'])
  test(`Scyrox ${fault} suppresses only angle adjustment`, async () => {
    const device = new ScyroxSettingsDevice();
    if (fault === 'angle-checksum') device.memory[190] ^= 1;
    if (fault === 'enable-checksum') device.memory[192] ^= 1;
    if (fault === 'unknown-enable') device.scalar(191, 2);
    if (fault === 'unknown-angle') device.scalar(189, 100);
    const session = client(device);
    try {
      const state = await session.connect();
      assert.equal(group(state, 'angleTune'), undefined);
      const io = device.io.length;
      await assert.rejects(session.setSettingGroup('angleTune', { degrees: 10 }, consent));
      assert.equal(device.io.length, io);
      assert.equal((await session.setPollingRate(500, consent)).pollingRate.current, 500);
    } finally {
      await session.disconnect();
    }
  });

for (const sensor of ['3950', '3955'])
  test(`Scyrox ${sensor} preserves invalid inactive records and the active stage`, async () => {
    const device = new ScyroxSettingsDevice({ sensor, mid: sensor === '3955' ? 5 : 1 });
    device.memory[(sensor === '3955' ? 0x1b00 : 12) + 3 * (sensor === '3955' ? 6 : 4)] ^= 1;
    const session = client(device);
    try {
      let state = await session.connect();
      assert.deepEqual(group(state, 'stageCount').fields[0].options, [2, 3]);
      const before = device.memory.slice(),
        io = device.io.length;
      for (const count of [0, 1, 4, 5, 6, 8, 1.5, NaN])
        await assert.rejects(session.setSettingGroup('stageCount', { count }, consent));
      assert.equal(device.io.length, io);
      assert.deepEqual(device.memory, before);
      await session.setActiveDpiStage(1, consent);
      state = await session.setSettingGroup('stageCount', { count: 1 }, consent);
      assert.equal(state.telemetry.dpiStages.length, 1);
      assert.equal(state.activeDpiStage.current, 1);
      assert.deepEqual(device.memory.slice(12, 44), before.slice(12, 44));
      assert.deepEqual(device.memory.slice(0x1b00), before.slice(0x1b00));
    } finally {
      await session.disconnect();
    }
  });

test('Scyrox live six-stage data is preserved without pretending the five-slot UI covers it', async () => {
  const device = new ScyroxSettingsDevice();
  device.scalar(2, 6);
  const session = client(device);
  try {
    const state = await session.connect();
    assert.equal(group(state, 'stageCount'), undefined);
    assert.equal(state.telemetry.dpiStages.length, 6);
    await assert.rejects(session.setSettingGroup('stageCount', { count: 5 }, consent));
    assert.equal(device.writes().length, 0);
  } finally {
    await session.disconnect();
  }
});

test('Scyrox group validation rejects malformed payloads and missing consent before I/O', async () => {
  const device = new ScyroxSettingsDevice(),
    session = client(device);
  try {
    const state = await session.connect(),
      io = device.io.length;
    for (const values of [
      { degrees: -31 },
      { degrees: 31 },
      { degrees: 1.5 },
      { degrees: NaN },
      { degrees: '10' },
      { degrees: 10, enabled: 1 },
      {},
      [],
      Object.create({ degrees: 10 })
    ])
      await assert.rejects(session.setSettingGroup('angleTune', values, consent));
    await assert.rejects(session.setSettingGroup('angleTune', { degrees: 10 }));
    await assert.rejects(session.setSettingGroup('stageCount', { count: 4, extra: 0 }, consent));
    assert.equal(device.io.length, io);
    assert.equal(
      canApplyHardwareCommand(state, {
        kind: 'settingGroup',
        groupId: 'angleTune',
        values: { degrees: -30 }
      }),
      true
    );
    assert.equal(
      canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'stageCount', values: { count: 1 } }),
      false
    );
  } finally {
    await session.disconnect();
  }
});

for (const fault of ['ignored', 'neighbor', 'profile', 'pairing', 'second-write'])
  test(`Scyrox angle ${fault} stops without false publication or repeated writes`, async () => {
    const device = new ScyroxSettingsDevice(),
      session = client(device);
    try {
      await session.connect();
      let publications = 0;
      session.addEventListener('statechange', () => publications++);
      if (fault === 'ignored') device.ignoreWrite = true;
      device.afterWrite = () => {
        if (fault === 'neighbor') device.memory[200] ^= 1;
        if (fault === 'profile') device.profile++;
        if (fault === 'pairing') device.rfid[0]++;
        if (fault === 'second-write') device.ignoreWrite = true;
      };
      await assert.rejects(session.setSettingGroup('angleTune', { degrees: -20 }, consent));
      assert.equal(device.writes().length, fault === 'second-write' ? 2 : 1);
      assert.equal(publications, 0);
      assert.equal(device.memory[189], 0);
    } finally {
      await session.disconnect();
    }
  });

for (const kind of ['angleTune', 'stageCount'])
  test(`Scyrox ${kind} rejects stale and already queued edits`, async () => {
    const device = new ScyroxSettingsDevice(),
      session = client(device),
      values = kind === 'angleTune' ? { degrees: 10 } : { count: 4 };
    try {
      await session.connect();
      device.memory[200] ^= 1;
      await assert.rejects(session.setSettingGroup(kind, values, consent), /changed|Refresh/);
      assert.equal(device.writes().length, 0);
      await session.read();
      const request = { ...values },
        a = session.setSettingGroup(kind, request, consent),
        b = session.setPollingRate(500, consent);
      if (kind === 'angleTune') request.degrees = 20;
      else request.count = 5;
      const results = await Promise.allSettled([a, b]);
      assert.equal(results[0].status, 'fulfilled');
      assert.equal(results[1].status, 'rejected');
      if (kind === 'angleTune') assert.equal(device.memory[189], 10);
      else assert.equal(device.memory[2], 4);
    } finally {
      await session.disconnect();
    }
  });
