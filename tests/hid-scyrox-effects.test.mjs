import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ScyroxEffectsDevice } from './helpers/scyrox-effects-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createScyroxSession } = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const codec = await vite.ssrLoadModule('/lib/protocols/scyrox-codec.ts');
const { canApplyHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const consent = { confirm: true };
const field = (state, id) => state.settingGroups?.find(group => group.id === id)?.fields[0];
const sessionFor = device => createScyroxSession(device, { timeoutMs: 1000, settleMs: 0 });
const address = frame => frame[2] * 256 + frame[3];
const setPair = (bytes, offset, value) => bytes.set([value, (85 - value) & 255], offset);

for (const variant of [
  { mid: 1, sensor: '3950', receiver: false },
  { mid: 5, sensor: '3955', receiver: true }
]) {
  test(`Scyrox effect records MID ${variant.mid} ${variant.receiver ? 'receiver' : 'wired'} preserve independent stored settings`, async () => {
    const device = new ScyroxEffectsDevice(variant),
      session = sessionFor(device);
    try {
      const initial = await session.connect(),
        expected = device.memory.slice();
      assert.deepEqual(field(initial, 'dpiEffectMode')?.options, [0, 1, 2]);
      assert.equal(field(initial, 'dpiEffectMode').current, 0);
      assert.equal(field(initial, 'dpiEffectBrightness').current, 5);
      assert.deepEqual(field(initial, 'dpiEffectSpeed').options, [1, 2, 3, 4, 5]);
      assert.equal(device.writes().length, 0);
      let state = await session.setSettingGroup('dpiEffectBrightness', { level: 9 }, consent);
      setPair(expected, 78, 230);
      assert.deepEqual(device.memory, expected);
      assert.equal(field(state, 'dpiEffectMode').current, 0);
      state = await session.setSettingGroup('dpiEffectSpeed', { level: 5 }, consent);
      setPair(expected, 80, 5);
      assert.deepEqual(device.memory, expected);
      state = await session.setSettingGroup('dpiEffectMode', { mode: 2 }, consent);
      setPair(expected, 76, 2);
      setPair(expected, 82, 1);
      assert.deepEqual(device.memory, expected);
      assert.equal(field(state, 'dpiEffectMode').current, 2);
      assert.deepEqual(device.writes().map(address), [78, 80, 76, 82]);
      state = await session.setSettingGroup('dpiEffectMode', { mode: 0 }, consent);
      setPair(expected, 82, 0);
      assert.deepEqual(device.memory, expected);
      assert.equal(device.memory[76], 2);
      assert.equal(field(state, 'dpiEffectMode').current, 0);
      assert.equal(state.settingsTarget, initial.settingsTarget);
      assert.equal(state.telemetry.dpiY, initial.telemetry.dpiY);
      assert.equal(state.hardwareVerified, false);
      for (let i = 0; i < device.io.length; i++)
        if (device.io[i][0] === 7) {
          assert.equal(device.io[i + 1][0], 8);
          assert.equal(address(device.io[i + 1]), address(device.io[i]));
          assert.equal(device.io[i + 1][4], 2);
        }
    } finally {
      await session.disconnect();
    }
  });
}

test('Scyrox native brightness lookup keeps all ten exact raw values', async () => {
  const codes = [16, 30, 60, 90, 128, 150, 180, 210, 230, 255];
  assert.deepEqual([...codec.SCYROX_DPI_BRIGHTNESS_CODES], codes);
  const device = new ScyroxEffectsDevice(),
    session = sessionFor(device);
  try {
    await session.connect();
    for (let level = 1; level <= 10; level++) {
      const before = device.memory.slice(),
        state = await session.setSettingGroup('dpiEffectBrightness', { level }, consent);
      setPair(before, 78, codes[level - 1]);
      assert.deepEqual(device.memory, before);
      assert.equal(field(state, 'dpiEffectBrightness').current, level);
    }
    assert.equal(device.writes().length, 10);
    assert.equal(device.memory[82], 0);
  } finally {
    await session.disconnect();
  }
});

for (const [offset, value, hidden] of [
  [76, 7, 'dpiEffectMode'],
  [82, 2, 'dpiEffectMode'],
  [78, 0, 'dpiEffectBrightness'],
  [78, 120, 'dpiEffectBrightness'],
  [78, 240, 'dpiEffectBrightness'],
  [80, 0, 'dpiEffectSpeed'],
  [80, 6, 'dpiEffectSpeed']
]) {
  test(`Scyrox unknown effect byte ${offset}=${value} stays opaque without blocking other settings`, async () => {
    const device = new ScyroxEffectsDevice();
    device.scalar(offset, value);
    const session = sessionFor(device);
    try {
      const before = device.memory.slice(),
        state = await session.connect();
      assert.equal(field(state, hidden), undefined);
      const id = hidden === 'dpiEffectBrightness' ? 'dpiEffectSpeed' : 'dpiEffectBrightness';
      const target = id === 'dpiEffectSpeed' ? 4 : 10;
      assert.ok(field(state, id));
      await session.setSettingGroup(id, { level: target }, consent);
      setPair(before, id === 'dpiEffectSpeed' ? 80 : 78, id === 'dpiEffectSpeed' ? 4 : 255);
      assert.deepEqual(device.memory, before);
    } finally {
      await session.disconnect();
    }
  });
}

for (const [offset, id] of [
  [77, 'dpiEffectMode'],
  [83, 'dpiEffectMode'],
  [79, 'dpiEffectBrightness'],
  [81, 'dpiEffectSpeed']
]) {
  test(`Scyrox broken effect checksum ${offset} removes only its dependent editor`, async () => {
    const device = new ScyroxEffectsDevice();
    device.memory[offset] ^= 1;
    const session = sessionFor(device);
    try {
      const before = device.memory.slice(),
        state = await session.connect();
      assert.equal(field(state, id), undefined);
      assert.ok(state.dpi);
      assert.ok(state.pollingRate);
      await assert.rejects(
        session.setSettingGroup(id, id === 'dpiEffectMode' ? { mode: 2 } : { level: 2 }, consent)
      );
      assert.equal(device.writes().length, 0);
      assert.deepEqual(device.memory, before);
    } finally {
      await session.disconnect();
    }
  });
}

test('Scyrox effect no-ops, captured values and stale queues preserve their exact target', async () => {
  const device = new ScyroxEffectsDevice(),
    session = sessionFor(device);
  try {
    const state = await session.connect();
    assert.equal(
      canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'dpiEffectMode', values: { mode: 2 } }),
      true
    );
    await session.setSettingGroup('dpiEffectMode', { mode: 0 }, consent);
    await session.setSettingGroup('dpiEffectBrightness', { level: 5 }, consent);
    await session.setSettingGroup('dpiEffectSpeed', { level: 3 }, consent);
    assert.equal(device.writes().length, 0);
    const values = { level: 2 };
    const first = session.setSettingGroup('dpiEffectBrightness', values, consent);
    values.level = 10;
    const second = session.setSettingGroup('dpiEffectSpeed', { level: 5 }, consent);
    const outcomes = await Promise.allSettled([first, second]);
    assert.equal(outcomes[0].status, 'fulfilled');
    assert.equal(outcomes[1].status, 'rejected');
    assert.match(outcomes[1].reason.message, /queued|Refresh/);
    assert.deepEqual(device.writes().map(address), [78]);
    assert.equal(device.memory[78], 30);
  } finally {
    await session.disconnect();
  }
});

