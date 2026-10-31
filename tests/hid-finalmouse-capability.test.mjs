import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {FinalmouseIndicatorDevice} from './helpers/finalmouse-indicator-device.mjs';

const vite = await createServer({root:fileURLToPath(new URL('..', import.meta.url)), configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false, ws:false}});
after(() => vite.close());
const {createFinalmouseSession} = await vite.ssrLoadModule('/lib/protocols/finalmouse-session.ts');
const {canApplyHardwareValue} = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const consent = {confirm:true};
const create = device => createFinalmouseSession(device, {confirmRead:true, timeoutMs:80});

for (const pid of [0x0100, 0x0300, 0x0301]) {
  for (const condition of ['missing', 'malformed', 'unknown']) test(`Finalmouse ${pid.toString(16)} hidden indicator ${condition} rejects direct writes before I/O`, async () => {
    const device = new FinalmouseIndicatorDevice(pid), session = create(device);
    if (condition === 'unknown') device.led = 99; else device.indicatorReply = condition;
    try {
      const state = await session.connect();
      assert.equal(state.settingGroups?.some(group => group.id === 'receiverLedMode'), false);
      const count = device.io.length;
      await assert.rejects(session.setSettingGroup('receiverLedMode', {mode:0}, consent), /unavailable/i);
      assert.equal(device.io.length, count);
      assert.equal(device.writes().length, 0);
      const next = await session.setDpi(1200, consent);
      assert.equal(next.dpi.current, 1200);
      assert.equal(device.writes().length, 1);
      assert.equal(device.led, condition === 'unknown' ? 99 : 1);
    } finally {await session.disconnect();}
  });

  test(`Finalmouse ${pid.toString(16)} admitted indicator modes retain independent readback and one SET`, async () => {
    const device = new FinalmouseIndicatorDevice(pid), session = create(device);
    try {
      const initial = await session.connect(), group = initial.settingGroups.find(row => row.id === 'receiverLedMode');
      assert.deepEqual(group.fields[0].options, pid === 0x0100 ? [0, 1, 2] : [0, 1, 2, 4]);
      for (const value of group.fields[0].options) {
        const writes = device.writes().length, previous = device.led;
        const state = await session.setSettingGroup('receiverLedMode', {mode:value}, consent);
        assert.equal(state.settingGroups.find(row => row.id === 'receiverLedMode').fields[0].current, value);
        assert.equal(device.writes().length, writes + Number(previous !== value));
        assert.equal(state.dpi.current, 1600);
        assert.equal(state.telemetry.pollingRateHz, 4000);
        assert.deepEqual(device.color, [12, 34, 56]);
      }
    } finally {await session.disconnect();}
  });

  test(`Finalmouse ${pid.toString(16)} changed indicator state rejects the stale edit without SET`, async () => {
    const device = new FinalmouseIndicatorDevice(pid), session = create(device);
    try {
      await session.connect(); device.led = 99;
      await assert.rejects(session.setSettingGroup('receiverLedMode', {mode:0}, consent), /changed/i);
      assert.equal(device.writes().length, 0);
    } finally {await session.disconnect();}
  });
}

for (const pid of [0x0310, 0x0311]) test(`Finalmouse wired ${pid.toString(16)} cannot acquire receiver LED permission`, async () => {
  const device = new FinalmouseIndicatorDevice(pid), session = create(device);
  try {
    await session.connect(); const count = device.io.length;
    await assert.rejects(session.setSettingGroup('receiverLedMode', {mode:0}, consent), /unavailable/i);
    assert.equal(device.io.length, count); assert.equal(device.writes().length, 0);
  } finally {await session.disconnect();}
});

test('Finalmouse ignored indicator write never publishes success or retries SET', async () => {
  const device = new FinalmouseIndicatorDevice(), session = create(device);
  try {
    await session.connect(); device.ignoreIndicatorWrite = true; let published = 0;
    session.addEventListener('statechange', () => published++);
    await assert.rejects(session.setSettingGroup('receiverLedMode', {mode:0}, consent), /readback/i);
    assert.equal(device.writes().length, 1); assert.equal(published, 0);
  } finally {await session.disconnect();}
});

