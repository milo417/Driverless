import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AulaMemoryDevice } from './helpers/aula-memory-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/aula-codec.ts'),
  { createAulaSession } = await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const fixture = JSON.parse(
  await readFile(new URL('./fixtures/aula-native-polling.json', import.meta.url), 'utf8')
);
const yes = { confirm: true },
  hex = b => Buffer.from(b).toString('hex');
const open = async d => {
  const s = createAulaSession(d, { timeoutMs: 1000 });
  await s.connect();
  d.sends = [];
  return s;
};
for (const vector of fixture.vectors)
  test(`AULA actual UI two-command oracle ${vector.rate} Hz`, () => {
    assert.equal(
      hex(codec.encodeAulaSetting('sensor-mode', vector.rate >= 1000 ? 1 : 0)),
      vector.frames[0].hex
    );
    assert.equal(hex(codec.encodeAulaSetting('polling-rate', vector.rate)), vector.frames[1].hex);
    if (vector.rate > 1000) assert.notEqual(vector.genericConversion, vector.actualRaw);
  });
for (const pid of [64310, 64309])
  test(`AULA ${pid} high-rate write confirms sensor mode before rate`, async () => {
    const d = new AulaMemoryDevice();
    d.productId = pid;
    d.mid = 4;
    d.type = pid === 64309 ? 5 : 3;
    const s = await open(d),
      old = d.flash.slice();
    try {
      const state = await s.setPollingRate(8000, yes);
      assert.equal(state.pollingRate.current, 8000);
      assert.deepEqual(state.pollingRate.options, [125, 250, 500, 1000, 2000, 4000, 8000]);
      const writes = d.writes(),
        expected = fixture.vectors.find(v => v.rate === 8000);
      assert.deepEqual(
        writes.map(hex),
        expected.frames.map(f => f.hex)
      );
      const first = d.sends.indexOf(writes[0]),
        second = d.sends.indexOf(writes[1]);
      assert.equal(d.sends.slice(first + 1, second).filter(f => f[0] === 8).length, 52);
      old[185] = 1;
      old[186] = 84;
      old[0] = 64;
      old[1] = 21;
      assert.deepEqual(d.flash, old);
      d.sends = [];
      assert.equal((await s.setPollingRate(8000, yes)).pollingRate.current, 8000);
      assert.equal(d.writes().length, 0);
      assert.equal((await s.setPollingRate(500, yes)).pollingRate.current, 500);
      assert.deepEqual(
        d.writes().map(hex),
        fixture.vectors.find(v => v.rate === 500).frames.map(f => f.hex)
      );
    } finally {
      await s.disconnect();
    }
  });
test('AULA polling bounds follow both native PID options and responding type', async () => {
  for (const [pid, type] of [
    [62737, 2],
    [62933, 0],
    [64310, 2],
    [64309, 0]
  ]) {
    const d = new AulaMemoryDevice();
    d.productId = pid;
    d.type = type;
    const s = await open(d);
    try {
      await assert.rejects(s.setPollingRate(8000, yes), /Unsupported/);
      assert.equal(d.sends.length, 0);
      assert.equal((await s.setPollingRate(1000, yes)).pollingRate.current, 1000);
    } finally {
      await s.disconnect();
    }
  }
});
for (const fault of ['ignored-mode', 'neighbor', 'profile', 'lost-rate'])
  test(`AULA partial rate edit ${fault} prevents the second SET`, async () => {
    const d = new AulaMemoryDevice();
    d.productId = 64310;
    d.mid = 4;
    d.type = 3;
    const s = await open(d);
    try {
      if (fault === 'ignored-mode') d.ignoreWrite = true;
      if (fault === 'neighbor') d.afterWrite = () => (d.flash[96] ^= 1);
      if (fault === 'profile') d.afterWrite = () => (d.profile = 2);
      if (fault === 'lost-rate') d.afterWrite = () => d.failedPages.add(0);
      await assert.rejects(s.setPollingRate(8000, yes), /readback|configuration|profile/);
      assert.equal(d.writes().length, 1);
      assert.equal(d.writes()[0][3], 185);
      assert.equal(d.flash[0], 8);
      assert.equal(d.opened, true);
    } finally {
      await s.disconnect();
    }
  });
test('AULA failed rate or sensor-mode GET leaves independent settings writable', async () => {
  for (const address of [0, 180]) {
    const d = new AulaMemoryDevice();
    d.failedPages.add(address);
    const s = await open(d);
    try {
      const state = await s.read();
      assert.equal(state.pollingRate, undefined);
      assert.equal(state.motionSync.current, true);
      await s.setMotionSync(false, yes);
      assert.equal(d.writes().length, 1);
      await assert.rejects(s.setPollingRate(1000, yes), { code: 'unavailable' });
      d.failedPages.clear();
      assert.ok((await s.read()).pollingRate);
    } finally {
      await s.disconnect();
    }
  }
});
test('AULA second SET readback failure retains the applied first change without retries', async () => {
  const d = new AulaMemoryDevice();
  d.productId = 64310;
  d.mid = 4;
  d.type = 3;
  const s = await open(d);
  d.onSend = q => {
    if (q[0] === 7 && q[3] === 0) d.ignoreWrite = true;
  };
  try {
    await assert.rejects(s.setPollingRate(8000, yes), /readback/);
    assert.equal(d.writes().length, 2);
    assert.equal(d.flash[185], 1);
    assert.equal(d.flash[0], 8);
    d.onSend = undefined;
    d.ignoreWrite = false;
    const state = await s.read();
    assert.equal(state.pollingRate.current, 125);
    await s.setPollingRate(1000, yes);
    assert.equal(d.writes().length, 3);
  } finally {
    await s.disconnect();
  }
});