test('Scyrox invalid effect requests reject before any I/O', async () => {
  const device = new ScyroxEffectsDevice(),
    session = sessionFor(device);
  try {
    await session.connect();
    const sent = device.io.length;
    for (const [id, values] of [
      ['dpiEffectMode', { mode: 3 }],
      ['dpiEffectMode', { mode: -1 }],
      ['dpiEffectMode', { mode: 1, enabled: 1 }],
      ['dpiEffectBrightness', { level: 0 }],
      ['dpiEffectBrightness', { level: 11 }],
      ['dpiEffectBrightness', { level: 1.5 }],
      ['dpiEffectBrightness', { level: NaN }],
      ['dpiEffectSpeed', { level: 6 }],
      ['dpiEffectSpeed', { level: '2' }],
      ['dpiEffectMode', []],
      ['dpiEffectMode', null],
      ['dpiEffectMode', Object.create({ mode: 1 })]
    ]) {
      await assert.rejects(session.setSettingGroup(id, values, consent));
    }
    await assert.rejects(session.setSettingGroup('dpiEffectMode', { mode: 1 }, {}));
    assert.equal(device.io.length, sent);
  } finally {
    await session.disconnect();
  }
});

for (const fault of ['ignore-mode', 'ignore-enable']) {
  test(`Scyrox effect transaction ${fault} never publishes success or repeats a SET`, async () => {
    const device = new ScyroxEffectsDevice(),
      session = sessionFor(device);
    try {
      await session.connect();
      let published = 0;
      session.addEventListener('statechange', () => published++);
      if (fault === 'ignore-mode') device.ignoreWrite = true;
      if (fault === 'ignore-enable')
        device.onSend = request => {
          if (request[0] === 7 && address(request) === 82) device.ignoreWrite = true;
        };
      await assert.rejects(session.setSettingGroup('dpiEffectMode', { mode: 2 }, consent));
      assert.equal(published, 0);
      assert.deepEqual(device.writes().map(address), fault === 'ignore-enable' ? [76, 82] : [76]);
      assert.equal(device.memory[82], 0);
      await assert.rejects(session.setSettingGroup('dpiEffectMode', { mode: 2 }, consent));
      assert.equal(device.writes().length, fault === 'ignore-enable' ? 2 : 1);
    } finally {
      await session.disconnect();
    }
  });
}

test('Scyrox preflight catches external effect edits and does not touch device memory', async () => {
  const device = new ScyroxEffectsDevice(),
    session = sessionFor(device);
  try {
    await session.connect();
    device.scalar(78, 255);
    const before = device.memory.slice();
    await assert.rejects(session.setSettingGroup('dpiEffectMode', { mode: 2 }, consent), /changed since/);
    assert.equal(device.writes().length, 0);
    assert.deepEqual(device.memory, before);
    await session.read();
    await session.setSettingGroup('dpiEffectMode', { mode: 1 }, consent);
    assert.deepEqual(device.writes().map(address), [82]);
  } finally {
    await session.disconnect();
  }
});

test('Scyrox effect write allowance stays confined to four checksummed scalar records', () => {
  for (const offset of [76, 78, 80, 82]) {
    const frame = codec.encodeScyroxWrite(offset, Uint8Array.of(1, 84));
    assert.deepEqual([...frame.slice(0, 7)], [7, 0, 0, offset, 2, 1, 84]);
    assert.equal(frame.reduce((sum, value) => sum + value, 8) & 255, 85);
  }
  for (const offset of [75, 77, 79, 81, 83, 84, 94])
    assert.throws(() => codec.encodeScyroxWrite(offset, Uint8Array.of(1, 84)));
  assert.throws(() => codec.encodeScyroxWrite(76, Uint8Array.of(1)));
  assert.throws(() => codec.encodeScyroxWrite(76, Uint8Array.of(1, 85)));
});
