import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const c = await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const { ENDGAME_CANDIDATES, validEndgameDpi, endgameDpiValues } = await vite.ssrLoadModule(
  '/lib/protocols/endgame-candidates.ts'
);
const { matchEndgameAdapter, createEndgameSession } = await vite.ssrLoadModule(
  '/lib/protocols/endgame-session.ts'
);
const { canApplyHardwareValue, canDispatchHardwareWrite, performHardwareWrite } = await vite.ssrLoadModule(
  '/lib/protocols/control-actions.ts'
);
const { canApplyHardwareCommand, canDispatchHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const channel = () => ({
  usagePage: 0xff01,
  usage: 2,
  children: [],
  inputReports: [],
  outputReports: [],
  featureReports: [
    { reportId: 0xa0, items: [{ reportSize: 8, reportCount: 1040 }] },
    { reportId: 0xa1, items: [{ reportSize: 8, reportCount: 63 }] }
  ]
});
function body() {
  const bytes = Uint8Array.from({ length: 1024 }, (_, i) => i % 251);
  bytes[5] = 8;
  bytes[9] = 1;
  bytes[12] = 0;
  bytes[14] = 3;
  bytes[111] = 0;
  bytes[113] = 0;
  const v = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i++) {
    bytes[35 + i * 5] = i === 1 ? 1 : 0;
    v.setUint16(36 + i * 5, 400 * (i + 1), true);
    v.setUint16(38 + i * 5, 400 * (i + 1) + (i === 1 ? 50 : 0), true);
  }
  return bytes;
}
class Device extends EventTarget {
  vendorId = 0x3367;
  productId = 0x1964;
  productName = 'Synthetic Endgame';
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  bytes = body();
  prefix = false;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
    this.closes++;
  }
  async sendFeatureReport(id, data) {
    this.sends.push({ id, data: Uint8Array.from(data) });
    if (id === 0xa0) this.bytes = data.slice(15, 1039);
    if (this.onSend) await this.onSend(id, data);
  }
  async receiveFeatureReport(id) {
    if (this.onReceive) {
      const result = await this.onReceive(id);
      if (result) return result;
    }
    const data = new Uint8Array((id === 0xa0 ? 1040 : 63) + Number(this.prefix));
    let offset = 0;
    if (this.prefix) {
      data[0] = id;
      offset = 1;
    }
    data[offset] = 1;
    if (id === 0xa0) data.set(this.bytes, offset + 15);
    return new DataView(data.buffer);
  }
}
const session = (d, options = {}) => createEndgameSession(d, { timeoutMs: 200, ...options });
const parsed = (d, candidate = ENDGAME_CANDIDATES[0]) => {
  const p = new Uint8Array(1040);
  p[0] = 1;
  p.set(d.bytes, 15);
  return c.readEndgameConfig(p, candidate);
};