test('Finalmouse receiver mode needs consent and preserves the ULX enum boundary', async () => {
  const device = new FinalmouseIndicatorDevice(0x0100), session = create(device);
  try {
    await session.connect(); const count = device.io.length;
    await assert.rejects(session.setSettingGroup('receiverLedMode', {mode:0}), /confirmation/i);
    for (const mode of [-1, 3, 4, 255, 1.5, NaN]) await assert.rejects(session.setSettingGroup('receiverLedMode', {mode}, consent));
    assert.equal(device.io.length, count); assert.equal(device.writes().length, 0);
  } finally {await session.disconnect();}
});

for (const pid of [0x0300, 0x0301, 0x0310, 0x0311]) test(`Finalmouse SLX ${pid.toString(16)} keeps polling telemetry without granting polling or MotionSync writes`, async () => {
  for (const rate of [1000, 4000, 8000]) for (const motion of [0, 1]) {
    const device = new FinalmouseIndicatorDevice(pid), session = create(device);
    device.rate = rate; device.motion = motion;
    try {
      const state = await session.connect();
      assert.equal(state.pollingRate, undefined);
      assert.equal(state.motionSync, undefined);
      assert.equal(state.telemetry.pollingRateHz, rate);
      assert.equal(canApplyHardwareValue(state, 'pollingRate', 1000), false);
      assert.equal(canApplyHardwareValue(state, 'motionSync', 1), false);
      // A caller mutating its returned copy cannot acquire a session capability.
      state.pollingRate = {current:rate, options:[500, 1000, 2000, 4000, 8000]};
      state.motionSync = {current:motion === 1};
      const count = device.io.length; let published = 0;
      session.addEventListener('statechange', () => published++);
      for (const value of [500, 1000, 2000, 4000, 8000]) await assert.rejects(session.setPollingRate(value, consent), /PerfectPolling|unavailable/i);
      for (const value of [false, true]) await assert.rejects(session.setMotionSync(value, consent), /PerfectPolling|unavailable/i);
      assert.equal(device.io.length, count);
      assert.equal(device.writes().length, 0);
      assert.equal(published, 0);
      const next = await session.setDpi(1200, consent);
      assert.equal(next.dpi.current, 1200);
      assert.equal(next.telemetry.pollingRateHz, rate);
      assert.equal(next.pollingRate, undefined);
      assert.equal(next.motionSync, undefined);
      assert.equal(device.motion, motion);
      assert.equal(device.writes().length, 1);
      assert.ok(device.io.some(frame => frame[2] === 0 && (frame[1] & 127) === 17));
      assert.ok(device.io.some(frame => frame[2] === 0 && (frame[1] & 127) === 18));
    } finally {await session.disconnect();}
  }
});

test('Finalmouse ULX retains polling and MotionSync writes with independent GET readback', async () => {
  const device = new FinalmouseIndicatorDevice(0x0100), session = create(device);
  const indicatorSend = device.onSend;
  device.onSend = request => {
    if ((request[1] & 127) === 18 && request[2] === 1) {device.motion = request[3]; return false;}
    return indicatorSend(request);
  };
  try {
    const initial = await session.connect();
    assert.deepEqual(initial.pollingRate, {current:4000, options:[500, 1000, 2000, 4000]});
    assert.deepEqual(initial.motionSync, {current:false});
    const rate = await session.setPollingRate(1000, consent);
    assert.equal(rate.pollingRate.current, 1000);
    assert.equal(rate.telemetry.pollingRateHz, 1000);
    assert.equal((await session.setMotionSync(true, consent)).motionSync.current, true);
    assert.equal((await session.setMotionSync(false, consent)).motionSync.current, false);
    assert.deepEqual(device.writes().map(frame => [...frame.slice(0, 5)]), [[4, 0x91, 2, 0xe8, 3], [3, 0x92, 1, 1, 0], [3, 0x92, 1, 0, 0]]);
    assert.equal(device.dpi, 1600);
    assert.equal(device.lod, 1);
  } finally {await session.disconnect();}
});

for (const pid of [0x0300, 0x0301, 0x0310, 0x0311]) test(`Finalmouse SLX ${pid.toString(16)} preserves polling and MotionSync drift protection during DPI preflight`, async () => {
  for (const field of ['rate', 'motion']) {
    const device = new FinalmouseIndicatorDevice(pid), session = create(device);
    try {
      await session.connect(); device[field] = field === 'rate' ? 1000 : 1;
      await assert.rejects(session.setDpi(1200, consent), /changed/i);
      assert.equal(device.writes().length, 0);
    } finally {await session.disconnect();}
  }
});
