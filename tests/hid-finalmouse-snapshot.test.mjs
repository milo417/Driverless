import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { FinalmouseSnapshotDevice } from './helpers/finalmouse-snapshot-device.mjs';
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createFinalmouseSession } = await vite.ssrLoadModule('/lib/protocols/finalmouse-session.ts');
const consent = { confirm: true };
const create = d => createFinalmouseSession(d, { timeoutMs: 200 });

for (const pid of [0x0100, 0x0300, 0x0310])
  for (const phase of ['connect', 'refresh', 'preflight', 'postwrite'])
    test(`XPanel ${pid.toString(16)} detects late configuration drift during ${phase}`, async () => {
      const d = new FinalmouseSnapshotDevice(pid),
        s = create(d);
      if (phase !== 'connect') await s.connect();
      let changed = false,
        published = 0;
      s.addEventListener('statechange', () => published++);
      d.onSend = q => {
        if (
          !changed &&
          q[2] === 0 &&
          (q[1] & 127) === d.lastRead() &&
          (phase !== 'postwrite' || d.writes().length > 0)
        ) {
          changed = true;
          d.dpi = 3200;
        }
      };
      try {
        const work =
          phase === 'connect' ? s.connect() : phase === 'refresh' ? s.read() : s.setDpi(1200, consent);
        await assert.rejects(work, /changed|snapshot|readback/i);
        assert.equal(changed, true);
        assert.equal(published, 0);
        assert.equal(d.writes().length, phase === 'postwrite' ? 1 : 0);
        const writes = d.writes().length;
        await assert.rejects(s.read());
        assert.equal(d.writes().length, writes);
      } finally {
        await s.disconnect();
      }
    });

for (const pid of [0x0100, 0x0300, 0x0310])
  test(`XPanel ${pid.toString(16)} stable settings preserve exact one-SET semantics and all established fields`, async () => {
    const d = new FinalmouseSnapshotDevice(pid),
      s = create(d);
    try {
      const initial = await s.connect();
      assert.equal(initial.dpi.current, 1600);
      assert.equal(d.writes().length, 0);
      let state = await s.setDpi(1200, consent);
      assert.equal(state.dpi.current, 1200);
      assert.equal(state.pollingRate.current, 4000);
      assert.equal(d.writes().length, 1);
      state = await s.setPollingRate(1000, consent);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(state.dpi.current, 1200);
      assert.equal(d.writes().length, 2);
      assert.equal(state.liftOffDistance.current, 1);
      assert.equal(state.hardwareVerified, false);
      assert.equal(d.lod, 1);
      assert.deepEqual(d.actuation, [630, 630, 15, 15]);
      await s.setDpi(1200, consent);
      assert.equal(d.writes().length, 2);
    } finally {
      await s.disconnect();
    }
  });

test('XPanel optional absence stays local and does not manufacture unsupported controls on the second pass', async () => {
  const d = new FinalmouseSnapshotDevice(),
    s = create(d);
  let lodQueries = 0;
  d.onSend = q => {
    if ((q[1] & 127) === 21) {
      lodQueries++;
      return false;
    }
  };
  try {
    const state = await s.connect();
    assert.equal(state.liftOffDistance, undefined);
    assert.ok(state.motionSync);
    assert.equal(lodQueries, 1);
    await s.setDpi(1200, consent);
    assert.equal(lodQueries, 1);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});

test('XPanel complete-pass comparison includes opaque established enums and inactive receiver colors', async () => {
  for (const field of ['led', 'color']) {
    const d = new FinalmouseSnapshotDevice(),
      s = create(d);
    d.led = 99;
    let changed = false;
    d.onSend = q => {
      if (!changed && (q[1] & 127) === 54) {
        changed = true;
        if (field === 'led') d.led = 98;
        else d.dpi = 3200;
      }
    };
    try {
      await assert.rejects(s.connect(), /changed|snapshot/i);
      assert.equal(d.writes().length, 0);
    } finally {
      await s.disconnect();
    }
  }
});