test('source-listed Endgame PIDs require unique FF01:2 A0/A1 feature sizes', () => {
  for (const candidate of ENDGAME_CANDIDATES) {
    const d = new Device();
    d.productId = candidate.productId;
    assert.equal(matchEndgameAdapter(d).hardwareVerified, false);
  }
  for (const mutate of [
    d => (d.productId = 0x1965),
    d => (d.vendorId = 1),
    d => (d.collections[0].usage = 1),
    d => (d.collections[0].usagePage = 0xff00),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 1041),
    d => (d.collections[0].featureReports[1].items[0].reportCount = 1040),
    d => d.collections.push(channel()),
    d => d.collections[0].featureReports.pop(),
    d => d.collections[0].featureReports.push(d.collections[0].featureReports[0])
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchEndgameAdapter(d), null);
  }
});
test('XM2 8K 3367:1966 exposes only the independently compared wired configuration dialect', async () => {
  const d = new Device();
  d.productId = 0x1966;
  assert.equal(matchEndgameAdapter(d)?.model, 'Endgame Gear XM2 8K');
  const candidate = ENDGAME_CANDIDATES.find(row => row.productId === 0x1966);
  assert.equal(candidate.family, 'op1-8k');
  assert.equal(candidate.dpiMin, 50);
  assert.equal(candidate.dpiMax, 26000);
  assert.deepEqual([...candidate.pollingRates], [1000, 2000, 4000, 8000]);
  const s = session(d);
  try {
    const initial = await s.connect();
    assert.equal(initial.hardwareVerified, false);
    assert.equal(initial.connection, 'wired');
    assert.equal(initial.dpi, undefined);
    assert.deepEqual(initial.liftOffDistance, { current: 1, options: [1, 2] });
    assert.deepEqual(
      initial.settingGroups.map(group => group.id),
      ['endgame-dpi-1-axes', 'endgame-dpi-2-axes', 'endgame-dpi-3-axes']
    );
    const original = d.bytes.slice();
    const after = await s.setDpiStage(2, 26000, { confirm: true });
    assert.equal(after.dpiStageControls.stages[1].value, 26000);
    for (let i = 0; i < 1024; i++) if (i < 40 || i > 44) assert.equal(d.bytes[i], original[i]);
    assert.equal((await s.setLiftOffDistance(2, { confirm: true })).liftOffDistance.current, 2);
    assert.equal((await s.setMotionSync(true, { confirm: true })).motionSync.current, true);
    const sends = d.sends.length;
    await assert.rejects(s.setPollingRate(8000, { confirm: true }), /Motion Sync/);
    assert.equal(d.sends.length, sends);
    await s.setMotionSync(false, { confirm: true });
    assert.equal((await s.setPollingRate(8000, { confirm: true })).pollingRate.current, 8000);
    const stores = d.sends.filter(row => row.id === 0xa0).length;
    await assert.rejects(s.setDpiStage(1, 30000, { confirm: true }));
    await assert.rejects(s.setPollingRate(500, { confirm: true }));
    await assert.rejects(s.setSettingGroup('endgame-force-max-fps', { enabled: 1 }, { confirm: true }));
    assert.equal(d.sends.filter(row => row.id === 0xa0).length, stores);
  } finally {
    await s.disconnect();
  }
  const ignored = new Device();
  ignored.productId = 0x1966;
  const reader = session(ignored);
  await reader.connect();
  const before = ignored.bytes.slice();
  ignored.onSend = async id => {
    if (id === 0xa0) ignored.bytes = before.slice();
  };
  try {
    await assert.rejects(reader.setDpiStage(1, 800, { confirm: true }), /readback mismatch/);
    assert.equal(ignored.sends.filter(row => row.id === 0xa0).length, 1);
  } finally {
    await reader.disconnect();
  }
});
test('Purple Frost 3367:1976 has its own 50-step DPI range and A7 LOD encoding', async () => {
  const d = new Device();
  d.productId = 0x1976;
  d.bytes[9] = 0xa7;
  const candidate = ENDGAME_CANDIDATES.find(row => row.productId === 0x1976);
  assert.equal(matchEndgameAdapter(d)?.model, 'Endgame Gear OP1 8K Purple Frost Limited Edition');
  assert.equal(candidate.family, 'op1-8k-pfle');
  assert.equal(validEndgameDpi(candidate, 30000), true);
  assert.equal(validEndgameDpi(candidate, 10), false);
  assert.equal(validEndgameDpi(candidate, 10010), false);
  const s = session(d);
  try {
    let state = await s.connect();
    assert.deepEqual(state.liftOffDistance, { current: 0.7, options: [0.7, 1, 2] });
    assert.deepEqual(
      state.settingGroups.map(group => group.id),
      ['endgame-dpi-1-axes', 'endgame-dpi-2-axes', 'endgame-dpi-3-axes']
    );
    const before = d.bytes.slice();
    state = await s.setDpiStage(2, 30000, { confirm: true });
    assert.equal(state.dpiStageControls.stages[1].value, 30000);
    for (let i = 0; i < 1024; i++) if (i < 40 || i > 44) assert.equal(d.bytes[i], before[i]);
    for (const [value, code] of [
      [2, 2],
      [1, 1],
      [0.7, 0xa7]
    ]) {
      const snapshot = d.bytes.slice();
      state = await s.setLiftOffDistance(value, { confirm: true });
      assert.equal(d.bytes[9], code);
      assert.equal(state.liftOffDistance.current, value);
      for (let i = 0; i < 1024; i++) if (i !== 9) assert.equal(d.bytes[i], snapshot[i]);
    }
    state = await s.setPollingRate(8000, { confirm: true });
    state = await s.setMotionSync(true, { confirm: true });
    assert.equal(state.pollingRate.current, 8000);
    assert.equal(state.motionSync.current, true);
    await s.setPollingRate(1000, { confirm: true });
    state = await s.setPollingRate(8000, { confirm: true });
    assert.equal(state.motionSync.current, true);
    const count = d.sends.length;
    for (const value of [0, 0.8, 1.7, 3])
      await assert.rejects(s.setLiftOffDistance(value, { confirm: true }));
    for (const value of [125, 250, 500]) await assert.rejects(s.setPollingRate(value, { confirm: true }));
    await assert.rejects(s.setSettingGroup('smoothing', { mode: 1 }, { confirm: true }));
    await assert.rejects(s.setSettingGroup('forceMaxSensorFps', { enabled: 1 }, { confirm: true }));
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});
test('Purple Frost Glass Mode and unknown LOD are preserved without inventing controls', async () => {
  for (const [glass, lod, expected] of [
    [1, 1, { current: 1, options: [1, 2] }],
    [1, 0xa7, undefined],
    [2, 1, undefined],
    [0, 0, undefined],
    [0, 3, undefined]
  ]) {
    const d = new Device();
    d.productId = 0x1976;
    d.bytes[111] = glass;
    d.bytes[9] = lod;
    const s = session(d);
    try {
      const state = await s.connect();
      assert.deepEqual(state.liftOffDistance, expected);
      if (glass) {
        assert.equal(state.pollingRate, undefined);
        assert.equal(state.motionSync, undefined);
        const sent = d.sends.length;
        await assert.rejects(s.setPollingRate(8000, { confirm: true }));
        assert.equal(d.sends.length, sent);
      }
      await s.setDpiStage(1, 800, { confirm: true });
      assert.equal(d.bytes[9], lod);
      assert.equal(d.bytes[111], glass);
    } finally {
      await s.disconnect();
    }
  }
  const d = new Device();
  d.productId = 0x1976;
  const s = session(d);
  await s.connect();
  let states = 0;
  s.addEventListener('statechange', () => states++);
  d.onSend = id => {
    if (id === 0xa0) d.bytes[9] = 1;
  };
  try {
    await assert.rejects(s.setLiftOffDistance(0.7, { confirm: true }), /readback mismatch/);
    assert.equal(states, 0);
  } finally {
    await s.disconnect();
  }
});
test('strict framing accepts exact payload or native ID prefix, including nonzero view offset', () => {
  for (const [id, size] of [
    [0xa0, 1040],
    [0xa1, 63]
  ]) {
    for (const prefix of [false, true]) {
      const data = new Uint8Array(size + Number(prefix) + 6);
      data[3] = prefix ? id : 1;
      if (prefix) data[4] = 1;
      assert.equal(
        c.decodeEndgameFeature(new DataView(data.buffer, 3, size + Number(prefix)), id).status,
        'ready'
      );
    }
    for (const len of [0, size - 1, size + 2])
      assert.throws(() => c.decodeEndgameFeature(new DataView(new ArrayBuffer(len)), id));
    const bad = new Uint8Array(size + 1);
    bad[0] = id ^ 1;
    bad[1] = 1;
    assert.throws(() => c.decodeEndgameFeature(new DataView(bad.buffer), id));
    const busy = new Uint8Array(size);
    busy[0] = 3;
    assert.equal(c.decodeEndgameFeature(new DataView(busy.buffer), id).status, 'busy');
    busy[0] = 2;
    assert.throws(() => c.decodeEndgameFeature(new DataView(busy.buffer), id));
  }
});
test('v2 sensor tuning uses native enum values and preserves the other field and high nibble', () => {
  const candidate = ENDGAME_CANDIDATES.find(row => row.productId === 0x1980);
  assert.equal(typeof c.encodeEndgameSensorTuning, 'function');
  for (let high = 0; high < 16; high++)
    for (let down = 0; down < 4; down++)
      for (let smoothing = 0; smoothing < 3; smoothing++) {
        const d = new Device();
        d.bytes[11] = (high << 4) | (down << 2) | smoothing;
        const bytes = d.bytes,
          config = parsed(d, candidate);
        assert.equal(config.cpiDownshift, down);
        assert.equal(config.smoothing, smoothing);
        for (const [kind, value, mask, shift] of [
          ['cpiDownshift', 2, 12, 2],
          ['smoothing', 1, 3, 0]
        ]) {
          const result = c.encodeEndgameSensorTuning(config, candidate, kind, value);
          assert.equal(result.expected[11], (bytes[11] & ~mask) | (value << shift));
          assert.deepEqual(result.frame.slice(15, 1039), result.expected);
          for (let i = 0; i < 1024; i++) if (i !== 11) assert.equal(result.expected[i], bytes[i]);
        }
      }
  const d = new Device();
  d.bytes[11] = 0x93;
  const config = parsed(d, candidate);
  assert.equal(config.cpiDownshift, 0);
  assert.equal(config.smoothing, undefined);
  assert.equal(c.encodeEndgameSensorTuning(config, candidate, 'cpiDownshift', 3).expected[11], 0x9f);
  assert.throws(() => c.encodeEndgameSensorTuning(config, candidate, 'smoothing', 0));
  for (const value of [-1, 4, NaN, 1.5, '1', true])
    assert.throws(() => c.encodeEndgameSensorTuning(config, candidate, 'cpiDownshift', value));
  assert.throws(() => c.encodeEndgameSensorTuning(config, candidate, 'unknown', 0));
  assert.throws(() => c.encodeEndgameSensorTuning(config, ENDGAME_CANDIDATES[0], 'cpiDownshift', 0));
});
test('v2 tuning reaches shared controls with exact labels, no-op handling and independent readback', async () => {
  const d = new Device();
  d.productId = 0x1980;
  d.bytes[11] = 0xa0;
  const s = session(d);
  try {
    let state = await s.connect();
    const down = state.settingGroups.find(group => group.id === 'cpiDownshift'),
      smoothing = state.settingGroups.find(group => group.id === 'smoothing');
    assert.ok(down);
    assert.ok(smoothing);
    assert.deepEqual(down.fields[0].options, [2, 3, 1, 0]);
    assert.deepEqual(smoothing.fields[0].options, [2, 0, 1]);
    assert.equal(down.fields[0].optionLabels[2].en, 'Force Off');
    assert.equal(down.fields[0].optionLabels[3].en, 'Light Timer Only');
    assert.equal(smoothing.fields[0].optionLabels[0].en, 'Ripple Control Off');
    const command = { kind: 'settingGroup', groupId: 'cpiDownshift', values: { mode: 2 } };
    assert.equal(canApplyHardwareCommand(state, command), true);
    assert.equal(canDispatchHardwareCommand(state, s, command), true);
    const expected = d.bytes.slice();
    expected[11] = 0xa8;
    const draft = { mode: 2 };
    const pending = s.setSettingGroup('cpiDownshift', draft, { confirm: true });
    draft.mode = 0;
    state = await pending;
    assert.deepEqual(d.bytes, expected);
    assert.equal(state.settingGroups.find(group => group.id === 'cpiDownshift').fields[0].current, 2);
    const writes = d.sends.filter(row => row.id === 0xa0).length;
    await s.setSettingGroup('cpiDownshift', { mode: 2 }, { confirm: true });
    assert.equal(d.sends.filter(row => row.id === 0xa0).length, writes);
    expected[11] = 0xa9;
    state = await s.setSettingGroup('smoothing', { mode: 1 }, { confirm: true });
    assert.deepEqual(d.bytes, expected);
    assert.equal(state.settingGroups.find(group => group.id === 'cpiDownshift').fields[0].current, 2);
    assert.equal(state.settingGroups.find(group => group.id === 'smoothing').fields[0].current, 1);
    const sent = d.sends.length;
    for (const values of [{ mode: 3 }, { mode: 1, other: 0 }, { mode: true }, {}, null, []])
      await assert.rejects(s.setSettingGroup('smoothing', values, { confirm: true }));
    await assert.rejects(s.setSettingGroup('smoothing', { mode: 0 }));
    assert.equal(d.sends.length, sent);
  } finally {
    await s.disconnect();
  }
});
test('tuning with unknown smoothing isolates only that field and rejects ignored or stale writes', async () => {
  for (const fault of ['unknown', 'ignored', 'stale']) {
    const d = new Device();
    d.productId = 0x1980;
    d.bytes[11] = fault === 'unknown' ? 0xb3 : 0xb0;
    const s = session(d);
    try {
      const state = await s.connect();
      assert.ok(state.settingGroups.some(group => group.id === 'cpiDownshift'));
      if (fault === 'unknown') {
        assert.equal(
          state.settingGroups.some(group => group.id === 'smoothing'),
          false
        );
        await s.setSettingGroup('cpiDownshift', { mode: 1 }, { confirm: true });
        assert.equal(d.bytes[11], 0xb7);
        await s.setDpiStage(1, 800, { confirm: true });
        assert.equal(d.bytes[11], 0xb7);
      } else {
        let states = 0;
        s.addEventListener('statechange', () => states++);
        if (fault === 'stale') d.bytes[11] = 0xb4;
        else
          d.onSend = id => {
            if (id === 0xa0) d.bytes[11] = 0xb0;
          };
        await assert.rejects(
          s.setSettingGroup('cpiDownshift', { mode: 2 }, { confirm: true }),
          /since it was displayed|readback mismatch/
        );
        assert.equal(states, 0);
        assert.equal(d.sends.filter(row => row.id === 0xa0).length, fault === 'stale' ? 0 : 1);
      }
    } finally {
      await s.disconnect();
    }
  }
});
test('OP1 8K v2 3367:1978 retains its piecewise range and the independently matched v2 configuration layout', async () => {
  const d = new Device();
  d.productId = 0x1978;
  d.bytes[11] = 0;
  const candidate = ENDGAME_CANDIDATES.find(row => row.productId === 0x1978);
  assert.equal(matchEndgameAdapter(d)?.model, 'Endgame Gear OP1 8K v2');
  assert.equal(candidate.family, 'xm2-8k-v2');
  for (const value of [10, 9990, 10000, 10050, 30000]) assert.equal(validEndgameDpi(candidate, value), true);
  for (const value of [0, 10010, 10049, 30050]) assert.equal(validEndgameDpi(candidate, value), false);
  const s = session(d);
  try {
    let state = await s.connect();
    assert.equal(state.hardwareVerified, false);
    assert.equal(state.connection, 'wired');
    assert.equal(state.dpi, undefined);
    state = await s.setDpiStage(3, 30000, { confirm: true });
    assert.equal(state.dpiStageControls.stages[2].value, 30000);
    state = await s.setPollingRate(125, { confirm: true });
    assert.equal(state.pollingRate.current, 125);
    state = await s.setLiftOffDistance(1.7, { confirm: true });
    assert.equal(d.bytes[9], 10);
    assert.equal(state.liftOffDistance.current, 1.7);
    state = await s.setSettingGroup('smoothing', { mode: 2 }, { confirm: true });
    assert.equal(d.bytes[11], 2);
    assert.equal(state.settingGroups.find(group => group.id === 'smoothing').fields[0].current, 2);
    assert.equal(
      d.sends.some(row => ![0xa0, 0xa1].includes(row.id)),
      false
    );
  } finally {
    await s.disconnect();
  }
});
test('DPI stage packet alters only selected split flag and X/Y while preserving all 1024 body bytes', () => {
  const d = new Device();
  const before = parsed(d);
  const { frame, expected } = c.encodeEndgameDpiStage(before, ENDGAME_CANDIDATES[0], 2, 1600);
  assert.equal(frame.length, 1040);
  assert.equal(frame[0], 0x11);
  assert.ok(frame.slice(1, 15).every(x => x === 0));
  assert.equal(frame[1039], 0);
  for (let i = 0; i < 1024; i++) if (i < 40 || i > 44) assert.equal(expected[i], d.bytes[i]);
  assert.equal(expected[40], 0);
  assert.equal(new DataView(expected.buffer).getUint16(41, true), 1600);
  assert.equal(new DataView(expected.buffer).getUint16(43, true), 1600);
  for (const [stage, value] of [
    [0, 800],
    [4, 800],
    [1, 825],
    [1, 30000],
    [NaN, 800]
  ])
    assert.throws(() => c.encodeEndgameDpiStage(before, ENDGAME_CANDIDATES[0], stage, value));
});
test('v2 uses native piecewise 10/50 DPI range and source-specific polling', () => {
  const [op1, v2] = ENDGAME_CANDIDATES;
  const values = endgameDpiValues(v2);
  assert.equal(values.length, 1400);
  for (const value of [10, 9990, 10000, 10050, 30000]) {
    assert.ok(values.includes(value));
    assert.ok(validEndgameDpi(v2, value));
  }
  for (const value of [0, 10010, 10040, 30010, NaN, 11]) assert.equal(validEndgameDpi(v2, value), false);
  const d = new Device();
  d.bytes[12] = 1;
  assert.throws(() => c.encodeEndgamePolling(parsed(d), op1, 8000));
  assert.equal(c.encodeEndgamePolling(parsed(d, v2), v2, 8000).expected[5], 1);
  assert.throws(() => c.encodeEndgamePolling(parsed(d), op1, 125));
  d.bytes[111] = 1;
  assert.throws(() => c.encodeEndgamePolling(parsed(d, v2), v2, 1000));
});
test('state exposes real stages without active/current DPI', async () => {
  const d = new Device();
  d.prefix = true;
  const s = session(d);
  const state = await s.connect();
  assert.equal(state.dpi, undefined);
  assert.equal(state.activeStage, undefined);
  assert.deepEqual(state.telemetry.dpiStages[1], { x: 800, y: 850 });
  assert.equal(state.dpiStageControls.stages.length, 3);
  await assert.rejects(s.setDpi(800, { confirm: true }), /specific DPI stage/);
  await assert.rejects(s.setDpiStage(2, 1600), /confirmation/);
  assert.equal(d.sends.length, 2);
  assert.equal(d.opened, true);
  await s.read();
  await s.disconnect();
});
test('confirmed stage write queries twice, stores once, checks status and reads back twice before publish', async () => {
  const d = new Device();
  const s = session(d);
  let publications = 0;
  s.addEventListener('statechange', () => publications++);
  await s.connect();
  const original = Uint8Array.from(d.bytes);
  const state = await s.setDpiStage(2, 1600, { confirm: true });
  assert.equal(publications, 2);
  assert.equal(state.dpiStageControls.stages[1].value, 1600);
  assert.deepEqual(
    d.sends.map(x => x.id),
    [0xa1, 0xa1, 0xa1, 0xa1, 0xa0, 0xa1, 0xa1]
  );
  for (let i = 0; i < 1024; i++) if (i < 40 || i > 44) assert.equal(d.bytes[i], original[i]);
  await s.disconnect();
});
test('polling write preserves unrelated bytes and publishes v2 discrete DPI values', async () => {
  const d = new Device();
  d.productId = 0x1980;
  const s = session(d);
  const initial = await s.connect();
  assert.equal(initial.dpiStageControls.values.length, 1400);
  const original = Uint8Array.from(d.bytes);
  const state = await s.setPollingRate(125, { confirm: true });
  assert.equal(state.pollingRate.current, 125);
  for (let i = 0; i < 1024; i++) if (i !== 5) assert.equal(d.bytes[i], original[i]);
  await s.disconnect();
});
test('unstable configuration, failed ack and mismatched readback never publish success', async () => {
  for (const failure of ['unstable', 'ack', 'readback']) {
    const d = new Device();
    const s = session(d);
    let published = 0;
    s.addEventListener('statechange', () => published++);
    await s.connect();
    let reads = 0;
    d.onReceive = async id => {
      if (failure === 'unstable' && id === 0xa0 && ++reads === 2) d.bytes[200] ^= 1;
      if (failure === 'ack' && id === 0xa1) {
        const b = new Uint8Array(63);
        b[0] = 2;
        return new DataView(b.buffer);
      }
      if (failure === 'readback' && id === 0xa1) d.bytes[200] ^= 1;
    };
    await assert.rejects(s.setDpiStage(1, 800, { confirm: true }));
    assert.equal(published, 1);
    assert.equal(d.opened, false);
    assert.equal(d.sends.filter(x => x.id === 0xa0).length, failure === 'unstable' ? 0 : 1);
  }
});
for (const fault of ['send', 'framing', 'timeout'])
  test(`Endgame post-SET ${fault} remains terminal and never retries`, async () => {
    const d = new Device();
    d.productId = 0x1980;
    const s = session(d);
    let published = 0,
      disconnects = 0;
    const stores = () => d.sends.filter(x => x.id === 0xa0).length;
    try {
      await s.connect();
      s.addEventListener('statechange', () => published++);
      s.addEventListener('disconnect', () => disconnects++);
      d.onSend = id => {
        if (id === 0xa0 && fault === 'send') throw Error('Synthetic send failure');
      };
      d.onReceive = id => {
        if (!stores()) return;
        if (fault === 'timeout') return new Promise(() => {});
        if (fault === 'framing' && id === 0xa0) return new DataView(new ArrayBuffer(3));
      };
      const result = await Promise.allSettled([s.setPollingRate(500, { confirm: true }), s.read()]);
      assert.ok(result.every(row => row.status === 'rejected'));
      assert.equal(stores(), 1);
      assert.equal(published, 0);
      assert.equal(disconnects, 1);
      assert.equal(d.opened, false);
    } finally {
      await s.disconnect();
    }
  });
test('timeout and unplug abort reads, close owned handles and prevent queued writes', async () => {
  for (const failure of ['timeout', 'unplug']) {
    const d = new Device();
    const hid = new EventTarget();
    const s = session(d, { hidApi: hid });
    await s.connect();
    d.onReceive = async () => {
      if (failure === 'unplug') {
        const event = new Event('disconnect');
        Object.assign(event, { device: d });
        hid.dispatchEvent(event);
      }
      return new Promise(() => {});
    };
    const one = s.read();
    const two = s.setDpiStage(1, 800, { confirm: true });
    const result = await Promise.allSettled([one, two]);
    assert.ok(result.every(x => x.status === 'rejected'));
    assert.equal(d.opened, false);
    assert.equal(d.sends.filter(x => x.id === 0xa0).length, 0);
  }
});
test('ownership blocks competing sessions and cancellation during store delay prevents followup I/O', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  await assert.rejects(session(d).connect(), /already open/);
  assert.equal(d.opened, true);
  d.onSend = async id => {
    if (id === 0xa0) s.cancel();
  };
  await assert.rejects(s.setDpiStage(1, 800, { confirm: true }), /cancelled/);
  assert.equal(d.sends.at(-1).id, 0xa0);
  assert.equal(d.opened, false);
});
test('external stable changes after display reject before store; explicit refresh permits edits', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  d.bytes[200] ^= 1;
  await assert.rejects(s.setDpiStage(1, 800, { confirm: true }), /since it was displayed/);
  assert.equal(d.sends.filter(x => x.id === 0xa0).length, 0);
  const next = session(d);
  await next.connect();
  await next.setDpiStage(1, 800, { confirm: true });
  assert.equal(d.sends.filter(x => x.id === 0xa0).length, 1);
  await next.disconnect();
});
test('unchanged DPI and polling targets read fresh configuration but never store', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  await s.setDpiStage(1, 400, { confirm: true });
  await s.setPollingRate(1000, { confirm: true });
  assert.equal(d.sends.filter(x => x.id === 0xa0).length, 0);
  await s.disconnect();
});

