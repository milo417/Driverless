import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ScyroxTelemetryDevice } from './helpers/scyrox-telemetry-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createScyroxSession } = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const create = d => createScyroxSession(d, { timeoutMs: 200, settleMs: 0 });
const allow = { confirm: true };

for (const variant of [
  { mid: 1, sensor: '3950', receiver: false },
  { mid: 5, sensor: '3955', receiver: true }
])
  test(`Scyrox information MID ${variant.mid} ${variant.receiver ? 'receiver' : 'wired'} preserves zero percent and firmware formatting`, async () => {
    const d = new ScyroxTelemetryDevice(variant),
      s = create(d),
      before = d.memory.slice();
    try {
      const state = await s.connect();
      assert.equal(state.telemetry.batteryPercent, 0);
      assert.equal(state.telemetry.charging, true);
      assert.equal(state.telemetry.firmware, 'v2.22');
      assert.deepEqual(d.infoQueries, [18, 4, 18]);
      assert.deepEqual(d.memory, before);
      assert.equal(d.writes().length, 0);
      assert.equal(state.hardwareVerified, false);
      d.battery = [100, 0, 0x10, 0x68];
      d.firmware = [10, 0xaf];
      const updated = await s.read();
      assert.equal(updated.telemetry.batteryPercent, 100);
      assert.equal(updated.telemetry.charging, false);
      assert.equal(updated.telemetry.firmware, 'v10.af');
      assert.equal(updated.settingsTarget, state.settingsTarget);
      assert.deepEqual(d.memory, before);
      const infoCount = d.infoQueries.length;
      await s.setDpi(1200, allow);
      assert.equal(d.infoQueries.length, infoCount, 'writes must not poll optional information');
    } finally {
      await s.disconnect();
    }
  });

for (const command of [4, 18])
  test(`Scyrox rejected optional information ${command} does not suppress other information or settings`, async () => {
    const d = new ScyroxTelemetryDevice(),
      s = create(d);
    d.infoStatus.set(command, 1);
    try {
      const state = await s.connect();
      assert.ok(state.dpi);
      assert.ok(state.featureIssues?.length);
      if (command === 4) {
        assert.equal(state.telemetry.batteryPercent, undefined);
        assert.equal(state.telemetry.charging, undefined);
        assert.equal(state.telemetry.firmware, 'v2.22');
      } else {
        assert.equal(state.telemetry.firmware, undefined);
        assert.equal(state.telemetry.batteryPercent, 0);
        assert.deepEqual(d.infoQueries, [18, 4]);
      }
      await s.setDpi(1200, allow);
      d.infoStatus.clear();
      const recovered = await s.read();
      assert.equal(recovered.telemetry.firmware, 'v2.22');
      assert.equal(recovered.telemetry.batteryPercent, 0);
      assert.equal(recovered.featureIssues, undefined);
    } finally {
      await s.disconnect();
    }
  });

test('Scyrox invalid percentage and unknown charging are independently omitted without guessed values', async () => {
  for (const [body, percent, charging] of [
    [[101, 1, 0, 0], undefined, true],
    [[50, 9, 0, 0], 50, undefined],
    [[255, 255, 0, 0], undefined, undefined],
    [[99, 0], undefined, undefined]
  ]) {
    const d = new ScyroxTelemetryDevice(),
      s = create(d);
    d.battery = body;
    try {
      const state = await s.connect();
      assert.equal(state.telemetry.batteryPercent, percent);
      assert.equal(state.telemetry.charging, charging);
      assert.ok(state.featureIssues?.length);
      assert.equal(state.telemetry.firmware, 'v2.22');
      await s.setDpi(1600, allow);
    } finally {
      await s.disconnect();
    }
  }
});

test('Scyrox missing information drops old values and never retries the optional request automatically', async () => {
  const d = new ScyroxTelemetryDevice(),
    s = create(d);
  try {
    await s.connect();
    d.infoQueries = [];
    d.onInfo = () => false;
    const state = await s.read();
    assert.equal(state.telemetry.batteryPercent, undefined);
    assert.equal(state.telemetry.firmware, undefined);
    assert.deepEqual(d.infoQueries, [18, 4]);
    assert.ok(state.featureIssues?.length);
    await s.setDpi(1600, allow);
    assert.deepEqual(d.infoQueries, [18, 4]);
  } finally {
    await s.disconnect();
  }
});

test('Scyrox firmware instability is reported as unavailable information, never as a new hardware identity', async () => {
  const d = new ScyroxTelemetryDevice(),
    s = create(d);
  let versions = 0;
  d.onInfo = q => {
    if (q[0] === 18 && ++versions === 2) d.firmware = [2, 0x23];
  };
  try {
    const state = await s.connect();
    assert.equal(state.telemetry.firmware, undefined);
    assert.ok(state.featureIssues?.length);
    assert.equal(state.telemetry.batteryPercent, 0);
    assert.ok(state.dpi);
    assert.equal(state.hardwareVerified, false);
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['pairing', 'model', 'bad-checksum'])
  test(`Scyrox information ${fault} cannot publish stale settings or enable writes`, async () => {
    const d = new ScyroxTelemetryDevice(),
      s = create(d);
    let published = 0;
    s.addEventListener('statechange', () => published++);
    d.onInfo = q => {
      if (q[0] !== 4) return;
      if (fault === 'pairing') d.rfid[0]++;
      if (fault === 'model') d.mid = 2;
    };
    if (fault === 'bad-checksum')
      d.infoTransform = frame => {
        frame[15] ^= 1;
        return frame;
      };
    try {
      await assert.rejects(s.connect());
      assert.equal(published, 0);
      assert.equal(d.writes().length, 0);
      await assert.rejects(s.setDpi(1600, allow));
      assert.equal(d.writes().length, 0);
    } finally {
      await s.disconnect();
    }
  });
