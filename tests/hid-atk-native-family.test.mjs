import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AtkNativeMemoryDevice } from './helpers/atk-native-memory-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/eeprom16-codec.ts');
const native = await vite.ssrLoadModule('/lib/protocols/atk-native-eeprom-data.ts');
const { createMouseSession, matchRuntimeAdapter } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/atk-native-eeprom.json', import.meta.url), 'utf8')
);
const yes = { confirm: true };
class Device extends AtkNativeMemoryDevice {
  constructor(row) {
    super(row, oracle.vectors);
  }
}
for (const sensor of Object.keys(oracle.ranges))
  test(`native ${sensor} complete supported domain agrees with original packer`, () => {
    const rows = oracle.vectors.filter(v => v.sensor === sensor);
    assert.deepEqual(
      codec.eepromDpiValues(sensor),
      rows.map(v => v.x)
    );
    for (const row of rows) {
      const encoded = codec.encodeEepromDpi(row.x, row.y, sensor);
      assert.deepEqual([...encoded], row.frame.slice(5, 9));
      assert.deepEqual(codec.readEepromDpi(encoded, sensor), { x: row.x, y: row.y, issues: [] });
      const bytes = Uint8Array.from(row.frame.slice(5, 13));
      assert.deepEqual([...codec.encodeEepromConfigWrite(12, bytes)], row.frame);
    }
    for (const invalid of [0, 199, oracle.ranges[sensor].max + 100, 200.5])
      assert.throws(() => codec.encodeEepromDpi(invalid, 200, sensor));
  });
test('nonlinear layouts and doubled flags are distinct from classic 3395', () => {
  const se = codec.encodeEepromDpi(800, 18000, 'PAW3395SE'),
    s15 = codec.encodeEepromDpi(800, 16000, 'PAW3315');
  assert.equal(se[0], 18);
  assert.equal(s15[0], 19);
  assert.equal(se[2], 0x20);
  assert.equal(s15[2], 0x20);
  assert.throws(() => codec.encodeEepromDpi(11550, 200, 'PAW3395SE'));
  for (const sensor of ['PAW3395SE', 'PAW3311', 'PAW3315']) {
    const reading = codec.readEepromDpi(Uint8Array.of(0, 0, 0, 85), sensor);
    assert.deepEqual([reading.x, reading.y], [null, null]);
  }
});
for (const row of oracle.identities)
  test(`${row.model} exact native identity reuses EEPROM DPI, stage and rate`, async () => {
    const d = new Device(row),
      s = createMouseSession(d, { timeoutMs: 1000 });
    try {
      assert.equal(matchRuntimeAdapter(d).adapterId, 'atk-eeprom-config');
      const state = await s.connect();
      assert.equal(state.model, row.model);
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.dpi.max, oracle.ranges[row.sensor].max);
      for (const field of ['macros', 'buttonActions', 'motionSync', 'sleepTimeout'])
        assert.equal(state[field], undefined);
      const before = d.memory.slice();
      const changed = await s.setDpiStage(1, 800, yes);
      assert.equal(changed.telemetry.dpiStages[0].x, 800);
      assert.equal(changed.telemetry.dpiStages[0].y, 800);
      assert.equal(d.writes().length, 1);
      assert.deepEqual([...d.memory.slice(16)], [...before.slice(16)]);
      assert.deepEqual([...d.memory.slice(0, 12)], [...before.slice(0, 12)]);
      assert.equal((await s.setActiveDpiStage(1, yes)).activeDpiStage.current, 1);
      assert.equal((await s.setPollingRate(1000, yes)).pollingRate.current, 1000);
      assert.equal(d.writes().length, 3);
      assert.ok(d.sends.filter(q => q[0] === 8).every(q => ((q[2] << 8) | q[3]) <= 36));
      assert.deepEqual([...d.memory.slice(44)], [...before.slice(44)]);
    } finally {
      await s.disconnect();
    }
  });
test('new native entries retain exact endpoint and CID/MID boundaries', async () => {
  const row = oracle.identities[0],
    d = new Device(row);
  d.mid = 250;
  const s = createMouseSession(d, { timeoutMs: 1000 });
  await assert.rejects(s.connect(), /internal model/);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
  const other = new Device(row);
  other.collections[0].usagePage = 0xff05;
  assert.equal(matchRuntimeAdapter(other), null);
  assert.equal(
    native.ATK_NATIVE_IDENTITIES.some(x => /^VXE R1/i.test(x.model)),
    false
  );
});