test('queued Endgame stage and rate writes remain bound to their displayed configuration', async () => {
  for (const firstKind of ['dpi', 'rate']) {
    const d = new Device(),
      s = session(d);
    try {
      let published = 0;
      s.addEventListener('statechange', () => published++);
      await s.connect();
      const dpi = () => s.setDpiStage(1, 800, { confirm: true }),
        rate = () => s.setPollingRate(2000, { confirm: true });
      const results = await Promise.allSettled(firstKind === 'dpi' ? [dpi(), rate()] : [rate(), dpi()]);
      assert.equal(results[0].status, 'fulfilled');
      assert.equal(results[1].status, 'rejected');
      assert.match(results[1].reason.message, /since this edit was requested/);
      assert.equal(d.sends.filter(x => x.id === 0xa0).length, 1);
      assert.equal(published, 2);
      assert.equal(d.opened, false);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('Endgame queued refreshes cannot silently replace the configuration an edit was based on', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    d.bytes[200] ^= 1;
    const results = await Promise.allSettled([s.read(), s.setDpiStage(1, 800, { confirm: true })]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /since this edit was requested/);
    assert.equal(d.sends.filter(x => x.id === 0xa0).length, 0);
  } finally {
    await s.disconnect();
  }
});

test('Endgame displayed Motion Sync and Glass Mode reject polling before I/O without ending the session', async () => {
  for (const mode of ['motion-sync', 'glass']) {
    const d = new Device();
    if (mode === 'motion-sync') d.bytes[12] = 1;
    else {
      d.productId = 0x1980;
      d.bytes[111] = 1;
    }
    const s = session(d);
    try {
      await s.connect();
      const sends = d.sends.length;
      // Glass Mode publishes no polling control, so the gate refuses it; Motion Sync hides only 8000 Hz.
      await assert.rejects(
        s.setPollingRate(mode === 'motion-sync' ? 8000 : 2000, { confirm: true }),
        mode === 'glass' ? { code: 'unavailable' } : /Motion Sync/
      );
      assert.equal(d.sends.length, sends);
      assert.equal(d.opened, true);
      await s.read();
      const state = await s.setDpiStage(1, 800, { confirm: true });
      assert.equal(state.dpiStageControls.stages[0].value, 800);
      assert.equal(d.sends.filter(x => x.id === 0xa0).length, 1);
    } finally {
      await s.disconnect();
    }
  }
});
test('Endgame fresh readonly polling rejects without poisoning a queued read', async () => {
  const d = new Device();
  d.productId = 0x1980;
  const s = session(d);
  let disconnects = 0;
  s.addEventListener('disconnect', () => disconnects++);
  try {
    await s.connect();
    d.bytes[35] = 2;
    const result = await Promise.allSettled([s.setPollingRate(500, { confirm: true }), s.read()]);
    assert.equal(result[0].status, 'rejected');
    assert.match(result[0].reason.message, /read-only/);
    assert.equal(d.sends.filter(x => x.id === 0xa0).length, 0);
    assert.equal(disconnects, 0);
    assert.equal(d.opened, true);
    assert.equal(result[1].status, 'fulfilled');
    assert.equal(result[1].value.writeMode, 'read-only');
  } finally {
    await s.disconnect();
  }
});

test('OP1 LOD and Motion Sync vectors change exactly their documented body byte', () => {
  const d = new Device();
  const config = parsed(d);
  for (const [encode, value, offset, code] of [
    [c.encodeEndgameLiftOffDistance, 2, 9, 2],
    [c.encodeEndgameMotionSync, true, 12, 1]
  ]) {
    const { frame, expected } = encode(config, ENDGAME_CANDIDATES[0], value);
    const independent = d.bytes.slice();
    independent[offset] = code;
    assert.deepEqual(expected, independent);
    assert.deepEqual(frame.slice(15, 1039), independent);
    assert.equal(frame[0], 0x11);
    assert.equal(frame.length, 1040);
  }
  for (const value of [0, 0.7, 1.5, 3, NaN, true, '1'])
    assert.throws(() => c.encodeEndgameLiftOffDistance(config, ENDGAME_CANDIDATES[0], value));
  for (const value of [0, 1, 'true', null])
    assert.throws(() => c.encodeEndgameMotionSync(config, ENDGAME_CANDIDATES[0], value));
  assert.throws(() =>
    c.encodeEndgameLiftOffDistance(parsed(d, ENDGAME_CANDIDATES[1]), ENDGAME_CANDIDATES[1], 2)
  );
});

test('XM2 v2 LOD uses the source-derived contextual ordinal tables', () => {
  const v2 = ENDGAME_CANDIDATES[1],
    fine = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7];
  assert.deepEqual([...c.XM2_LOD_MM], fine);
  for (const [code, value] of fine.entries()) {
    const d = new Device();
    d.bytes[9] = code;
    const config = parsed(d, v2);
    assert.equal(config.liftOffDistance, value);
    assert.deepEqual(config.liftOffDistanceOptions, fine);
    const changed = fine[(code + 4) % fine.length],
      encoded = c.encodeEndgameLiftOffDistance(config, v2, changed);
    const independent = d.bytes.slice();
    independent[9] = fine.indexOf(changed);
    assert.deepEqual(encoded.expected, independent);
    assert.deepEqual(encoded.frame.slice(15, 1039), independent);
  }
  for (const code of [1, 2]) {
    const d = new Device();
    d.bytes[111] = 1;
    d.bytes[9] = code;
    const config = parsed(d, v2);
    assert.equal(config.liftOffDistance, code);
    assert.deepEqual(config.liftOffDistanceOptions, [1, 2]);
    assert.equal(
      c.encodeEndgameLiftOffDistance(config, v2, code === 1 ? 2 : 1).expected[9],
      code === 1 ? 2 : 1
    );
  }
  for (const [mode, code] of [
    [0, 11],
    [1, 0],
    [2, 1]
  ]) {
    const d = new Device();
    d.bytes[111] = mode;
    d.bytes[9] = code;
    const config = parsed(d, v2);
    assert.equal(config.liftOffDistance, undefined);
    assert.throws(() => c.encodeEndgameLiftOffDistance(config, v2, 1));
  }
});

test('XM2 v2 Force max Sensor FPS uses the official strict boolean at body byte 113', () => {
  const d = new Device(),
    v2 = ENDGAME_CANDIDATES[1],
    config = parsed(d, v2);
  assert.equal(config.forceMaxSensorFps, false);
  const encoded = c.encodeEndgameForceMaxSensorFps(config, v2, true),
    independent = d.bytes.slice();
  independent[113] = 1;
  assert.deepEqual(encoded.expected, independent);
  assert.deepEqual(encoded.frame.slice(15, 1039), independent);
  assert.throws(() => c.encodeEndgameForceMaxSensorFps(parsed(d), ENDGAME_CANDIDATES[0], true));
  for (const value of [0, 1, 'true', null])
    assert.throws(() => c.encodeEndgameForceMaxSensorFps(config, v2, value));
  d.bytes[113] = 2;
  assert.equal(parsed(d, v2).forceMaxSensorFps, undefined);
});

test('XM2 v2 exposes Force max Sensor FPS as a complete performance setting with full readback', async () => {
  const d = new Device();
  d.productId = 0x1980;
  const s = session(d);
  try {
    const initial = await s.connect(),
      group = initial.settingGroups.find(entry => entry.id === 'forceMaxSensorFps');
    assert.equal(group.section, 'performance');
    assert.deepEqual(group.fields, [
      { key: 'enabled', label: { zh: '启用', en: 'Enabled' }, kind: 'boolean', current: 0 }
    ]);
    const expected = d.bytes.slice();
    expected[113] = 1;
    const values = { enabled: 1 };
    const command = { kind: 'settingGroup', groupId: 'forceMaxSensorFps', values };
    assert.equal(canApplyHardwareCommand(initial, command), true);
    assert.equal(canDispatchHardwareCommand(initial, s, command), true);
    const pending = s.setSettingGroup('forceMaxSensorFps', values, { confirm: true });
    values.enabled = 0;
    const changed = await pending;
    assert.equal(changed.settingGroups.find(entry => entry.id === 'forceMaxSensorFps').fields[0].current, 1);
    assert.deepEqual(d.bytes, expected);
    assert.deepEqual(
      d.sends.map(entry => entry.id),
      [0xa1, 0xa1, 0xa1, 0xa1, 0xa0, 0xa1, 0xa1]
    );
    const stores = d.sends.filter(entry => entry.id === 0xa0).length;
    await s.setSettingGroup('forceMaxSensorFps', { enabled: 1 }, { confirm: true });
    assert.equal(d.sends.filter(entry => entry.id === 0xa0).length, stores);
  } finally {
    await s.disconnect();
  }
});

test('Force max Sensor FPS rejects unknown models, values and readback without losing hidden bytes', async () => {
  for (const mode of ['op1', 'unknown', 'readback']) {
    const d = new Device();
    if (mode !== 'op1') d.productId = 0x1980;
    if (mode === 'unknown') d.bytes[113] = 2;
    const s = session(d);
    try {
      const state = await s.connect(),
        sends = d.sends.length;
      if (mode === 'readback') {
        d.onSend = async id => {
          if (id === 0xa0) d.bytes[113] = 0;
        };
        await assert.rejects(
          s.setSettingGroup('forceMaxSensorFps', { enabled: 1 }, { confirm: true }),
          /readback mismatch/
        );
        assert.equal(d.opened, false);
      } else {
        assert.equal(state.settingGroups?.some(entry => entry.id === 'forceMaxSensorFps') ?? false, false);
        for (const values of [{}, { enabled: 2 }, { enabled: true }, { enabled: 1, extra: 0 }, null, []])
          await assert.rejects(s.setSettingGroup('forceMaxSensorFps', values, { confirm: true }));
        assert.equal(d.sends.length, sends);
        await s.setDpiStage(1, 800, { confirm: true });
        assert.equal(d.bytes[113], mode === 'unknown' ? 2 : 0);
      }
    } finally {
      await s.disconnect();
    }
  }
});

for (const [pid, method, value, offset, code, key] of [
  [0x1964, 'setLiftOffDistance', 2, 9, 2, 'liftOffDistance'],
  [0x1980, 'setLiftOffDistance', 1.4, 9, 7, 'liftOffDistance'],
  [0x1964, 'setMotionSync', true, 12, 1, 'motionSync'],
  [0x1980, 'setMotionSync', true, 12, 1, 'motionSync']
])
  test(`${pid.toString(16)} ${method} requires independent readback and preserves all other bytes`, async () => {
    const d = new Device();
    d.productId = pid;
    if (pid === 0x1980) d.bytes[5] = 1;
    const s = session(d);
    try {
      const initial = await s.connect();
      assert.equal(initial[key].current, key === 'motionSync' ? false : pid === 0x1980 ? 0.8 : 1);
      const expected = d.bytes.slice();
      expected[offset] = code;
      const next = await s[method](value, { confirm: true });
      assert.equal(next[key].current, value);
      assert.deepEqual(d.bytes, expected);
      assert.deepEqual(
        d.sends.map(x => x.id),
        [0xa1, 0xa1, 0xa1, 0xa1, 0xa0, 0xa1, 0xa1]
      );
      const stores = d.sends.filter(x => x.id === 0xa0).length;
      await s[method](value, { confirm: true });
      assert.equal(d.sends.filter(x => x.id === 0xa0).length, stores);
      if (key === 'motionSync') {
        assert.equal(next.pollingRate.options.includes(8000), pid === 0x1980);
        const off = await s.setMotionSync(false, { confirm: true });
        assert.equal(off.motionSync.current, false);
        assert.equal(off.pollingRate.options.includes(8000), true);
        expected[12] = 0;
        assert.deepEqual(d.bytes, expected);
      }
    } finally {
      await s.disconnect();
    }
  });

test('unsupported LOD/boolean encodings stay hidden and survive an unrelated DPI write', async () => {
  const d = new Device();
  d.bytes[9] = 0xa7;
  d.bytes[12] = 2;
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.liftOffDistance, undefined);
    assert.equal(state.motionSync, undefined);
    const sends = d.sends.length;
    await assert.rejects(s.setLiftOffDistance(1, { confirm: true }));
    await assert.rejects(s.setMotionSync(false, { confirm: true }));
    assert.equal(d.sends.length, sends);
    await s.setDpiStage(1, 800, { confirm: true });
    assert.equal(d.bytes[9], 0xa7);
    assert.equal(d.bytes[12], 2);
  } finally {
    await s.disconnect();
  }
});

