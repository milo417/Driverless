import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { FinalmouseIndicatorDevice } from './helpers/finalmouse-indicator-device.mjs';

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
const create = device => createFinalmouseSession(device, { timeoutMs: 200 });

for (const pid of [0x0100, 0x0300]) {
  for (const condition of ['missing', 'malformed', 'unknown'])
    test(`Finalmouse ${pid.toString(16)} hidden indicator ${condition} rejects direct writes before I/O`, async () => {
      const device = new FinalmouseIndicatorDevice(pid),
        session = create(device);
      if (condition === 'unknown') device.led = 99;
      else device.indicatorReply = condition;
      try {
        const state = await session.connect();
        assert.equal(
          state.settingGroups?.some(group => group.id === 'receiverLedMode'),
          false
        );
        const count = device.io.length;
        await assert.rejects(session.setSettingGroup('receiverLedMode', { mode: 0 }, consent), {
          code: 'unavailable'
        });
        assert.equal(device.io.length, count);
        assert.equal(device.writes().length, 0);
        const next = await session.setDpi(1200, consent);
        assert.equal(next.dpi.current, 1200);
        assert.equal(device.writes().length, 1);
        assert.equal(device.led, condition === 'unknown' ? 99 : 1);
      } finally {
        await session.disconnect();
      }
    });

  test(`Finalmouse ${pid.toString(16)} admitted indicator modes retain independent readback and one SET`, async () => {
    const device = new FinalmouseIndicatorDevice(pid),
      session = create(device);
    try {
      const initial = await session.connect(),
        group = initial.settingGroups.find(row => row.id === 'receiverLedMode');
      assert.deepEqual(group.fields[0].options, pid === 0x0100 ? [0, 1, 2] : [0, 1, 2, 4]);
      for (const value of group.fields[0].options) {
        const writes = device.writes().length,
          previous = device.led;
        const state = await session.setSettingGroup('receiverLedMode', { mode: value }, consent);
        assert.equal(state.settingGroups.find(row => row.id === 'receiverLedMode').fields[0].current, value);
        assert.equal(device.writes().length, writes + Number(previous !== value));
        assert.equal(state.dpi.current, 1600);
        assert.equal(state.pollingRate.current, 4000);
        assert.deepEqual(device.color, [12, 34, 56]);
      }
    } finally {
      await session.disconnect();
    }
  });

  test(`Finalmouse ${pid.toString(16)} changed indicator state rejects the stale edit without SET`, async () => {
    const device = new FinalmouseIndicatorDevice(pid),
      session = create(device);
    try {
      await session.connect();
      device.led = 99;
      await assert.rejects(session.setSettingGroup('receiverLedMode', { mode: 0 }, consent), /changed/i);
      assert.equal(device.writes().length, 0);
    } finally {
      await session.disconnect();
    }
  });
}

test('Finalmouse wired 310 cannot acquire receiver LED permission', async () => {
  const device = new FinalmouseIndicatorDevice(0x0310),
    session = create(device);
  try {
    await session.connect();
    const count = device.io.length;
    await assert.rejects(session.setSettingGroup('receiverLedMode', { mode: 0 }, consent), /unavailable/i);
    assert.equal(device.io.length, count);
    assert.equal(device.writes().length, 0);
  } finally {
    await session.disconnect();
  }
});

test('Finalmouse ignored indicator write never publishes success or retries SET', async () => {
  const device = new FinalmouseIndicatorDevice(),
    session = create(device);
  try {
    await session.connect();
    device.ignoreIndicatorWrite = true;
    let published = 0;
    session.addEventListener('statechange', () => published++);
    await assert.rejects(session.setSettingGroup('receiverLedMode', { mode: 0 }, consent), /readback/i);
    assert.equal(device.writes().length, 1);
    assert.equal(published, 0);
  } finally {
    await session.disconnect();
  }
});

test('Finalmouse receiver mode needs consent and preserves the ULX enum boundary', async () => {
  const device = new FinalmouseIndicatorDevice(0x0100),
    session = create(device);
  try {
    await session.connect();
    const count = device.io.length;
    await assert.rejects(session.setSettingGroup('receiverLedMode', { mode: 0 }), /confirmation/i);
    for (const mode of [-1, 3, 4, 255, 1.5, NaN])
      await assert.rejects(session.setSettingGroup('receiverLedMode', { mode }, consent));
    assert.equal(device.io.length, count);
    assert.equal(device.writes().length, 0);
  } finally {
    await session.disconnect();
  }
});