test('control consent, invalid values and mode-specific Endgame constraints reject before I/O', async () => {
  for (const mode of ['ordinary', '8k', 'glass']) {
    const d = new Device();
    if (mode === '8k') d.bytes[5] = 1;
    if (mode === 'glass') {
      d.productId = 0x1980;
      d.bytes[111] = 1;
    }
    const s = session(d);
    try {
      const state = await s.connect();
      const sends = d.sends.length;
      if (mode === 'ordinary') {
        for (const operation of [
          () => s.setLiftOffDistance(2),
          () => s.setMotionSync(true),
          () => s.setLiftOffDistance(0.7, { confirm: true }),
          () => s.setMotionSync(1, { confirm: true })
        ])
          await assert.rejects(operation());
      } else {
        assert.equal(state.motionSync, undefined);
        await assert.rejects(s.setMotionSync(true, { confirm: true }));
      }
      if (mode === 'glass') {
        assert.deepEqual(state.liftOffDistance, { current: 1, options: [1, 2] });
        await assert.rejects(s.setLiftOffDistance(1.4, { confirm: true }));
      }
      assert.equal(d.sends.length, sends);
      assert.equal(d.opened, true);
    } finally {
      await s.disconnect();
    }
  }
});

test('OP1 observed 8k with stored Motion Sync keeps the current option so the rate can be lowered without touching Motion Sync', async () => {
  const d = new Device();
  d.bytes[5] = 1;
  d.bytes[12] = 1;
  const original = d.bytes.slice();
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.pollingRate.current, 8000);
    assert.deepEqual(state.pollingRate.options, [1000, 2000, 4000, 8000]);
    assert.equal(state.motionSync, undefined);
    assert.equal(canApplyHardwareValue(state, 'pollingRate', 4000), true);
    assert.equal(canDispatchHardwareWrite(state, s, 'pollingRate', 4000), true);
    assert.equal(canApplyHardwareValue(state, 'motionSync', 0), false);
    await assert.rejects(s.setMotionSync(false, { confirm: true }));
    const next = await performHardwareWrite(s, 'pollingRate', 4000);
    assert.deepEqual(
      d.sends.map(x => x.id),
      [0xa1, 0xa1, 0xa1, 0xa1, 0xa0, 0xa1, 0xa1]
    );
    assert.equal(next.pollingRate.current, 4000);
    assert.equal(next.telemetry.pollingRateHz, 4000);
    assert.deepEqual(next.pollingRate.options, [1000, 2000, 4000]);
    const expected = original.slice();
    expected[5] = 2;
    assert.deepEqual(d.bytes, expected);
    assert.deepEqual(d.sends[4].data.slice(15, 1039), expected);
    assert.equal(d.bytes[12], 1);
    assert.deepEqual(next.motionSync, { current: true });
    assert.equal(canApplyHardwareValue(next, 'motionSync', 0), true);
    const sends = d.sends.length;
    assert.equal(canApplyHardwareValue(next, 'pollingRate', 8000), false);
    await assert.rejects(s.setPollingRate(8000, { confirm: true }), /Motion Sync/);
    assert.equal(d.sends.length, sends);
    assert.equal(d.opened, true);
    assert.deepEqual(d.bytes, expected);
    assert.deepEqual((await s.read()).pollingRate.options, [1000, 2000, 4000]);
  } finally {
    await s.disconnect();
  }
});

test('advanced control failed readback or cancellation does not publish success', async () => {
  for (const mode of ['ignored', 'unrelated', 'cancel']) {
    const d = new Device();
    const s = session(d);
    await s.connect();
    let published = 0;
    s.addEventListener('statechange', () => published++);
    d.onSend = id => {
      if (id !== 0xa0) return;
      if (mode === 'ignored') d.bytes[12] = 0;
      if (mode === 'unrelated') d.bytes[200] ^= 1;
      if (mode === 'cancel') s.cancel();
    };
    await assert.rejects(s.setMotionSync(true, { confirm: true }));
    assert.equal(published, 0);
    assert.equal(d.sends.filter(x => x.id === 0xa0).length, 1);
    await assert.rejects(s.setLiftOffDistance(2, { confirm: true }));
    assert.equal(d.opened, false);
    await s.disconnect();
  }
});

test('an Endgame value this build cannot read costs the settings, not the device', async () => {
  // The vendor's own configuration read (OP1 0x404657-0x404692, XM2 0x403bc9-0x403c04) checks the
  // status byte, copies 1024 bytes verbatim and unpacks them with a branchless movzx/mov block.
  // None of the three conditions below exists on its side, so none of them may cost the device.
  const rate = new Device();
  rate.bytes[5] = 3;
  const s = session(rate);
  try {
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.pollingRate, undefined);
    assert.equal(state.telemetry.pollingRateHz, undefined);
    assert.ok(
      state.featureIssues.some(issue => /polling divider 3/.test(issue.message)),
      JSON.stringify(state.featureIssues)
    );
    // Everything the reply did carry is still published.
    assert.equal(state.dpiStageControls.stages.length, 3);
    assert.equal(state.telemetry.dpiStages.length, 4);
    const stores = rate.sends.filter(row => row.id === 0xa0).length;
    await assert.rejects(s.setPollingRate(1000, { confirm: true }), /read-only/);
    await assert.rejects(s.setDpiStage(1, 800, { confirm: true }), /read-only/);
    await assert.rejects(s.setLiftOffDistance(2, { confirm: true }), /read-only/);
    await assert.rejects(s.setMotionSync(true, { confirm: true }), /read-only/);
    assert.equal(rate.sends.filter(row => row.id === 0xa0).length, stores);
  } finally {
    await s.disconnect();
  }

  const count = new Device();
  count.bytes[14] = 9;
  const s2 = session(count);
  try {
    const state = await s2.connect();
    assert.equal(state.writeMode, 'read-only');
    // Withheld whole: a four-row table would read as if stage 9's setting belonged to stage 4.
    assert.equal(state.dpiStageControls, undefined);
    assert.equal(state.telemetry.dpiStages, undefined);
    assert.equal(state.settingGroups, undefined);
    assert.ok(state.featureIssues.some(issue => /stage count 9/.test(issue.message)));
    // The rate came through the same reply and is unaffected by the stage fault.
    assert.equal(state.pollingRate.current, 1000);
    await assert.rejects(s2.setDpiStage(1, 800, { confirm: true }), /read-only/);
  } finally {
    await s2.disconnect();
  }

  const stage = new Device();
  new DataView(stage.bytes.buffer).setUint16(36 + 1 * 5, 333, true);
  const s3 = session(stage);
  try {
    const state = await s3.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.dpiStageControls, undefined);
    assert.ok(state.featureIssues.some(issue => /stage 2/.test(issue.message) && /333/.test(issue.message)));
  } finally {
    await s3.disconnect();
  }
});
