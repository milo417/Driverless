import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createProtocolTestServer } from './helpers/vite.mjs';
import { fastPause } from './helpers/vendor-waits.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const { createKooneSession, matchKooneAdapter, encodeKooneDpiTable } = await vite.ssrLoadModule(
  '/lib/protocols/koone-session.ts'
);
const {
  KOONE_BUTTON_ACTIONS,
  KOONE_KEYBOARD_USAGES,
  KOONE_KEYBOARD_MODIFIERS,
  encodeKooneButtonAction,
  encodeKooneKeyboardBinding,
  kooneButtonActionId,
  kooneKeyboardBinding,
  encodeKooneDpiLock,
  kooneDpiLock
} = await vite.ssrLoadModule('/lib/protocols/koone-button-codec.ts');
const macroCodec = await vite.ssrLoadModule('/lib/protocols/koone-macro-codec.ts');
const registry = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const capture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-live-write-verified-20260908.json', import.meta.url),
    'utf8'
  )
);
const wiredCapture = JSON.parse(
  await readFile(new URL('../research/artifacts/koone-wired-read-20260908.json', import.meta.url), 'utf8')
);
const wiredWriteCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-write-verified-20260908.json', import.meta.url),
    'utf8'
  )
);
const performanceCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-performance-verified-20260908.json', import.meta.url),
    'utf8'
  )
);
const inactiveCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-inactive-dpi-verified-20260908.json', import.meta.url),
    'utf8'
  )
);
const receiverStages = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-receiver-dpi-stages-source-20260909.json', import.meta.url),
    'utf8'
  )
);
const browserCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-browser-capture-20260908.json', import.meta.url),
    'utf8'
  )
);
const extendedReadCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-extended-read-20260908.json', import.meta.url),
    'utf8'
  )
);
const extendedCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-extended-verified-20260908.json', import.meta.url),
    'utf8'
  )
);
const buttonCapture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-wired-buttons-verified-20260908.json', import.meta.url),
    'utf8'
  )
);
const buttonSource = JSON.parse(
  await readFile(
    new URL('../research/artifacts/koone-button-actions-source-20260909.json', import.meta.url),
    'utf8'
  )
);
const baseline = capture.baseline;
const basicDefaults = {
  // No sensor capture exists; 0 exercises the source-defined unchanged fallback.
  sensor: [0],
  dpiColors: [1, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 255, 0, 255, 0, 255, 255],
  ripple: [1, 0],
  competitive: [1, 0],
  wheel: [1, 0, 0, 100]
};
const channel = () => ({
  usagePage: 65535,
  usage: 0,
  inputReports: [],
  outputReports: [],
  children: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }]
});

class Receiver extends EventTarget {
  vendorId = 0x373e;
  productId = 0x006b;
  productName = 'KO-ONE live fixture';
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  data = structuredClone(baseline);
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
    this.closes++;
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    this.sends.push([...bytes]);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    const q = this.sends.at(-1),
      key = `${q[4]}:${q[5]}`;
    let reply;
    if (
      this.productId === 0x006b &&
      !this.extendedReads &&
      !['0:129', '0:133', '1:129', '1:130', '1:128', '0:131', '1:143'].includes(key) &&
      q[5] >= 128
    ) {
      reply = Array(64).fill(0);
      reply.splice(0, 6, 0xa2, 0, 2, q[3], q[4], q[5]);
    } else if (q[4] === 4) {
      reply = Array(64).fill(0);
      reply.splice(0, 6, this.data.macros ? 0xa1 : 0xa2, 0, 2, q[3], 4, q[5]);
      if (this.data.macros) {
        const slot = q[6] * 256 + q[7],
          offset = q.slice(8, 12).reduce((n, b) => n * 256 + b, 0);
        if (q[5] === 129) {
          const bytes = this.data.macros[slot] ?? [];
          reply.splice(6, 6, 0, slot, 0, 0, bytes.length >> 8, bytes.length & 255);
        } else if (q[5] === 131) {
          reply.splice(
            6,
            7 + q[12],
            ...q.slice(6, 13),
            ...(this.data.macros[slot] ?? []).slice(offset, offset + q[12])
          );
        } else {
          if (!this.ignoreWrite) {
            if (q[5] === 1) this.data.macros[slot] = Array(offset).fill(0);
            else if (q[5] === 3) this.data.macros[slot].splice(offset, q[12], ...q.slice(13, 13 + q[12]));
            else if (q[5] === 2) delete this.data.macros[slot];
            else assert.fail('Unexpected macro write');
          }
          reply = [...q];
          reply[0] = 0xa1;
        }
      }
    } else if (key === '3:128') {
      const payload =
        q[6] === 1
          ? (this.data.buttons?.[q[7]] ?? buttonCapture.baseline.buttons[q[7]])
          : (this.data.otherButtons?.[q[6]]?.[q[7]] ?? [q[6], q[7], 0, 1, 1, q[7], ...Array(9).fill(0)]);
      reply = Array(64).fill(0);
      reply.splice(0, 6, 0xa1, 0, 2, 15, 3, 128);
      reply.splice(6, 15, ...payload);
    } else if (key === '3:0') {
      if (!this.ignoreWrite) {
        this.data.buttons ??= structuredClone(buttonCapture.baseline.buttons);
        this.data.buttons[q[7]] = [...q.slice(6, 11 + q[10]), ...Array(10 - q[10]).fill(0)];
      }
      reply = [...q];
      reply[0] = 0xa1;
    } else if (key === '2:1') {
      if (!this.ignoreWrite) this.data.dpiColors = q.slice(6, 25);
      reply = [...q];
      reply[0] = 0xa1;
    } else if (key === '1:19') {
      if (!this.ignoreWrite) this.data.competitive = q.slice(6, 8);
      reply = [...q];
      reply[0] = 0xa1;
    } else if (key === '1:10') {
      if (!this.ignoreWrite) this.data.ripple = q.slice(6, 8);
      reply = [...q];
      reply[0] = 0xa1;
    } else if (key === '0:25') {
      if (!this.ignoreWrite) this.data.wheel = q.slice(6, 10);
      reply = [...q];
      reply[0] = 0xa1;
    } else if (key === '1:1') {
      if (!this.ignoreWrite) this.data.table = q.slice(6, 8 + q[7] * 4);
      reply = [...q];
      reply[0] = 0xa1;
    } else if (key === '1:0') {
      if (!this.ignoreWrite) this.data.rate = q.slice(6, 8);
      reply = [...capture.frames.find(f => f.label === 'write-rate-500').responses[0]];
    } else if (['0:8', '1:8', '1:2', '1:9', '1:4', '1:20', '0:7'].includes(key)) {
      if (!this.ignoreWrite)
        this.data[
          {
            '0:8': 'debounce',
            '1:8': 'lod',
            '1:2': 'stage',
            '1:9': 'motionSync',
            '1:4': 'angleSnap',
            '1:20': 'angleTune',
            '0:7': 'sleep'
          }[key]
        ] = q.slice(6, 6 + q[3]);
      reply = [...q];
      reply[0] = 0xa1;
    } else {
      const mapping = {
        '1:143': 'sensor',
        '0:129': 'firmware',
        '0:133': 'profile',
        '1:129': 'table',
        '1:130': 'stage',
        '1:128': 'rate',
        '0:131': 'battery',
        '0:136': 'debounce',
        '1:136': 'lod',
        '1:137': 'motionSync',
        '1:132': 'angleSnap',
        '1:148': 'angleTune',
        '0:135': 'sleep',
        '2:129': 'dpiColors',
        '1:138': 'ripple',
        '1:147': 'competitive',
        '0:153': 'wheel'
      };
      assert.ok(mapping[key], `Unexpected command ${key}`);
      const payload =
        this.data[mapping[key]] ?? extendedCapture.baseline[mapping[key]] ?? basicDefaults[mapping[key]];
      reply = Array(64).fill(0);
      reply.splice(0, 6, 0xa1, 0, 2, payload.length, q[4], q[5]);
      reply.splice(6, payload.length, ...payload);
    }
    if (this.writeEvidence && q[5] < 128) {
      const actual = this.writeEvidence.frames.find(f => f.request.every((byte, index) => byte === q[index]));
      assert.ok(actual, 'Write must match an independently captured wired command');
      reply = [...actual.responses.at(-1)];
    }
    if (this.alterReply) reply = this.alterReply(reply, q);
    return new DataView(Uint8Array.from(reply).buffer);
  }
}
// koone-session.ts waits 20 to 100 ms after every command and pending poll,
// about 12 minutes over this file. These sessions wait 0 ms instead; the
// settle delay test at the end checks the production values.
const create = (d, opts = {}) => fastPause(createKooneSession(d, opts));

test('receiver and wired modes have distinct routes; unrelated interfaces stay outside', () => {
  const d = new Receiver();
  assert.equal(registry.matchRuntimeAdapter(d).adapterId, 'koone-receiver-config');
  const wired = new Receiver();
  wired.productId = 0x006a;
  const match = registry.matchRuntimeAdapter(wired);
  assert.equal(match.adapterId, 'koone-wired-config');
  assert.equal(match.connection, 'wired');
  assert.equal(match.writeMode, 'experimental-device');
  assert.equal(matchKooneAdapter(wired).target, 2);
  for (const mutate of [
    d => (d.productId = 0x001d),
    d => (d.collections[0].usage = 1),
    d => d.collections.push(channel())
  ]) {
    const other = new Receiver();
    mutate(other);
    assert.equal(matchKooneAdapter(other), null);
    assert.throws(() => create(other));
  }
  for (const mutate of [
    d => (d.collections[0].usage = 1),
    d => (d.collections[0].usagePage = 0xff00),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 63)
  ]) {
    const other = new Receiver();
    other.productId = 0x006a;
    mutate(other);
    assert.equal(registry.matchRuntimeAdapter(other), null);
    assert.throws(() => create(other));
  }
});

for (const productId of [0x006a, 0x006b])
  for (const sensor of [1, 2])
    test(`FIX-06 sensor ${sensor} capabilities on ${productId.toString(16)}`, async () => {
      const d = new Receiver();
      d.productId = productId;
      d.extendedReads = true;
      d.data.sensor = [sensor];
      const s = create(d);
      try {
        const state = await s.connect(),
          max = sensor === 1 ? 26000 : 30000;
        assert.equal(state.telemetry.kooneSensorModel, sensor);
        assert.equal(state.dpi.max, max);
        assert.deepEqual(state.liftOffDistance.options, sensor === 1 ? [1, 2] : [0.7, 1, 2]);
        assert.equal(
          state.buttonActions.parameters.find(row => row.actionId === 'dpi.lock').fields[0].max,
          max
        );
        assert.deepEqual(
          d.sends.find(q => q[5] === 0x8f),
          [0, 0, 2, 1, 1, 0x8f, ...Array(58).fill(0)]
        );
        const count = d.sends.length;
        await assert.rejects(s.setDpi(max + 50, { confirm: true }));
        await assert.rejects(s.setDpiStage(1, max + 50, { confirm: true }));
        await assert.rejects(s.setButtonParameters(4, 'dpi.lock', { dpi: max + 50 }, { confirm: true }));
        if (sensor === 1) await assert.rejects(s.setLiftOffDistance(0.7, { confirm: true }));
        assert.equal(d.sends.length, count);
        assert.equal(d.opened, true);
        assert.equal((await s.setDpi(max, { confirm: true })).state.dpi.current, max);
        if (sensor === 1)
          assert.equal((await s.setLiftOffDistance(2, { confirm: true })).state.liftOffDistance.current, 2);
        else
          assert.equal(
            (await s.setLiftOffDistance(0.7, { confirm: true })).state.liftOffDistance.current,
            0.7
          );
      } finally {
        await s.disconnect();
      }
    });

test('FIX-06 sensor capability changes stop pending DPI and DPI Lock writes before SET', async () => {
  for (const action of ['dpi', 'lock']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data.sensor = [2];
    const s = create(d);
    try {
      await s.connect();
      d.data.sensor = [1];
      await assert.rejects(
        action === 'dpi'
          ? s.setDpi(27000, { confirm: true })
          : s.setButtonParameters(4, 'dpi.lock', { dpi: 27000 }, { confirm: true }),
        /settings changed/
      );
      assert.ok(d.sends.every(q => q[5] >= 128));
    } finally {
      await s.disconnect();
    }
  }
});

test('FIX-06 sensor 1 retains existing high DPI as read-only telemetry', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data.sensor = [1];
  d.data.table[2] = 27000 >> 8;
  d.data.table[3] = 27000 & 255;
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.telemetry.dpiStages[0].x, 27000);
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.dpi, undefined);
    assert.equal(state.telemetry.kooneSensorModel, 1);
  } finally {
    await s.disconnect();
  }
});

test('wired profile 1 replays captured target-2 reads and enables only the verified variant', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(wiredCapture.baseline);
  const s = fastPause(registry.createMouseSession(d));
  d.receiveFeatureReport = async id => {
    assert.equal(id, 0);
    const sent = d.sends.at(-1),
      record = [
        ...wiredCapture.frames,
        ...performanceCapture.frames.filter(f => ['debounce-ms', 'lift-off-distance'].includes(f.label)),
        ...extendedReadCapture.frames,
        ...buttonCapture.frames
      ].find(f => f.request.every((byte, index) => byte === sent[index]));
    if (record) return new DataView(Uint8Array.from(record.responses.at(-1)).buffer);
    // Synthetic sensor fallback; this request was absent from the hardware capture.
    if (sent[4] === 1 && sent[5] === 0x8f) {
      const reply = Array(64).fill(0);
      reply.splice(0, 7, 0xa1, 0, 2, 1, 1, 0x8f, 0);
      return new DataView(Uint8Array.from(reply).buffer);
    }
    // These three reads were added from SHA-pinned official source after the
    // hardware capture. An unserviced A2 response must hide only the new group.
    if (['2:129', '1:138', '1:147', '0:153', '4:129'].includes(`${sent[4]}:${sent[5]}`)) {
      const unsupported = Array(64).fill(0);
      unsupported.splice(0, 7, 0xa2, 0, 2, sent[3], sent[4], sent[5], 1);
      return new DataView(Uint8Array.from(unsupported).buffer);
    }
    assert.fail('Wired command must exactly match a captured read or a source-only optional group');
  };
  try {
    const state = await s.connect();
    assert.equal(state.adapterId, 'koone-wired-config');
    assert.equal(state.model, 'CRDRAKO KO-ONE');
    assert.equal(state.telemetry.activeProfile, 1);
    assert.equal(state.telemetry.activeStage, 3);
    assert.equal(state.telemetry.dpiX, 1600);
    assert.equal(state.telemetry.pollingRateHz, 1000);
    assert.equal(state.hardwareVerified, true);
    assert.equal(state.writeMode, 'experimental-device');
    assert.equal(state.dpi.current, 1600);
    assert.equal(state.pollingRate.current, 1000);
    assert.deepEqual(state.debounce, { current: 5, min: 0, max: 8, step: 1 });
    assert.deepEqual(state.liftOffDistance, { current: 1, options: [0.7, 1, 2] });
    assert.deepEqual(state.activeDpiStage, { current: 3, options: [1, 2, 3, 4, 5] });
    assert.deepEqual(state.dpi.editableStages, [1, 2, 3, 4, 5]);
    assert.deepEqual(state.motionSync, { current: false });
    assert.deepEqual(state.angleSnapping, { current: false });
    assert.deepEqual(state.angleTuning, { current: 0, min: -30, max: 30, step: 1 });
    assert.deepEqual(state.sleepTimeout, { current: 5, min: 1, max: 30, step: 1 });
    assert.equal(state.telemetry.sleepTimeoutSeconds, 300);
    assert.ok(d.sends.every(q => q[5] >= 128));
    assert.equal((await s.read()).telemetry.dpiX, 1600);
  } finally {
    await s.disconnect();
  }
});

test('wired DPI and polling writes replay their own ACKs and preserve the captured baseline', async () => {
  assert.equal(wiredWriteCapture.usb, '373e:006a');
  assert.ok(Object.values(wiredWriteCapture.checks).every(Boolean));
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(wiredWriteCapture.baseline);
  d.writeEvidence = wiredWriteCapture;
  const s = create(d);
  try {
    await s.connect();
    assert.equal((await s.setDpi(1700, { confirm: true })).state.dpi.current, 1700);
    assert.equal((await s.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
    assert.equal((await s.setPollingRate(500, { confirm: true })).state.pollingRate.current, 500);
    assert.equal((await s.setPollingRate(1000, { confirm: true })).state.pollingRate.current, 1000);
    assert.deepEqual(d.data, wiredWriteCapture.baseline);
    const writes = d.sends.filter(q => q[5] < 128);
    assert.equal(writes.length, 4);
    assert.ok(writes.every(q => q[2] === 2));
  } finally {
    await s.disconnect();
  }
});

test('wired mode cannot accept the receiver-only polling notification as a write ACK', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(wiredWriteCapture.baseline);
  const s = create(d);
  try {
    await s.connect();
    await assert.rejects(s.setPollingRate(500, { confirm: true }), /write response/);
    assert.equal(d.sends.filter(q => q[5] === 0).length, 1);
  } finally {
    await s.disconnect();
  }
});

test('wired legacy profile 0 preserves R11 active-stage indexing and stays read-only', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data.profile = [0];
  d.data.stage = [1, 2];
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.telemetry.activeStage, 3);
    assert.equal(state.telemetry.activeProfile, 0);
    assert.equal(state.writeMode, 'read-only');
  } finally {
    await s.disconnect();
  }
});

test('a session cannot inherit another USB connection identity or accept the wrong target', async () => {
  for (const fault of ['identity', 'target']) {
    const d = new Receiver();
    d.productId = 0x006a;
    const s = create(d);
    try {
      await s.connect();
      const sends = d.sends.length;
      if (fault === 'identity') {
        d.productId = 0x006b;
        await assert.rejects(s.read(), { code: 'identity-changed' });
        assert.equal(d.sends.length, sends);
      } else {
        d.alterReply = r => {
          r[2] = 0;
          return r;
        };
        await assert.rejects(s.read(), /target or command mismatch/);
      }
    } finally {
      await s.disconnect();
    }
  }
});

test('DPI table matches real transmitted bytes; webpage session preserves other stages and restores', async () => {
  const d = new Receiver(),
    s = create(d);
  try {
    const before = await s.connect();
    const expected = structuredClone(before.telemetry.dpiStages);
    expected[2] = { x: 1700, y: 1700 };
    assert.deepEqual(
      [...encodeKooneDpiTable(expected)],
      capture.frames.find(f => f.label === 'write-dpi-1700').request
    );
    assert.equal((await s.setDpi(1700, { confirm: true })).state.dpi.current, 1700);
    assert.deepEqual(
      d.data.table,
      capture.frames.find(f => f.label === 'verify-dpi-1700').responses[0].slice(6, 28)
    );
    assert.equal((await s.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
    assert.deepEqual(d.data.table, baseline.table);
  } finally {
    await s.disconnect();
  }
});

test('polling notification is accepted only with an independent successful readback', async () => {
  const d = new Receiver(),
    s = create(d);
  try {
    await s.connect();
    assert.equal((await s.setPollingRate(500, { confirm: true })).state.pollingRate.current, 500);
    assert.equal((await s.setPollingRate(1000, { confirm: true })).state.pollingRate.current, 1000);
    assert.deepEqual(d.data.table, baseline.table);
    assert.deepEqual(d.data.stage, baseline.stage);
  } finally {
    await s.disconnect();
  }
  const ignored = new Receiver(),
    other = create(ignored);
  await other.connect();
  ignored.ignoreWrite = true;
  await assert.rejects(other.setPollingRate(500, { confirm: true }), /readback did not match/);
  await other.disconnect();
});

// Regression: the gate used to require the firmware payload to equal one exact
// build, so every other firmware — newer ones included — was demoted to
// read-only across DPI, polling rate and the whole performance block. The
// official configurator has no firmware gate; capabilities come from the model
// table. Only the trailing model id may gate writes.
test('a newer firmware on the same model keeps writes enabled', async () => {
  for (const productId of [0x006a, 0x006b]) {
    const d = new Receiver();
    d.productId = productId;
    d.data.firmware[3] = 15;
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.telemetry.firmware, '1.7.1.15');
      assert.equal(state.hardwareVerified, true);
      assert.equal(state.writeMode, 'experimental-device');
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.activeDpiStage.current, 3);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal((await s.setDpi(1700, { confirm: true })).state.dpi.current, 1700);
    } finally {
      await s.disconnect();
    }
  }
});

test('legacy profile 0 and a different model id cannot enable writes', async () => {
  for (const [productId, variant] of [
    [0x006a, 'legacy'],
    [0x006a, 'model-id'],
    [0x006b, 'legacy'],
    [0x006b, 'model-id']
  ]) {
    const d = new Receiver();
    d.productId = productId;
    if (variant === 'legacy') {
      d.data.profile = [0];
      d.data.stage = [1, 2];
    } else d.data.firmware[5] = 107;
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.writeMode, 'read-only');
      assert.equal(state.dpi, undefined);
      assert.equal(state.activeDpiStage, undefined);
      if (variant === 'legacy') assert.equal(state.telemetry.activeStage, 3);
      await assert.rejects(s.setDpi(1700, { confirm: true }), { code: 'read-only' });
      await assert.rejects(s.setDpiStage(1, 450, { confirm: true }), { code: 'read-only' });
      await assert.rejects(s.setActiveDpiStage(4, { confirm: true }), { code: 'read-only' });
      assert.ok(d.sends.every(q => q[5] >= 128));
    } finally {
      await s.disconnect();
    }
  }
});

test('invalid values and missing consent never send a command', async () => {
  const d = new Receiver(),
    s = create(d);
  try {
    for (const value of [0, 49, 51, 30050, NaN])
      await assert.rejects(s.setDpi(value, { confirm: true }), /Invalid/);
    await assert.rejects(s.setDpi(1700), { code: 'consent-required' });
    await assert.rejects(s.setPollingRate(300, { confirm: true }), /Invalid/);
    assert.equal(d.sends.length, 0);
  } finally {
    await s.disconnect();
  }
});

test('failed competing open cannot close the active owner; cancellation prevents later sends', async () => {
  const d = new Receiver(),
    s = create(d);
  await s.connect();
  const other = create(d);
  await assert.rejects(other.connect(), /already open/);
  await other.disconnect();
  assert.equal(d.opened, true);
  assert.equal(d.closes, 0);
  s.cancel();
  await s.disconnect();
  const count = d.sends.length;
  await assert.rejects(s.read());
  assert.equal(d.sends.length, count);
  assert.equal(d.closes, 1);
});

test('wired performance edits replay captured ACKs and restore every setting', async () => {
  assert.ok(Object.values(performanceCapture.checks).every(Boolean));
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(performanceCapture.baseline);
  d.writeEvidence = performanceCapture;
  const s = create(d);
  try {
    await s.connect();
    assert.equal((await s.setDebounce(7, { confirm: true })).state.debounce.current, 7);
    assert.equal((await s.setDebounce(5, { confirm: true })).state.debounce.current, 5);
    assert.equal((await s.setLiftOffDistance(2, { confirm: true })).state.liftOffDistance.current, 2);
    assert.equal((await s.setLiftOffDistance(1, { confirm: true })).state.liftOffDistance.current, 1);
    const switched = (await s.setActiveDpiStage(4, { confirm: true })).state;
    assert.equal(switched.activeDpiStage.current, 4);
    assert.equal(switched.dpi.current, 3200);
    assert.equal((await s.setActiveDpiStage(3, { confirm: true })).state.dpi.current, 1600);
    assert.deepEqual(d.data, performanceCapture.baseline);
    assert.equal(d.sends.filter(q => q[5] < 128).length, 6);
  } finally {
    await s.disconnect();
  }
});

test('inactive stage writes use captured whole-table frames without switching the active stage', async () => {
  assert.ok(Object.values(inactiveCapture.checks).every(Boolean));
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(inactiveCapture.baseline);
  d.writeEvidence = inactiveCapture;
  const s = create(d);
  try {
    await s.connect();
    const changed = (await s.setDpiStage(1, 450, { confirm: true })).state;
    assert.equal(changed.telemetry.dpiStages[0].x, 450);
    assert.equal(changed.activeDpiStage.current, 3);
    assert.equal(changed.dpi.current, 1600);
    await s.setDpiStage(1, 400, { confirm: true });
    assert.deepEqual(d.data, inactiveCapture.baseline);
    const writes = d.sends.filter(q => q[5] < 128);
    assert.equal(writes.length, 2);
    assert.ok(writes.every(q => q[4] === 1 && q[5] === 1));
  } finally {
    await s.disconnect();
  }
});

test('receiver exposes all read DPI slots and applies inactive first/last slots with exact independent whole-table vectors', async () => {
  assert.equal(receiverStages.usb, '373e:006b');
  assert.equal(receiverStages.physicalHidAccess, false);
  const d = new Receiver();
  d.data = structuredClone(receiverStages.baseline);
  const original = structuredClone(d.data),
    s = create(d);
  try {
    const before = await s.connect();
    assert.deepEqual(before.dpi.editableStages, [1, 2, 3, 4, 5]);
    assert.deepEqual(before.activeDpiStage, { current: 2, options: [1, 2, 3, 4, 5] });
    assert.equal(before.telemetry.activeStage, 2);
    assert.equal(before.dpi.current, 800);
    const expected = structuredClone(before.telemetry.dpiStages);
    for (const vector of receiverStages.vectors) {
      expected[vector.stage - 1] = { x: vector.value, y: vector.value };
      const after = (await s.setDpiStage(vector.stage, vector.value, { confirm: true })).state;
      assert.deepEqual(after.telemetry.dpiStages, expected);
      assert.equal(after.telemetry.activeStage, 2);
      assert.equal(after.dpi.current, 800);
      assert.equal(after.telemetry.dpiY, 800);
      assert.equal(after.telemetry.activeProfile, before.telemetry.activeProfile);
      assert.equal(after.pollingRate.current, before.pollingRate.current);
      assert.equal(
        Buffer.from(d.sends.filter(q => q[5] < 128).at(-1)).toString('hex'),
        vector.expectedRequestHex
      );
      assert.deepEqual({ ...d.data, table: original.table }, original);
    }
    const writes = d.sends.filter(q => q[5] < 128);
    assert.equal(writes.length, 2);
    assert.ok(writes.every(q => q[4] === 1 && q[5] === 1));
    await s.setDpiStage(1, 450, { confirm: true });
    assert.equal(d.sends.filter(q => q[5] < 128).length, 2, 'An already stored slot value requires no SET');
  } finally {
    await s.disconnect();
  }
});

test('receiver selects stored DPI slots without changing their values using independent source-defined SET vectors', async () => {
  const d = new Receiver();
  d.data = structuredClone(receiverStages.baseline);
  const original = structuredClone(d.data),
    s = create(d);
  // Official setActiveDPI: 64 bytes, target 2, length 2, page 1, command 2,
  // profile 1, one-based stage at byte 7. These vectors do not call an encoder.
  const vectors = [
    { stage: 1, header: '0000020201020101', x: 400, y: 400 },
    { stage: 5, header: '0000020201020105', x: 6400, y: 6400 },
    { stage: 3, header: '0000020201020103', x: 1600, y: 1650 },
    { stage: 2, header: '0000020201020102', x: 800, y: 800 }
  ];
  try {
    const before = await s.connect();
    for (const vector of vectors) {
      const after = (await s.setActiveDpiStage(vector.stage, { confirm: true })).state;
      assert.deepEqual(after.activeDpiStage, { current: vector.stage, options: [1, 2, 3, 4, 5] });
      assert.equal(after.telemetry.activeStage, vector.stage);
      assert.equal(after.dpi.current, vector.x);
      assert.equal(after.telemetry.dpiX, vector.x);
      assert.equal(after.telemetry.dpiY, vector.y);
      assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
      assert.deepEqual({ ...d.data, stage: original.stage }, original);
      assert.equal(
        Buffer.from(d.sends.filter(q => q[5] < 128).at(-1)).toString('hex'),
        vector.header + '00'.repeat(56)
      );
    }
    assert.deepEqual(d.data, original);
    const writes = d.sends.filter(q => q[5] < 128);
    assert.equal(writes.length, 4);
    assert.ok(
      writes.every(q => q[4] === 1 && q[5] === 2),
      'Selecting a slot must never send the DPI table SET'
    );
    const reads = d.sends.length;
    await s.setActiveDpiStage(2, { confirm: true });
    assert.ok(d.sends.length > reads, 'An already active slot is still checked against a fresh snapshot');
    assert.equal(d.sends.filter(q => q[5] < 128).length, 4, 'An already active slot requires no SET');
  } finally {
    await s.disconnect();
  }
});

test('receiver stage selection rejects stale stage, profile, table, rate, and firmware before SET', async () => {
  for (const fault of ['stage', 'profile', 'table', 'rate', 'model-id']) {
    const d = new Receiver();
    d.data = structuredClone(receiverStages.baseline);
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'table') d.data.table[3] = 194;
      else if (fault === 'model-id') d.data.firmware[5] = 107;
      else d.data[fault] = fault === 'stage' ? [1, 3] : fault === 'profile' ? [0] : [1, 2];
      await assert.rejects(s.setActiveDpiStage(5, { confirm: true }), /changed/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('receiver stage selection needs exact ACK and full independent readback after a single SET', async () => {
  for (const fault of ['ignored', 'table', 'rate', 'profile', 'stage', 'model-id', 'ack']) {
    const d = new Receiver();
    d.data = structuredClone(receiverStages.baseline);
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'ignored') d.ignoreWrite = true;
      else
        d.alterReply = (reply, q) => {
          if (q[4] === 1 && q[5] === 2) {
            if (fault === 'table') d.data.table[13] = 164;
            else if (fault === 'rate') d.data.rate = [1, 2];
            else if (fault === 'profile') d.data.profile = [0];
            else if (fault === 'stage') d.data.stage = [1, 4];
            else if (fault === 'model-id') d.data.firmware[5] = 107;
            else reply[7] = 4;
          }
          return reply;
        };
      await assert.rejects(
        s.setActiveDpiStage(5, { confirm: true }),
        fault === 'ack'
          ? /write response/
          : fault === 'profile'
            ? /Invalid active CompX DPI stage/
            : /readback did not match/
      );
      assert.equal(d.sends.filter(q => q[5] < 128).length, 1);
      const sent = d.sends.length;
      await assert.rejects(s.read());
      assert.equal(d.sends.length, sent);
    } finally {
      await s.disconnect();
    }
  }
});

test('LOD 0.7 mm matches actual browser write/ACK bytes and preserves fractional readback', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(performanceCapture.baseline);
  d.writeEvidence = {
    frames: browserCapture.frames.flatMap((frame, index) =>
      frame.operation === 'sendFeatureReport'
        ? [
            {
              request: [...Buffer.from(frame.hex, 'hex')],
              responses: [[...Buffer.from(browserCapture.frames[index + 1].hex, 'hex')]]
            }
          ]
        : []
    )
  };
  const s = create(d);
  try {
    await s.connect();
    assert.equal((await s.setLiftOffDistance(0.7, { confirm: true })).state.liftOffDistance.current, 0.7);
    assert.deepEqual(d.sends.find(q => q[5] === 8).slice(0, 8), [0, 0, 2, 2, 1, 8, 1, 0x87]);
    await s.setLiftOffDistance(1, { confirm: true });
  } finally {
    await s.disconnect();
  }
});

test('unsupported capabilities and invalid values have zero I/O and keep the session usable', async () => {
  for (const productId of [0x006a, 0x006b]) {
    const d = new Receiver();
    d.productId = productId;
    const s = create(d);
    try {
      const state = await s.connect(),
        count = d.sends.length;
      for (const invoke of [
        () => s.setActiveDpiStage(6, { confirm: true }),
        () => s.setActiveDpiStage(1.5, { confirm: true }),
        () => s.setActiveDpiStage(0, { confirm: true }),
        () => s.setActiveDpiStage(NaN, { confirm: true }),
        () => s.setActiveDpiStage(4),
        () => s.setDebounce(9, { confirm: true }),
        () => s.setLiftOffDistance(0.8, { confirm: true }),
        () => s.setDpiStage(0, 450, { confirm: true }),
        () => s.setDpiStage(6, 450, { confirm: true }),
        () => s.setDpiStage(1, 451, { confirm: true }),
        () => s.setDpiStage(1, 450),
        () => s.setDebounce(5)
      ])
        await assert.rejects(invoke());
      if (productId === 0x006b) {
        assert.deepEqual(state.activeDpiStage, { current: 3, options: [1, 2, 3, 4, 5] });
        assert.equal(state.debounce, undefined);
        assert.equal(state.liftOffDistance, undefined);
        assert.deepEqual(state.dpi.editableStages, [1, 2, 3, 4, 5]);
        for (const invoke of [
          () => s.setLiftOffDistance(2, { confirm: true }),
          () => s.setDebounce(7, { confirm: true })
        ])
          await assert.rejects(invoke());
      }
      assert.equal(d.sends.length, count);
      assert.equal(d.opened, true);
      await s.read();
    } finally {
      await s.disconnect();
    }
  }
});

test('identical settings are read again but never written', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  const s = create(d);
  try {
    await s.connect();
    await s.setDebounce(5, { confirm: true });
    await s.setLiftOffDistance(1, { confirm: true });
    await s.setActiveDpiStage(3, { confirm: true });
    await s.setDpiStage(1, 400, { confirm: true });
    assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
  } finally {
    await s.disconnect();
  }
});

test('late profile or stage changes and stale performance settings prevent a write', async () => {
  for (const fault of ['profile', 'stage', 'debounce', 'table']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data = structuredClone(performanceCapture.baseline);
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'debounce') d.data.debounce = [1, 6];
      else
        d.alterReply = (reply, q) => {
          if (q[4] === 1 && q[5] === 0x88) {
            if (fault === 'table') d.data.table[3] = 194;
            else d.data[fault] = fault === 'profile' ? [0] : [1, 4];
          }
          return reply;
        };
      await assert.rejects(s.setDpi(1700, { confirm: true }), /changed/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('out-of-range values in any existing DPI stage cannot unlock whole-table writes', async () => {
  for (const value of [75, 65535]) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data.table[2] = value >> 8;
    d.data.table[3] = value & 255;
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.writeMode, 'read-only');
      assert.equal(state.dpi, undefined);
      assert.equal(state.debounce, undefined);
      const count = d.sends.length;
      await assert.rejects(s.setDpi(1700, { confirm: true }));
      assert.equal(d.sends.length, count);
    } finally {
      await s.disconnect();
    }
  }
});

test('performance queries reject wrong page, index, size, and status before publishing state', async () => {
  for (const fault of ['page', 'index', 'size', 'status']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.alterReply = (reply, q) => {
      if (q[5] !== 0x88) return reply;
      if (fault === 'page') reply[4] ^= 1;
      else if (fault === 'index') reply[6] = 0;
      else if (fault === 'size') reply.pop();
      else reply[0] = 0xa2;
      return reply;
    };
    const s = create(d);
    try {
      await assert.rejects(s.connect(), /performance/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

// Valid replies with unfamiliar setting values must not discard the whole device.
for (const [field, kind, payload, setter, value] of [
  ['debounce', 'debounce', [1, 9], 'setDebounce', 4],
  ['lod', 'liftOffDistance', [1, 3], 'setLiftOffDistance', 1],
  ['motionSync', 'motionSync', [1, 2], 'setMotionSync', true],
  ['angleSnap', 'angleSnapping', [1, 2], 'setAngleSnapping', true],
  ['angleTune', 'angleTuning', [1, 31], 'setAngleTuning', 0],
  ['angleTune', 'angleTuning', [1, 225], 'setAngleTuning', 0],
  ['sleep', 'sleepTimeout', [1, 0, 59], 'setSleepTimeout', 5]
])
  test(`FIX-05 wired unknown ${field} ${payload.join(',')} preserves the snapshot and raw value`, async () => {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data[field] = payload;
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state[kind], undefined);
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(state.writeMode, 'experimental-device');
      assert.equal(d.opened, true);
      if (kind !== 'debounce') assert.equal(state.debounce.current, 5);
      if (kind !== 'motionSync') assert.equal(state.motionSync.current, false);
      if (kind === 'sleepTimeout') assert.equal(state.telemetry.sleepTimeoutSeconds, 59);
      assert.deepEqual(state.telemetry.koonePerformanceReads[kind], {
        status: 0xa1,
        declaredLength: payload.length,
        payload
      });
      assert.ok(
        state.featureIssues.some(
          issue => issue.message.includes(kind) && issue.message.includes(payload.join(','))
        )
      );
      const sends = d.sends.length;
      await assert.rejects(s[setter](value, { confirm: true }), { code: 'unavailable' });
      assert.equal(d.sends.length, sends);
      assert.ok(d.sends.every(q => q[5] >= 128));
      if (kind === 'debounce') {
        const after = (await s.setMotionSync(true, { confirm: true })).state;
        assert.equal(after.motionSync.current, true);
        assert.equal(after.debounce, undefined);
        assert.deepEqual(after.telemetry.koonePerformanceReads.debounce.payload, payload);
        assert.equal(d.sends.filter(q => q[5] < 128).length, 1);
      }
    } finally {
      await s.disconnect();
    }
  });

test('FIX-05 wired changes to an unknown raw value stop unrelated edits before SET', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data.debounce = [1, 9];
  const s = create(d);
  try {
    await s.connect();
    d.data.debounce = [1, 10];
    await assert.rejects(s.setDpi(1700, { confirm: true }), /settings changed/);
    assert.ok(d.sends.every(q => q[5] >= 128));
  } finally {
    await s.disconnect();
  }
});

test('performance write ACK mismatch or unrelated-setting drift stops after one write', async () => {
  for (const fault of ['ack', 'readback', 'unrelated']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data = structuredClone(performanceCapture.baseline);
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'readback') d.ignoreWrite = true;
      else
        d.alterReply = (reply, q) => {
          if (q[4] === 0 && q[5] === 8) {
            if (fault === 'ack') reply[6] = 0;
            else d.data.lod = [1, 2];
          }
          return reply;
        };
      await assert.rejects(
        s.setDebounce(7, { confirm: true }),
        fault === 'ack' ? /write response/ : /readback/
      );
      assert.equal(d.sends.filter(q => q[5] < 128).length, 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('extended settings replay all eight real write ACKs and preserve the complete baseline', async () => {
  assert.equal(Object.keys(extendedCapture.checks).length, 109);
  assert.ok(Object.values(extendedCapture.checks).every(Boolean));
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(extendedCapture.baseline);
  d.writeEvidence = extendedCapture;
  const s = create(d);
  try {
    await s.connect();
    assert.equal((await s.setMotionSync(true, { confirm: true })).state.motionSync.current, true);
    assert.equal((await s.setMotionSync(false, { confirm: true })).state.motionSync.current, false);
    assert.equal((await s.setAngleSnapping(true, { confirm: true })).state.angleSnapping.current, true);
    assert.equal((await s.setAngleSnapping(false, { confirm: true })).state.angleSnapping.current, false);
    assert.equal((await s.setAngleTuning(5, { confirm: true })).state.angleTuning.current, 5);
    assert.equal((await s.setAngleTuning(0, { confirm: true })).state.angleTuning.current, 0);
    const sleep = (await s.setSleepTimeout(6, { confirm: true })).state;
    assert.equal(sleep.sleepTimeout.current, 6);
    assert.equal(sleep.telemetry.sleepTimeoutSeconds, 360);
    assert.equal((await s.setSleepTimeout(5, { confirm: true })).state.sleepTimeout.current, 5);
    assert.deepEqual(d.data, extendedCapture.baseline);
    assert.equal(d.sends.filter(q => q[5] < 128).length, 8);
  } finally {
    await s.disconnect();
  }
});

test('extended invalid values, unserviced receiver reads, and missing consent have no I/O', async () => {
  for (const productId of [0x006a, 0x006b]) {
    const d = new Receiver();
    d.productId = productId;
    const s = create(d);
    try {
      const state = await s.connect(),
        count = d.sends.length;
      const invalid = [
        () => s.setMotionSync(1, { confirm: true }),
        () => s.setAngleSnapping('false', { confirm: true }),
        () => s.setAngleTuning(-31, { confirm: true }),
        () => s.setAngleTuning(0.5, { confirm: true }),
        () => s.setSleepTimeout(0, { confirm: true }),
        () => s.setSleepTimeout(31, { confirm: true }),
        () => s.setSleepTimeout(null, { confirm: true }),
        () => s.setMotionSync(false)
      ];
      if (productId === 0x006b) {
        for (const key of ['motionSync', 'angleSnapping', 'angleTuning', 'sleepTimeout'])
          assert.equal(state[key], undefined);
        invalid.push(
          () => s.setMotionSync(true, { confirm: true }),
          () => s.setAngleSnapping(true, { confirm: true }),
          () => s.setAngleTuning(5, { confirm: true }),
          () => s.setSleepTimeout(6, { confirm: true })
        );
      }
      for (const invoke of invalid) await assert.rejects(invoke());
      assert.equal(d.sends.length, count);
      assert.equal(d.opened, true);
      await s.read();
    } finally {
      await s.disconnect();
    }
  }
});

test('sleep disabled sentinels remain read-only and never become guessed write values', async () => {
  for (const sentinel of [0, 0xff00, 0xffff]) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data.sleep = [1, sentinel >> 8, sentinel & 255];
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.telemetry.sleepTimeoutSeconds, null);
      assert.equal(state.sleepTimeout, undefined);
      const count = d.sends.length;
      await assert.rejects(s.setSleepTimeout(5, { confirm: true }), { code: 'unavailable' });
      assert.equal(d.sends.length, count);
      await s.read();
    } finally {
      await s.disconnect();
    }
  }
});

test('angle encoding handles negative values, and unchanged false/zero settings do not write', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(extendedCapture.baseline);
  const s = create(d);
  try {
    await s.connect();
    await s.setMotionSync(false, { confirm: true });
    await s.setAngleSnapping(false, { confirm: true });
    await s.setAngleTuning(0, { confirm: true });
    await s.setSleepTimeout(5, { confirm: true });
    assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    assert.equal((await s.setAngleTuning(-5, { confirm: true })).state.angleTuning.current, -5);
    assert.equal(d.sends.find(q => q[5] === 0x14)[7], 251);
    await s.setAngleTuning(0, { confirm: true });
  } finally {
    await s.disconnect();
  }
});

test('extended length and profile violations cannot publish writable settings', async () => {
  for (const [field, payload] of [
    ['sleep', [1, 1]],
    ['sleep', [0, 1, 44]]
  ]) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data[field] = payload;
    const s = create(d);
    try {
      await assert.rejects(s.connect(), /performance/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('basic buttons replay captured reads and write ACKs, restore, and retain a left action', async () => {
  assert.equal(buttonCapture.usb, '373e:006a');
  assert.ok(Object.values(buttonCapture.checks).every(Boolean));
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  d.writeEvidence = buttonCapture;
  const s = create(d);
  try {
    const before = await s.connect();
    assert.deepEqual(
      before.buttonMappings.buttons.map(row => row.current),
      [1, 2, 3, 4, 5]
    );
    assert.deepEqual(before.buttonMappings.buttons[0].options, [1]);
    assert.equal(
      (await s.setButtonMapping(4, 5, { confirm: true })).state.buttonMappings.buttons[3].current,
      5
    );
    assert.equal(
      (await s.setButtonMapping(4, 4, { confirm: true })).state.buttonMappings.buttons[3].current,
      4
    );
    assert.deepEqual(d.data, buttonCapture.baseline);
    await s.setButtonMapping(4, 4, { confirm: true });
    assert.equal(d.sends.filter(q => q[5] < 128).length, 2);
  } finally {
    await s.disconnect();
  }
});

test('button scope, consent, last left action, and invalid arguments reject with zero I/O', async () => {
  for (const productId of [0x006a, 0x006b]) {
    const d = new Receiver();
    d.productId = productId;
    const s = create(d);
    try {
      await s.connect();
      const count = d.sends.length;
      for (const [button, action, consent] of [
        [0, 1, true],
        [6, 1, true],
        [1.5, 1, true],
        [4, 0, true],
        [4, 6, true],
        [4, NaN, true],
        [4, 5, false],
        [1, 2, true]
      ])
        await assert.rejects(s.setButtonMapping(button, action, consent ? { confirm: true } : undefined));
      if (productId === 0x006b) await assert.rejects(s.setButtonMapping(4, 5, { confirm: true }));
      assert.equal(d.sends.length, count);
      assert.equal(d.opened, true);
    } finally {
      await s.disconnect();
    }
  }
});

test('unknown button actions remain in telemetry but cannot be edited or erase basic DPI', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  d.data.buttons[4][3] = 9;
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.telemetry.buttonAssignments[3].type, 9);
    assert.equal(state.buttonMappings.buttons.length, 4);
    assert.equal(state.dpi.current, 1600);
    const count = d.sends.length;
    await assert.rejects(s.setButtonMapping(4, 5, { confirm: true }), { code: 'unavailable' });
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});

test('button reads reject wrong identity, size, length, padding and status', async () => {
  for (const fault of ['id', 'profile', 'page', 'size', 'length', 'padding', 'status']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.alterReply = (r, q) => {
      if (q[4] !== 3) return r;
      if (fault === 'id') r[7] = 2;
      else if (fault === 'profile') r[6] = 0;
      else if (fault === 'page') r[4] = 0;
      else if (fault === 'size') r.pop();
      else if (fault === 'length') r[10] = 11;
      else if (fault === 'padding') r[63] = 1;
      else r[0] = 0xa2;
      return r;
    };
    const s = create(d);
    try {
      await assert.rejects(s.connect(), /button/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('button changes invalidate stale writes and unrelated button drift fails readback', async () => {
  for (const fault of ['stale', 'ack', 'unrelated', 'ignored', 'dpi-stale']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data = structuredClone(buttonCapture.baseline);
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'stale' || fault === 'dpi-stale') d.data.buttons[5][5] = 3;
      else if (fault === 'ignored') d.ignoreWrite = true;
      else
        d.alterReply = (r, q) => {
          if (q[4] === 3 && q[5] === 0) {
            if (fault === 'ack') r[7] = 3;
            else d.data.buttons[5][5] = 3;
          }
          return r;
        };
      await assert.rejects(
        fault === 'dpi-stale'
          ? s.setDpi(1700, { confirm: true })
          : s.setButtonMapping(4, 5, { confirm: true }),
        fault === 'stale' || fault === 'dpi-stale'
          ? /settings changed/
          : fault === 'ack'
            ? /write response/
            : /readback/
      );
      assert.equal(
        d.sends.filter(q => q[5] < 128).length,
        fault === 'stale' || fault === 'dpi-stale' ? 0 : 1
      );
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('left action can move only after another basic button already preserves it', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  const s = create(d);
  try {
    await s.connect();
    const duplicated = (await s.setButtonMapping(4, 1, { confirm: true })).state;
    assert.deepEqual(duplicated.buttonMappings.buttons[0].options, [1, 2, 3, 4, 5]);
    const moved = (await s.setButtonMapping(1, 2, { confirm: true })).state;
    assert.deepEqual(moved.buttonMappings.buttons[3].options, [1]);
    const count = d.sends.length;
    await assert.rejects(s.setButtonMapping(4, 5, { confirm: true }), { code: 'unavailable' });
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});

test('no known left action permits only a basic-button repair or a no-op', async () => {
  for (const variant of ['basic', 'unknown']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data = structuredClone(buttonCapture.baseline);
    if (variant === 'basic') d.data.buttons[1][5] = 2;
    else d.data.buttons[1][3] = 9;
    const s = create(d);
    try {
      const before = await s.connect();
      assert.deepEqual(before.buttonMappings.buttons.find(row => row.id === 4).options, [4, 1]);
      if (variant === 'unknown')
        assert.equal(
          before.buttonMappings.buttons.some(row => row.id === 1),
          false
        );
      const count = d.sends.length;
      await assert.rejects(s.setButtonMapping(4, 5, { confirm: true }), { code: 'unavailable' });
      if (variant === 'unknown')
        await assert.rejects(s.setButtonMapping(1, 1, { confirm: true }), { code: 'unavailable' });
      assert.equal(d.sends.length, count);
      await s.setButtonMapping(4, 4, { confirm: true });
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
      const repaired = (await s.setButtonMapping(4, 1, { confirm: true })).state;
      assert.equal(repaired.buttonMappings.buttons.find(row => row.id === 4).current, 1);
      assert.deepEqual(repaired.buttonMappings.buttons.find(row => row.id === 4).options, [1]);
      assert.deepEqual(repaired.buttonMappings.buttons.find(row => row.id === 5).options, [1, 2, 3, 4, 5]);
      assert.deepEqual(
        d.data.buttons[1],
        variant === 'basic'
          ? [1, 1, 0, 1, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]
          : [1, 1, 0, 9, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      );
      assert.equal(d.sends.filter(q => q[5] < 128).length, 1);
    } finally {
      await s.disconnect();
    }
  }
});

test('wired source-defined DPI colors, ripple, competitive mode, and wheel scroll use exact frames and full readback', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  const s = create(d);
  try {
    const before = await s.connect();
    assert.deepEqual(before.dpiColors.colors, [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
      { r: 0, g: 0, b: 255 },
      { r: 255, g: 255, b: 0 },
      { r: 255, g: 0, b: 255 },
      { r: 0, g: 255, b: 255 }
    ]);
    assert.deepEqual(
      before.settingGroups.map(group => group.id),
      ['rippleControl', 'competitiveMode', 'wheelScroll']
    );
    assert.deepEqual(
      before.settingGroups.find(group => group.id === 'wheelScroll').fields.map(field => field.options),
      [
        [0, 2, 3, 1],
        [100, 200, 300, 400, 500, 1000]
      ]
    );
    assert.deepEqual(
      d.sends.find(q => q[4] === 2 && q[5] === 0x81).slice(0, 8),
      [0, 0, 2, 19, 2, 0x81, 1, 0]
    );
    assert.deepEqual(d.sends.find(q => q[4] === 1 && q[5] === 0x8a).slice(0, 8), [0, 0, 2, 2, 1, 0x8a, 1, 0]);
    assert.deepEqual(d.sends.find(q => q[4] === 1 && q[5] === 0x93).slice(0, 8), [0, 0, 2, 2, 1, 0x93, 1, 0]);
    assert.deepEqual(d.sends.find(q => q[4] === 0 && q[5] === 0x99).slice(0, 7), [0, 0, 2, 4, 0, 0x99, 1]);

    assert.deepEqual(
      (await s.setDpiColor(3, { r: 12, g: 34, b: 56 }, { confirm: true })).state.dpiColors.colors[2],
      { r: 12, g: 34, b: 56 }
    );
    const colorWrite = d.sends.find(q => q[4] === 2 && q[5] === 1);
    assert.deepEqual(
      colorWrite.slice(0, 25),
      [0, 0, 2, 19, 2, 1, 1, 255, 0, 0, 0, 255, 0, 12, 34, 56, 255, 255, 0, 255, 0, 255, 0, 255, 255]
    );
    await s.setDpiColor(3, { r: 0, g: 0, b: 255 }, { confirm: true });

    let changed = (await s.setSettingGroup('rippleControl', { enabled: 1 }, { confirm: true })).state;
    assert.equal(changed.settingGroups.find(group => group.id === 'rippleControl').fields[0].current, 1);
    assert.deepEqual(d.sends.find(q => q[4] === 1 && q[5] === 0x0a).slice(0, 8), [0, 0, 2, 2, 1, 0x0a, 1, 1]);
    await s.setSettingGroup('rippleControl', { enabled: 0 }, { confirm: true });

    changed = (await s.setSettingGroup('competitiveMode', { enabled: 1 }, { confirm: true })).state;
    assert.equal(changed.settingGroups.find(group => group.id === 'competitiveMode').fields[0].current, 1);
    assert.deepEqual(d.sends.find(q => q[4] === 1 && q[5] === 0x13).slice(0, 8), [0, 0, 2, 2, 1, 0x13, 1, 1]);
    await s.setSettingGroup('competitiveMode', { enabled: 0 }, { confirm: true });

    changed = (await s.setSettingGroup('wheelScroll', { roller: 3, windowTime: 500 }, { confirm: true }))
      .state;
    assert.deepEqual(
      changed.settingGroups.find(group => group.id === 'wheelScroll').fields.map(field => field.current),
      [3, 500]
    );
    assert.deepEqual(
      d.sends.find(q => q[4] === 0 && q[5] === 0x19).slice(0, 10),
      [0, 0, 2, 4, 0, 0x19, 1, 3, 1, 244]
    );
    await s.setSettingGroup('wheelScroll', { roller: 0, windowTime: 100 }, { confirm: true });

    assert.deepEqual(d.data.dpiColors, basicDefaults.dpiColors);
    assert.deepEqual(d.data.ripple, basicDefaults.ripple);
    assert.deepEqual(d.data.competitive, basicDefaults.competitive);
    assert.deepEqual(d.data.wheel, basicDefaults.wheel);
    assert.equal(d.sends.filter(q => q[5] < 128).length, 8);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE controls require readable replies and invalid complete values perform no I/O', async () => {
  for (const productId of [0x006a, 0x006b]) {
    const d = new Receiver();
    d.productId = productId;
    const s = create(d);
    try {
      const state = await s.connect(),
        count = d.sends.length;
      if (productId === 0x006b) {
        assert.equal(state.dpiColors, undefined);
        assert.equal(state.settingGroups, undefined);
      }
      for (const invoke of [
        () => s.setDpiColor(0, { r: 1, g: 2, b: 3 }, { confirm: true }),
        () => s.setDpiColor(7, { r: 1, g: 2, b: 3 }, { confirm: true }),
        () => s.setDpiColor(1, { r: 256, g: 2, b: 3 }, { confirm: true }),
        () => s.setDpiColor(1, { r: 1, g: 2, b: 3 }),
        () => s.setSettingGroup('competitiveMode', { enabled: 2 }, { confirm: true }),
        () => s.setSettingGroup('competitiveMode', {}, { confirm: true }),
        () => s.setSettingGroup('rippleControl', { enabled: 2 }, { confirm: true }),
        () => s.setSettingGroup('rippleControl', {}, { confirm: true }),
        () => s.setSettingGroup('wheelScroll', { roller: 4, windowTime: 100 }, { confirm: true }),
        () => s.setSettingGroup('wheelScroll', { roller: 1, windowTime: 150 }, { confirm: true }),
        () => s.setSettingGroup('wheelScroll', { roller: 1 }, { confirm: true }),
        () => s.setSettingGroup('wheelScroll', { roller: 1, windowTime: 100, extra: 0 }, { confirm: true }),
        () => s.setSettingGroup('wheelScroll', { roller: 1, windowTime: 100 })
      ])
        await assert.rejects(invoke());
      assert.equal(d.sends.length, count);
      assert.equal(d.opened, true);
      await s.read();
    } finally {
      await s.disconnect();
    }
  }
});

test('unknown optional values remain raw and hide only their own capability', async () => {
  for (const fault of ['colors-unsupported', 'ripple', 'competitive', 'roller', 'window']) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.alterReply = (reply, q) => {
      if (fault === 'colors-unsupported' && q[4] === 2 && q[5] === 0x81) reply[0] = 0xa2;
      if (fault === 'ripple' && q[4] === 1 && q[5] === 0x8a) reply[7] = 2;
      if (fault === 'competitive' && q[4] === 1 && q[5] === 0x93) reply[7] = 2;
      if (fault === 'roller' && q[4] === 0 && q[5] === 0x99) reply[7] = 4;
      if (fault === 'window' && q[4] === 0 && q[5] === 0x99) {
        reply[8] = 0;
        reply[9] = 150;
      }
      return reply;
    };
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(state.dpiColors !== undefined, fault !== 'colors-unsupported');
      assert.equal(
        state.settingGroups.some(group => group.id === 'rippleControl'),
        fault !== 'ripple'
      );
      assert.equal(
        state.settingGroups.some(group => group.id === 'competitiveMode'),
        fault !== 'competitive'
      );
      assert.equal(
        state.settingGroups.some(group => group.id === 'wheelScroll'),
        !['roller', 'window'].includes(fault)
      );
      assert.ok(state.telemetry.kooneSettings);
      if (fault === 'ripple') assert.deepEqual(state.telemetry.kooneSettings.rippleControl.payload, [1, 2]);
      if (fault === 'competitive')
        assert.deepEqual(state.telemetry.kooneSettings.competitiveMode.payload, [1, 2]);
      if (fault === 'roller')
        assert.deepEqual(state.telemetry.kooneSettings.wheelScroll.payload, [1, 4, 0, 100]);
    } finally {
      await s.disconnect();
    }
  }
});

test('ripple rejects stale state and requires full readback after its opaque ACK', async () => {
  for (const fault of ['stale', 'ignored', 'unrelated']) {
    const d = new Receiver();
    d.productId = 0x006a;
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'stale') d.data.ripple = [1, 1];
      else if (fault === 'ignored') d.ignoreWrite = true;
      else
        d.alterReply = (reply, q) => {
          if (q[4] === 1 && q[5] === 0x0a) d.data.wheel = [1, 2, 0, 100];
          return reply;
        };
      await assert.rejects(
        s.setSettingGroup('rippleControl', { enabled: 1 }, { confirm: true }),
        fault === 'stale' ? /settings changed/ : /readback/
      );
      assert.equal(d.sends.filter(q => q[4] === 1 && q[5] === 0x0a).length, fault === 'stale' ? 0 : 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('new group writes reject stale snapshots and unrelated readback drift after one write', async () => {
  for (const fault of ['stale', 'ignored', 'unrelated']) {
    const d = new Receiver();
    d.productId = 0x006a;
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'stale') d.data.competitive = [1, 1];
      else if (fault === 'ignored') d.ignoreWrite = true;
      else
        d.alterReply = (reply, q) => {
          if (q[4] === 2 && q[5] === 1) d.data.wheel = [1, 2, 0, 100];
          return reply;
        };
      await assert.rejects(
        s.setDpiColor(2, { r: 2, g: 4, b: 6 }, { confirm: true }),
        fault === 'stale' ? /settings changed/ : /readback/
      );
      assert.equal(d.sends.filter(q => q[4] === 2 && q[5] === 1).length, fault === 'stale' ? 0 : 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('every queued edit retains its invocation snapshot and only the first SET can run', async () => {
  const cases = [
    [
      s => s.setDpiColor(1, { r: 1, g: 2, b: 3 }, { confirm: true }),
      s => s.setPollingRate(500, { confirm: true })
    ],
    [s => s.setDpi(1700, { confirm: true }), s => s.setButtonMapping(2, 3, { confirm: true })],
    [
      s => s.setSettingGroup('competitiveMode', { enabled: 1 }, { confirm: true }),
      s => s.setDpiColor(2, { r: 1, g: 2, b: 3 }, { confirm: true })
    ],
    [
      s => s.setButtonMapping(2, 3, { confirm: true }),
      s => s.setSettingGroup('wheelScroll', { roller: 2, windowTime: 200 }, { confirm: true })
    ]
  ];
  for (const [first, second] of cases) {
    const d = new Receiver();
    d.productId = 0x006a;
    const s = create(d);
    try {
      await s.connect();
      const results = await Promise.allSettled([first(s), second(s)]);
      assert.equal(results[0].status, 'fulfilled');
      assert.equal(results[1].status, 'rejected');
      assert.match(results[1].reason.message, /since this edit/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 1);
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE fixed vocabulary matches its own executed official dispatcher and SDK frames', () => {
  assert.equal(
    buttonSource.sources[0].sha256,
    'f635560f42de8e3cd44f671cab6e61b06e51288fde4138f6a41d9740870fb831'
  );
  assert.equal(
    buttonSource.sources[1].sha256,
    '0a01ddd146dcdbaad9cc4aa1dbe1b4f73487a306108500e6c91d8b2103c2db0f'
  );
  assert.equal(KOONE_BUTTON_ACTIONS.length, 26);
  assert.equal(buttonSource.fixedActions.length, 26);
  for (let index = 0; index < KOONE_BUTTON_ACTIONS.length; index++) {
    const action = KOONE_BUTTON_ACTIONS[index],
      source = buttonSource.fixedActions[index];
    assert.deepEqual([action.type, [...action.data]], [source.type, source.data]);
    assert.deepEqual([...encodeKooneButtonAction(4, action.id)], source.frame);
    assert.equal(kooneButtonActionId({ type: source.type, data: source.data }), action.id);
  }
  for (const id of [
    'polling.cycle',
    'polling.up',
    'polling.down',
    'lod.cycle',
    'profile.cycle',
    'media.refresh',
    'media.explorer',
    'dpi.lock',
    'macro.binding',
    'keyboard.combo',
    '__proto__'
  ])
    assert.throws(() => encodeKooneButtonAction(4, id), /Invalid/);
  for (const row of [
    { type: 4, data: [3, 4] },
    { type: 7, data: [5, 1, 144, 1, 144] },
    { type: 13, data: [3] },
    { type: 14, data: [3] },
    { type: 8, data: [3] },
    { type: 16, data: [0, 1, 1] },
    { type: 5, data: [2, 39] },
    { type: 2, data: [1, 1, 2, 0, 99] },
    { type: 0, data: [0] },
    { type: 1, data: [1, 0] }
  ])
    assert.equal(kooneButtonActionId(row), undefined);
});

test('KO-ONE keyboard vocabulary follows its readonly capture chain and single modifier radio group', () => {
  assert.deepEqual(KOONE_KEYBOARD_MODIFIERS, buttonSource.scope.modifierOptions);
  assert.deepEqual(
    KOONE_KEYBOARD_USAGES.map(row => row.usage),
    buttonSource.keyboardUsages.map(row => row.usage)
  );
  assert.equal(KOONE_KEYBOARD_USAGES.length, 93);
  const keyboardFrames = [];
  for (const { usage } of buttonSource.keyboardUsages)
    for (const modifiers of buttonSource.scope.modifierOptions) {
      const binding = { usage, modifiers },
        frame = encodeKooneKeyboardBinding(5, binding);
      keyboardFrames.push({ usage, modifiers, frame: [...frame] });
      assert.deepEqual([...frame.slice(0, 13)], [0, 0, 2, 7, 3, 0, 1, 5, 0, 4, 2, modifiers, usage]);
      assert.ok(frame.slice(13).every(value => value === 0));
      assert.deepEqual(kooneKeyboardBinding({ type: 4, data: [modifiers, usage] }), binding);
    }
  assert.equal(keyboardFrames.length, buttonSource.keyboardFrameProof.count);
  assert.equal(
    createHash('sha256').update(JSON.stringify(keyboardFrames)).digest('hex'),
    buttonSource.keyboardFrameProof.jsonSha256
  );
  for (const usage of [0, 3, 50, 51, 57, 100, 224, 225, 226, 227, 228, 229, 230, 231, 255, NaN, 4.5])
    assert.throws(() => encodeKooneKeyboardBinding(4, { usage, modifiers: 0 }), /Invalid/);
  for (const modifiers of [-1, 3, 5, 6, 7, 9, 15, 16, 128, 256, NaN, 1.5])
    assert.throws(() => encodeKooneKeyboardBinding(4, { usage: 4, modifiers }), /Invalid/);
  for (const button of [0, 6, 48, 49, 50, NaN, 1.5])
    assert.throws(() => encodeKooneButtonAction(button, 'mouse.left'), /Invalid/);
});

test('wired named actions write every official fixed payload and preserve all other settings', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  const s = create(d);
  try {
    const before = await s.connect(),
      otherButtons = structuredClone(d.data.buttons);
    assert.equal(before.buttonActions.actions.length, 28);
    assert.deepEqual(before.buttonActions.keyboard.modifierOptions, [0, 1, 2, 4, 8]);
    assert.equal(before.buttonActions.keyboard.usages.length, 93);
    assert.deepEqual(before.buttonActions.buttons[0].options, ['mouse.left']);
    for (const action of KOONE_BUTTON_ACTIONS) {
      const after = (await s.setButtonAction(4, action.id, { confirm: true })).state;
      const row = after.buttonActions.buttons.find(row => row.id === 4);
      assert.equal(row.current, action.id);
      assert.deepEqual(
        after.telemetry.buttonAssignments.find(row => row.id === 4),
        { id: 4, type: action.type, data: [...action.data] }
      );
      assert.deepEqual(
        d.sends.findLast(q => q[4] === 3 && q[5] === 0),
        [...encodeKooneButtonAction(4, action.id)]
      );
      assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
      for (const id of [1, 2, 3, 5]) assert.deepEqual(d.data.buttons[id], otherButtons[id]);
    }
    const restored = (await s.setButtonAction(4, 'mouse.back', { confirm: true })).state;
    assert.deepEqual(restored.telemetry.buttonAssignments, before.telemetry.buttonAssignments);
    assert.deepEqual(d.data.buttons, otherButtons);
    assert.equal(d.sends.filter(q => q[4] === 3 && q[5] === 0).length, 27);
  } finally {
    await s.disconnect();
  }
});

test('keyboard setter captures caller data, exposes decoded binding, preserves unknown rows, and restores', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  d.data.buttons[5] = [1, 5, 0, 9, 10, 255, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const rawUnknown = structuredClone(d.data.buttons[5]),
    s = create(d);
  try {
    const before = await s.connect();
    assert.equal(
      before.buttonActions.buttons.some(row => row.id === 5),
      false
    );
    before.buttonActions.keyboard.modifierOptions.push(3);
    before.buttonActions.keyboard.usages.push({ usage: 51, label: { zh: 'x', en: 'x' } });
    before.buttonActions.buttons[0].options.push('keyboard.combo');
    const sends = d.sends.length;
    await assert.rejects(
      s.setKeyboardBinding(1, { usage: 4, modifiers: 1 }, { confirm: true }),
      /unavailable/
    );
    await assert.rejects(s.setKeyboardBinding(4, { usage: 51, modifiers: 3 }, { confirm: true }), /Invalid/);
    assert.equal(d.sends.length, sends);
    const binding = { usage: 4, modifiers: 1 },
      pending = s.setKeyboardBinding(4, binding, { confirm: true });
    binding.usage = 99;
    binding.modifiers = 8;
    const after = (await pending).state;
    assert.deepEqual(after.buttonActions.buttons.find(row => row.id === 4).keyboard, {
      usage: 4,
      modifiers: 1
    });
    assert.deepEqual(
      d.sends.findLast(q => q[4] === 3 && q[5] === 0),
      [...encodeKooneKeyboardBinding(4, { usage: 4, modifiers: 1 })]
    );
    assert.deepEqual(d.data.buttons[5], rawUnknown);
    for (const [usage, modifiers] of [
      [40, 0],
      [70, 2],
      [88, 4],
      [99, 8]
    ]) {
      const result = (await s.setKeyboardBinding(4, { usage, modifiers }, { confirm: true })).state;
      assert.deepEqual(result.buttonActions.buttons.find(row => row.id === 4).keyboard, { usage, modifiers });
      assert.deepEqual(d.data.buttons[5], rawUnknown);
    }
    const count = d.sends.filter(q => q[4] === 3 && q[5] === 0).length;
    await s.setKeyboardBinding(4, { usage: 99, modifiers: 8 }, { confirm: true });
    assert.equal(d.sends.filter(q => q[4] === 3 && q[5] === 0).length, count);
    const restored = (await s.setButtonAction(4, 'mouse.back', { confirm: true })).state;
    assert.deepEqual(restored.telemetry.buttonAssignments, before.telemetry.buttonAssignments);
  } finally {
    await s.disconnect();
  }
});

test('named and keyboard actions retain wired model and profile identity scope and reject invalid writes without I/O', async () => {
  for (const variant of ['wired', 'receiver', 'model-id', 'profile']) {
    const d = new Receiver();
    if (variant !== 'receiver') d.productId = 0x006a;
    if (variant === 'model-id') d.data.firmware[5] = 107;
    if (variant === 'profile') {
      d.data.profile = [0];
      d.data.stage = [1, 2];
    }
    const s = create(d);
    try {
      const state = await s.connect(),
        sends = d.sends.length;
      if (variant !== 'wired') {
        assert.equal(state.buttonActions, undefined);
        // The gate refuses a read-only state first, and otherwise the missing button actions.
        const refused = { code: state.writeMode === 'read-only' ? 'read-only' : 'unavailable' };
        await assert.rejects(s.setButtonAction(4, 'media.mute', { confirm: true }), refused);
        await assert.rejects(s.setKeyboardBinding(4, { usage: 4, modifiers: 1 }, { confirm: true }), refused);
      } else {
        for (const [button, id, consent] of [
          [4, 'media.mute', undefined],
          [1, 'mouse.disabled', { confirm: true }],
          [0, 'mouse.left', { confirm: true }],
          [6, 'mouse.left', { confirm: true }],
          [4, 'polling.cycle', { confirm: true }],
          [4, 'keyboard.combo', { confirm: true }]
        ])
          await assert.rejects(s.setButtonAction(button, id, consent));
        for (const [button, binding, consent] of [
          [4, { usage: 4, modifiers: 0 }, undefined],
          [1, { usage: 4, modifiers: 0 }, { confirm: true }],
          [5, { usage: 4, modifiers: 3 }, { confirm: true }],
          [5, { usage: 224, modifiers: 1 }, { confirm: true }],
          [48, { usage: 4, modifiers: 1 }, { confirm: true }],
          [4, null, { confirm: true }]
        ])
          await assert.rejects(s.setKeyboardBinding(button, binding, consent));
      }
      assert.equal(d.sends.length, sends);
    } finally {
      await s.disconnect();
    }
  }
});

test('unknown fixed and unsupported keyboard assignments remain raw and cannot be overwritten', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  d.data.buttons[2] = [1, 2, 0, 4, 2, 3, 4, ...Array(8).fill(0)];
  d.data.buttons[3] = [1, 3, 0, 4, 2, 1, 224, ...Array(8).fill(0)];
  d.data.buttons[4] = [1, 4, 0, 7, 5, 5, 1, 144, 3, 32, ...Array(5).fill(0)];
  d.data.buttons[5] = [1, 5, 0, 13, 1, 3, ...Array(9).fill(0)];
  const s = create(d);
  try {
    const state = await s.connect(),
      sends = d.sends.length;
    assert.deepEqual(
      state.buttonActions.buttons.map(row => row.id),
      [1]
    );
    assert.equal(state.dpi.current, 1600);
    assert.deepEqual(
      state.telemetry.buttonAssignments.slice(1).map(row => [row.type, ...row.data]),
      [
        [4, 3, 4],
        [4, 1, 224],
        [7, 5, 1, 144, 3, 32],
        [13, 3]
      ]
    );
    for (const id of [2, 3, 4, 5]) {
      await assert.rejects(s.setButtonAction(id, 'mouse.left', { confirm: true }), { code: 'unavailable' });
      await assert.rejects(s.setKeyboardBinding(id, { usage: 4, modifiers: 1 }, { confirm: true }), {
        code: 'unavailable'
      });
    }
    assert.equal(d.sends.length, sends);
  } finally {
    await s.disconnect();
  }
});

test('named actions preserve the final left click and can repair a layout that lacks one', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  const s = create(d);
  try {
    await s.connect();
    await s.setButtonAction(4, 'mouse.left', { confirm: true });
    const changed = (await s.setKeyboardBinding(1, { usage: 4, modifiers: 1 }, { confirm: true })).state;
    assert.deepEqual(changed.buttonActions.buttons.find(row => row.id === 4).options, ['mouse.left']);
    const count = d.sends.length;
    await assert.rejects(s.setButtonAction(4, 'mouse.disabled', { confirm: true }), /unavailable/);
    assert.equal(d.sends.length, count);
    d.data.buttons[4] = [1, 4, 0, 1, 1, 4, ...Array(9).fill(0)];
    await s.read();
    const writes = d.sends.filter(q => q[4] === 3 && q[5] === 0).length;
    await s.setKeyboardBinding(1, { usage: 4, modifiers: 1 }, { confirm: true });
    assert.equal(d.sends.filter(q => q[4] === 3 && q[5] === 0).length, writes);
    const repaired = (await s.setButtonAction(1, 'mouse.left', { confirm: true })).state;
    assert.deepEqual(repaired.buttonActions.buttons[0].options, ['mouse.left']);
  } finally {
    await s.disconnect();
  }
  const invalid = new Receiver();
  invalid.productId = 0x006a;
  invalid.data = structuredClone(buttonCapture.baseline);
  invalid.data.buttons[1] = [1, 1, 0, 4, 2, 1, 4, ...Array(8).fill(0)];
  const other = create(invalid);
  try {
    await other.connect();
    await assert.rejects(
      other.setKeyboardBinding(1, { usage: 5, modifiers: 1 }, { confirm: true }),
      /left-click/
    );
    assert.equal(invalid.sends.filter(q => q[5] < 128).length, 0);
  } finally {
    await other.disconnect();
  }
});

test('named button writes reject stale preflight, ACK mismatch, ignored SET, and full raw readback drift', async () => {
  for (const fault of [
    'stale',
    'ack',
    'ignored',
    'target-parameter',
    'other-unknown',
    'performance',
    'model-id'
  ]) {
    const d = new Receiver();
    d.productId = 0x006a;
    d.data = structuredClone(buttonCapture.baseline);
    const s = create(d);
    try {
      await s.connect();
      if (fault === 'stale') d.data.buttons[5][5] = 3;
      else if (fault === 'ignored') d.ignoreWrite = true;
      else
        d.alterReply = (reply, q) => {
          if (q[4] === 3 && q[5] === 0) {
            if (fault === 'ack') reply[10]++;
            if (fault === 'target-parameter') d.data.buttons[4][9] = 99;
            if (fault === 'other-unknown') d.data.buttons[5] = [1, 5, 0, 9, 2, 255, 3, ...Array(8).fill(0)];
            if (fault === 'performance') d.data.debounce = [1, 6];
            if (fault === 'model-id') d.data.firmware[5] = 107;
          }
          return reply;
        };
      await assert.rejects(
        s.setButtonAction(4, 'mouse.double-click', { confirm: true }),
        fault === 'stale' ? /settings changed/ : fault === 'ack' ? /write response/ : /readback/
      );
      assert.equal(d.sends.filter(q => q[4] === 3 && q[5] === 0).length, fault === 'stale' ? 0 : 1);
      const sends = d.sends.length;
      await assert.rejects(s.read());
      assert.equal(d.sends.length, sends);
    } finally {
      await s.disconnect();
    }
  }
});

test('queued keyboard and named actions retain their invocation snapshot and never overwrite a prior result', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  d.data = structuredClone(buttonCapture.baseline);
  const s = create(d);
  try {
    await s.connect();
    const results = await Promise.allSettled([
      s.setButtonAction(4, 'media.mute', { confirm: true }),
      s.setKeyboardBinding(5, { usage: 4, modifiers: 1 }, { confirm: true })
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /since this edit/);
    assert.equal(d.sends.filter(q => q[4] === 3 && q[5] === 0).length, 1);
    assert.deepEqual(d.data.buttons[5], buttonCapture.baseline.buttons[5]);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE DPI Lock follows its own dialog range and exact symmetric type-7 frame', () => {
  for (let dpi = 50; dpi <= 30000; dpi += 50) {
    const frame = encodeKooneDpiLock(4, { dpi });
    assert.deepEqual(
      [...frame.slice(0, 16)],
      [0, 0, 2, 10, 3, 0, 1, 4, 0, 7, 5, 5, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255]
    );
    assert.ok(frame.slice(16).every(b => b === 0));
    assert.deepEqual(kooneDpiLock({ type: 7, data: [5, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255] }), { dpi });
  }
  for (const values of [
    {},
    { dpi: 0 },
    { dpi: 51 },
    { dpi: 30050 },
    { dpi: 50.5 },
    { dpi: '800' },
    { dpi: 800, extra: 1 },
    null,
    []
  ])
    assert.throws(() => encodeKooneDpiLock(4, values));
  for (const button of [0, 6, 1.5]) assert.throws(() => encodeKooneDpiLock(button, { dpi: 800 }));
  for (const row of [
    { type: 7, data: [5, 3, 32, 6, 64] },
    { type: 7, data: [5, 0, 51, 0, 51] },
    { type: 7, data: [5, 3, 32] },
    { type: 7, data: [6, 3, 32, 3, 32] },
    { type: 4, data: [5, 3, 32, 3, 32] }
  ])
    assert.equal(kooneDpiLock(row), undefined);
});
test('KO-ONE DPI Lock captures the complete draft, applies independently, preserves unrelated fields and supports no-op', async () => {
  const d = new Receiver();
  d.productId = 0x006a;
  const s = create(d);
  try {
    const before = await s.connect();
    assert.deepEqual(before.buttonActions.parameters, [
      {
        actionId: 'dpi.lock',
        fields: [
          { key: 'dpi', label: { zh: 'DPI', en: 'DPI' }, kind: 'number', min: 50, max: 30000, step: 50 }
        ]
      }
    ]);
    const original = structuredClone(before.telemetry),
      values = { dpi: 1500 },
      p = s.setButtonParameters(4, 'dpi.lock', values, { confirm: true });
    values.dpi = 30000;
    const after = (await p).state,
      expected = structuredClone(original);
    expected.buttonAssignments.find(r => r.id === 4).type = 7;
    expected.buttonAssignments.find(r => r.id === 4).data = [5, 5, 220, 5, 220];
    assert.deepEqual(after.telemetry, expected);
    assert.deepEqual(after.buttonActions.buttons.find(r => r.id === 4).parameters, { dpi: 1500 });
    assert.equal(after.buttonActions.buttons.find(r => r.id === 4).current, 'dpi.lock');
    assert.deepEqual(
      d.sends.findLast(q => q[4] === 3 && q[5] === 0),
      [...encodeKooneDpiLock(4, { dpi: 1500 })]
    );
    const writes = d.sends.filter(q => q[5] < 128).length;
    await s.setButtonParameters(4, 'dpi.lock', { dpi: 1500 }, { confirm: true });
    assert.equal(d.sends.filter(q => q[5] < 128).length, writes);
    await s.setButtonAction(4, 'mouse.back', { confirm: true });
    assert.equal((await s.read()).buttonActions.buttons.find(r => r.id === 4).current, 'mouse.back');
  } finally {
    await s.disconnect();
  }
});
test('KO-ONE DPI Lock stays wired and model/profile gated, preserves left click and rejects opaque rows', async () => {
  await Promise.all(
    ['receiver', 'model-id', 'profile', 'opaque', 'asymmetric', 'left', 'invalid'].map(async fault => {
      const d = new Receiver();
      d.productId = fault === 'receiver' ? 0x006b : 0x006a;
      if (fault === 'model-id') d.data.firmware[5] = 107;
      if (fault === 'profile') {
        d.data.profile = [0];
        d.data.stage = [1, 2];
      }
      if (fault === 'opaque' || fault === 'asymmetric') {
        d.data.buttons = structuredClone(buttonCapture.baseline.buttons);
        d.data.buttons[4] =
          fault === 'opaque'
            ? [1, 4, 0, 254, 2, 8, 9, ...Array(8).fill(0)]
            : [1, 4, 0, 7, 5, 5, 3, 32, 6, 64, ...Array(5).fill(0)];
      }
      const s = create(d);
      try {
        const before = await s.connect(),
          sends = d.sends.length;
        await assert.rejects(
          s.setButtonParameters(
            fault === 'left' ? 1 : 4,
            'dpi.lock',
            { dpi: fault === 'invalid' ? 51 : 800 },
            { confirm: true }
          )
        );
        assert.equal(d.sends.length, sends);
        await assert.rejects(
          s.setButtonParameters(4, 'mouse.repeat-click', { count: 2, interval: 100 }, { confirm: true })
        );
        assert.equal(d.sends.length, sends);
        if (fault === 'opaque' || fault === 'asymmetric') {
          assert.equal(
            before.buttonActions.buttons.some(r => r.id === 4),
            false
          );
          const after = (await s.setDpi(1800, { confirm: true })).state;
          assert.deepEqual(after.telemetry.buttonAssignments, before.telemetry.buttonAssignments);
        }
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('KO-ONE DPI Lock failure and queue guards never publish or resend an unverified binding', async () => {
  await Promise.all(
    ['ignored', 'stale', 'bad-ack', 'other-button', 'queue'].map(async fault => {
      const d = new Receiver();
      d.productId = 0x006a;
      const s = create(d);
      try {
        await s.connect();
        if (fault === 'stale') {
          d.data.buttons = structuredClone(buttonCapture.baseline.buttons);
          d.data.buttons[5] = [1, 5, 0, 1, 1, 4, ...Array(9).fill(0)];
        }
        if (fault === 'ignored') d.ignoreWrite = true;
        if (fault === 'bad-ack' || fault === 'other-button')
          d.alterReply = (r, q) => {
            if (q[4] === 3 && q[5] === 0) {
              if (fault === 'bad-ack') r[9] = 4;
              else {
                d.data.buttons[5] = [1, 5, 0, 1, 1, 4, ...Array(9).fill(0)];
              }
            }
            return r;
          };
        if (fault === 'queue') {
          const results = await Promise.allSettled([
            s.setButtonParameters(4, 'dpi.lock', { dpi: 800 }, { confirm: true }),
            s.setButtonParameters(5, 'dpi.lock', { dpi: 1600 }, { confirm: true })
          ]);
          assert.equal(results[0].status, 'fulfilled');
          assert.equal(results[1].status, 'rejected');
        } else await assert.rejects(s.setButtonParameters(4, 'dpi.lock', { dpi: 800 }, { confirm: true }));
        const writes = d.sends.filter(q => q[4] === 3 && q[5] === 0).length;
        assert.equal(writes, fault === 'stale' ? 0 : 1);
        assert.equal(d.opened, false);
        await assert.rejects(s.setButtonParameters(4, 'dpi.lock', { dpi: 800 }, { confirm: true }));
        assert.equal(d.sends.filter(q => q[4] === 3 && q[5] === 0).length, writes);
      } finally {
        await s.disconnect();
      }
    })
  );
});

const macroEvents = [
  { type: 'key', usage: 4, pressed: true },
  { type: 'delay', milliseconds: 50 },
  { type: 'key', usage: 4, pressed: false }
];
const macroBytes = [2, 4, 32, 50, 3, 4];
const macroReceiver = () => {
  const d = new Receiver();
  d.extendedReads = true;
  d.data.macros = { 1: [...macroBytes], 2: [], 3: [] };
  return d;
};

test('receiver source-backed controls use real replies for buttons, performance and power', async () => {
  const d = new Receiver();
  d.extendedReads = true;
  const s = create(d);
  try {
    const before = await s.connect();
    assert.equal(before.buttonActions.buttons.length, 5);
    assert.equal(before.sleepTimeout.current, 5);
    assert.equal(before.motionSync.current, false);
    assert.equal((await s.setSleepTimeout(7, { confirm: true })).state.telemetry.sleepTimeoutSeconds, 420);
    assert.equal((await s.setDebounce(4, { confirm: true })).state.debounce.current, 4);
    assert.equal(
      (await s.setButtonAction(4, 'media.mute', { confirm: true })).state.buttonActions.buttons.find(
        row => row.id === 4
      ).current,
      'media.mute'
    );
    assert.deepEqual(
      (
        await s.setKeyboardBinding(5, { usage: 4, modifiers: 1 }, { confirm: true })
      ).state.buttonActions.buttons.find(row => row.id === 5).keyboard,
      { usage: 4, modifiers: 1 }
    );
    const after = (await s.setMotionSync(true, { confirm: true })).state;
    assert.equal(after.motionSync.current, true);
    assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
    assert.deepEqual(
      d.sends.filter(q => q[5] < 128).map(q => [q[4], q[5]]),
      [
        [0, 7],
        [0, 8],
        [3, 0],
        [3, 0],
        [1, 9]
      ]
    );
  } finally {
    await s.disconnect();
  }
});

test('receiver unsupported/stub reads stay unknown without default buttons or empty macros', async () => {
  for (const fault of ['unsupported', 'constant-stub', 'invalid-sleep']) {
    const d = new Receiver();
    d.extendedReads = true;
    d.alterReply = (r, q) => {
      if (fault === 'unsupported' && q[4] === 3 && q[5] === 128) r[0] = 0xa2;
      if (fault === 'constant-stub' && q[4] === 3 && q[5] === 128) {
        r[7] = 0;
        r[9] = 255;
      }
      if (fault === 'invalid-sleep' && q[4] === 0 && q[5] === 135) {
        r[7] = 0;
        r[8] = 45;
      }
      return r;
    };
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.macros, undefined);
      if (fault !== 'invalid-sleep') {
        assert.equal(state.buttonActions, undefined);
        assert.deepEqual(state.telemetry.buttonAssignments, []);
        assert.equal(state.telemetry.kooneReceiverReads.buttons.length, 5);
      } else {
        assert.equal(state.sleepTimeout, undefined);
        assert.equal(state.telemetry.sleepTimeoutSeconds, 45);
      }
      assert.ok(d.sends.every(q => q[5] >= 128));
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE macro codec follows independent vendor event and report vectors', () => {
  const {
    encodeKooneMacroEvents,
    decodeKooneMacroEvents,
    encodeKooneMacroOperation,
    encodeKooneMacroBinding,
    kooneMacroBinding
  } = macroCodec;
  const events = [
    ...macroEvents,
    { type: 'modifier', mask: 128, pressed: true },
    { type: 'mouse', buttons: 8 },
    { type: 'mouse', buttons: 0 },
    { type: 'wheel', delta: -1 },
    { type: 'modifier', mask: 128, pressed: false },
    { type: 'delay', milliseconds: 256 },
    { type: 'delay', milliseconds: 65536 },
    { type: 'delay', milliseconds: 16777216 }
  ];
  const bytes = [
    2, 4, 32, 50, 3, 4, 9, 128, 1, 8, 1, 0, 16, 255, 10, 128, 33, 1, 0, 34, 1, 0, 0, 35, 1, 0, 0, 0
  ];
  assert.deepEqual(encodeKooneMacroEvents(events), bytes);
  assert.deepEqual(decodeKooneMacroEvents(bytes), events);
  assert.deepEqual(decodeKooneMacroEvents([]), []);
  const frame = prefix => [...prefix, ...Array(64 - prefix.length).fill(0)];
  assert.deepEqual(
    [...encodeKooneMacroOperation({ operation: 'size', slot: 2 })],
    frame([0, 0, 2, 6, 4, 129, 0, 2])
  );
  assert.deepEqual(
    [...encodeKooneMacroOperation({ operation: 'allocate', slot: 2, size: 260 })],
    frame([0, 0, 2, 6, 4, 1, 0, 2, 0, 0, 1, 4])
  );
  assert.deepEqual(
    [...encodeKooneMacroOperation({ operation: 'write', slot: 2, offset: 51, data: macroBytes })],
    frame([0, 0, 2, 13, 4, 3, 0, 2, 0, 0, 0, 51, 6, ...macroBytes])
  );
  assert.deepEqual(
    [...encodeKooneMacroOperation({ operation: 'read', slot: 2, offset: 51, count: 6 })],
    frame([0, 0, 2, 13, 4, 131, 0, 2, 0, 0, 0, 51, 6])
  );
  assert.deepEqual(
    [...encodeKooneMacroOperation({ operation: 'delete', slot: 2 })],
    frame([0, 0, 2, 2, 4, 2, 0, 2])
  );
  for (const [mode, type, length] of [
    ['repeat', 16, 3],
    ['hold', 17, 2],
    ['toggle', 18, 2]
  ]) {
    const binding = { slot: 2, mode, repeat: mode === 'repeat' ? 7 : 1 },
      q = encodeKooneMacroBinding(4, binding);
    assert.deepEqual(
      [...q],
      frame([0, 0, 2, 5 + length, 3, 0, 1, 4, 0, type, length, 0, 2, ...(mode === 'repeat' ? [7] : [])])
    );
    assert.deepEqual(kooneMacroBinding({ type, data: [...q.slice(11, 11 + length)] }), binding);
  }
  for (const bytes of [[2], [255, 0], [16, 0], [1, 3], [2, 224], [35, 1, 0], [9, 3]])
    assert.equal(decodeKooneMacroEvents(bytes), undefined);
  for (const events of [
    [],
    [{ type: 'key', usage: 4, pressed: 1 }],
    [{ type: 'delay', milliseconds: -1 }],
    [{ type: 'delay', milliseconds: 2 ** 32 }],
    [{ type: 'wheel', delta: 0 }],
    Array(513).fill({ type: 'delay', milliseconds: 0 })
  ])
    assert.throws(() => encodeKooneMacroEvents(events));
});

test('KO-ONE macro storage reads complete slots and all profile references without writes', async () => {
  const d = macroReceiver(),
    s = create(d);
  try {
    const state = await s.connect();
    assert.deepEqual(
      state.macros.slots.map(row => ({
        id: row.id,
        events: row.events,
        editable: row.editable,
        references: row.references
      })),
      [
        { id: 1, events: macroEvents, editable: true, references: 0 },
        { id: 2, events: [], editable: true, references: 0 },
        { id: 3, events: [], editable: true, references: 0 }
      ]
    );
    assert.deepEqual(state.buttonActions.macro, {
      actionId: 'macro.binding',
      modes: ['repeat', 'hold', 'toggle']
    });
    const refs = d.sends.filter(q => q[4] === 3 && q[5] === 128);
    assert.ok(
      [1, 2, 3].every(profile => [1, 2, 3, 4, 5].every(id => refs.some(q => q[6] === profile && q[7] === id)))
    );
    assert.ok(d.sends.every(q => q[5] >= 128));
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE references to empty, opaque or unread macros remain visible and can be explicitly unbound', async () => {
  for (const kind of ['empty', 'opaque', 'unread']) {
    const d = macroReceiver();
    d.data.buttons = structuredClone(buttonCapture.baseline.buttons);
    d.data.buttons[4] = [1, 4, 0, 17, 2, 0, 1, ...Array(8).fill(0)];
    d.data.macros[1] = kind === 'empty' ? [] : [255, 1];
    if (kind === 'unread')
      d.alterReply = (r, q) => {
        if (q[4] === 4) r[0] = 0xa3;
        return r;
      };
    const s = create(d);
    s.pause = async () => {};
    try {
      const state = await s.connect(),
        row = state.buttonActions.buttons.find(b => b.id === 4);
      assert.equal(row.current, 'macro.binding');
      assert.equal(row.macro.slot, 1);
      await assert.rejects(s.setMacroBinding(5, { slot: 1, mode: 'hold', repeat: 1 }, { confirm: true }));
      const after = (await s.setButtonAction(4, 'mouse.back', { confirm: true })).state;
      assert.equal(after.buttonActions.buttons.find(b => b.id === 4).current, 'mouse.back');
      assert.deepEqual(d.data.macros[1], kind === 'empty' ? [] : [255, 1]);
      const writes = d.sends.filter(q => q[5] < 128);
      assert.equal(writes.length, 1);
      assert.equal(writes[0][4], 3);
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE macro upload crosses 51-byte chunks, independently reads every chunk, binds and deletes', async () => {
  const d = macroReceiver(),
    s = create(d),
    events = Array.from({ length: 28 }, () => ({ type: 'delay', milliseconds: 1 }));
  try {
    const before = await s.connect(),
      after = (await s.setMacro(2, events, { confirm: true })).state;
    assert.deepEqual(after.macros.slots[1].events, events);
    assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
    const writes = d.sends.filter(q => q[5] < 128);
    assert.deepEqual(
      writes.map(q => [q[4], q[5], q[12]]),
      [
        [4, 1, 0],
        [4, 3, 51],
        [4, 3, 5]
      ]
    );
    for (let index = 0; index < d.sends.length; index++)
      if (d.sends[index][4] === 4 && d.sends[index][5] === 3) {
        const next = d.sends[index + 1];
        assert.equal(next[5], 131);
        assert.equal(next[4], 4);
      }
    const bound = (await s.setMacroBinding(4, { slot: 2, mode: 'toggle', repeat: 1 }, { confirm: true }))
      .state;
    assert.equal(bound.macros.slots[1].editable, true);
    assert.equal(bound.macros.slots[1].deletable, false);
    assert.equal(bound.macros.slots[1].references, 1);
    const count = d.sends.length;
    await assert.rejects(s.deleteMacro(2, { confirm: true }), /remove its button bindings/);
    assert.equal(d.sends.length, count);
    await s.setButtonAction(4, 'mouse.back', { confirm: true });
    assert.deepEqual((await s.deleteMacro(2, { confirm: true })).state.macros.slots[1].events, []);
    assert.deepEqual(d.data.macros[1], macroBytes);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE hidden-profile references permit content replacement but prevent deletion', async () => {
  const d = macroReceiver();
  d.data.otherButtons = { 2: { 4: [2, 4, 0, 17, 2, 0, 1, ...Array(8).fill(0)] } };
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.macros.slots[0].references, 1);
    assert.equal(state.macros.slots[0].editable, true);
    assert.equal(state.macros.slots[0].deletable, false);
    const count = d.sends.length;
    await assert.rejects(s.deleteMacro(1, { confirm: true }), /remove its button bindings/);
    assert.equal(d.sends.length, count);
    const events = [
      { type: 'key', usage: 5, pressed: true },
      { type: 'key', usage: 5, pressed: false }
    ];
    assert.deepEqual((await s.setMacro(1, events, { confirm: true })).state.macros.slots[0].events, events);
    assert.equal(
      (await s.setButtonAction(4, 'media.mute', { confirm: true })).state.macros.slots[0].references,
      1
    );
    assert.deepEqual(d.data.otherButtons[2][4], [2, 4, 0, 17, 2, 0, 1, ...Array(8).fill(0)]);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE undecoded macros, oversized contents and unavailable profile references never become editable defaults', async () => {
  for (const fault of ['unknown-events', 'oversized', 'unavailable-profile']) {
    const d = macroReceiver();
    if (fault === 'unknown-events') d.data.macros[1] = [255, 0];
    if (fault === 'oversized') d.data.macros[1] = Array(1026).fill(0);
    if (fault === 'unavailable-profile')
      d.alterReply = (r, q) => {
        if (q[4] === 3 && q[5] === 128 && q[6] === 3) r[0] = 0xa2;
        return r;
      };
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.macros.slots[0].editable, false);
      if (fault !== 'unavailable-profile') assert.equal(state.macros.slots[0].events, undefined);
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.buttonActions.buttons.length, 5);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE macro preflight catches external same-size content and hidden binding changes before any SET', async () => {
  for (const fault of ['contents', 'reference']) {
    const d = macroReceiver(),
      s = create(d);
    try {
      await s.connect();
      if (fault === 'contents') d.data.macros[1][1] = 5;
      else d.data.otherButtons = { 3: { 4: [3, 4, 0, 18, 2, 0, 2, ...Array(8).fill(0)] } };
      await assert.rejects(
        s.setMacro(2, macroEvents, { confirm: true }),
        /storage changed|references changed/
      );
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
      assert.equal(d.opened, false);
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE macro mutations require consent and exact valid input without I/O', async () => {
  const d = macroReceiver(),
    s = create(d);
  try {
    await s.connect();
    const count = d.sends.length;
    for (const [slot, events, consent] of [
      [2, macroEvents, undefined],
      [0, macroEvents, { confirm: true }],
      [2, [], { confirm: true }],
      [2, [{ type: 'key', usage: 4, pressed: 'yes' }], { confirm: true }]
    ])
      await assert.rejects(s.setMacro(slot, events, consent));
    await assert.rejects(s.deleteMacro(1));
    await assert.rejects(s.setMacroBinding(1, { slot: 1, mode: 'repeat', repeat: 1 }, { confirm: true }));
    await assert.rejects(s.setMacroBinding(4, { slot: 1, mode: 'hold', repeat: 2 }, { confirm: true }));
    assert.equal(d.sends.length, count);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE macro wrong ACK or ignored upload never retries or claims success', async () => {
  for (const fault of ['allocate-ack', 'ignored-chunk', 'changed-unrelated-slot']) {
    const d = macroReceiver(),
      s = create(d);
    try {
      await s.connect();
      d.alterReply = (r, q) => {
        if (fault === 'allocate-ack' && q[4] === 4 && q[5] === 1) r[7] = 3;
        if (fault === 'ignored-chunk' && q[4] === 4 && q[5] === 3) d.data.macros[2].fill(0);
        if (fault === 'changed-unrelated-slot' && q[4] === 4 && q[5] === 3) d.data.macros[1][1] = 5;
        return r;
      };
      await assert.rejects(
        s.setMacro(2, macroEvents, { confirm: true }),
        /write response|chunk readback|macro readback/
      );
      assert.equal(d.sends.filter(q => q[4] === 4 && q[5] === 1).length, 1);
      assert.equal(d.sends.filter(q => q[4] === 4 && q[5] === 3).length, fault === 'allocate-ack' ? 0 : 1);
      assert.equal(d.opened, false);
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE macro malformed replies reject identity, slot, offset, length and padding', async () => {
  for (const fault of ['identity', 'slot', 'offset', 'length', 'padding']) {
    const d = macroReceiver();
    d.alterReply = (r, q) => {
      if (q[4] !== 4 || q[5] !== 131) return r;
      if (fault === 'identity') r[2] = 0;
      if (fault === 'slot') r[7] = 2;
      if (fault === 'offset') r[11] = 1;
      if (fault === 'length') r[3]--;
      if (fault === 'padding') r[63] = 1;
      return r;
    };
    const s = create(d);
    try {
      await assert.rejects(s.connect(), /macro response/);
      assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE optional macro failures retain partial read status and explain unavailable tabs', async () => {
  for (const status of [0xa0, 0xa2, 0xa3]) {
    const d = macroReceiver();
    d.alterReply = (r, q) => {
      if (q[4] === 4 && q[5] === 131) r[0] = status;
      return r;
    };
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.macros.slots[0].byteLength, 6);
      assert.equal(state.macros.slots[0].events, undefined);
      assert.equal(state.macros.slots[0].editable, false);
      assert.equal(state.telemetry.kooneMacroStore.slots[0].unavailable.status, status);
      assert.ok(state.featureIssues.some(row => row.feature === 'macros'));
      assert.equal(state.sleepTimeout.current, 5);
      assert.equal(state.buttonActions.buttons.length, 5);
      assert.equal(
        d.sends.filter(q => q[4] === 4 && q[5] === 131).length,
        1,
        'Pending responses must only reread, never resend GET'
      );
    } finally {
      await s.disconnect();
    }
  }
});

test('KO-ONE repeated macro snapshot rejects same-size contents changing during a read', async () => {
  const d = macroReceiver();
  let count = 0;
  d.alterReply = (r, q) => {
    if (q[4] === 4 && q[5] === 131 && ++count === 1) d.data.macros[1][1] = 5;
    return r;
  };
  const s = create(d);
  try {
    await assert.rejects(s.connect(), /contents or references changed/);
    assert.equal(d.sends.filter(q => q[5] < 128).length, 0);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE macro event inputs are captured and a queued second edit cannot follow a changed snapshot', async () => {
  const d = macroReceiver(),
    s = create(d);
  try {
    await s.connect();
    const events = structuredClone(macroEvents),
      first = s.setMacro(2, events, { confirm: true }),
      second = s.setMacro(3, macroEvents, { confirm: true });
    events[0].usage = 5;
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /since this macro edit/);
    assert.deepEqual(d.data.macros[2], macroBytes);
    assert.deepEqual(d.data.macros[3], []);
    assert.equal(d.sends.filter(q => q[4] === 4 && q[5] === 1).length, 1);
  } finally {
    await s.disconnect();
  }
});

test('KO-ONE macro disconnect stops after allocation and ignored deletion fails readback', async () => {
  for (const fault of ['cancel', 'delete']) {
    const d = macroReceiver(),
      s = create(d);
    try {
      await s.connect();
      if (fault === 'cancel') {
        d.alterReply = (r, q) => {
          if (q[4] === 4 && q[5] === 1) s.cancel();
          return r;
        };
        await assert.rejects(s.setMacro(2, macroEvents, { confirm: true }), /closed|cancelled/);
        assert.deepEqual(
          d.sends.filter(q => q[5] < 128).map(q => q[5]),
          [1]
        );
      } else {
        d.ignoreWrite = true;
        await assert.rejects(s.deleteMacro(1, { confirm: true }), /macro readback/);
        assert.deepEqual(
          d.sends.filter(q => q[5] < 128).map(q => q[5]),
          [2]
        );
      }
      assert.equal(d.opened, false);
    } finally {
      await s.disconnect();
    }
  }
});

// Reported from hardware: a DPI write landed on the device, but the readback that
// follows it aborted with "KO-ONE macro response identity mismatch." and the page
// told the user the write had not completed and the device may have changed.
// Reconnecting cleared it. The device value was correct the whole time.
//
// readMacroOperation reads inside a bounded retry loop and tolerates every other
// shape it can meet: a non-0xa1 status returns the record, 0xa0 waits and retries.
// Only a reply whose header does not match the request threw, and a frame that
// does not match the request is precisely the one that is not our answer. It has
// to be drained like any other stale frame, not treated as a fault.
test('a stale frame in the report stream is drained, not turned into a failed write', async () => {
  const d = macroReceiver();
  let strayed = false;
  const real = d.receiveFeatureReport.bind(d);
  d.receiveFeatureReport = async id => {
    const q = d.sends.at(-1);
    // One foreign frame, once, on the first macro read: right size, wrong request.
    if (!strayed && q?.[4] === 4) {
      strayed = true;
      const frame = Array(64).fill(0);
      frame.splice(0, 6, 0xa1, 0, 2, 8, 1, 128); // another operation's reply, still in the buffer
      return new DataView(Uint8Array.from(frame).buffer);
    }
    return real(id);
  };
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(strayed, true, 'the stray frame was never delivered');
    // The session survives and still reports the device correctly.
    assert.equal(state.dpi.current, 1600);
    assert.equal(state.writeMode, 'experimental-device');
    // Draining costs at most the macro slot it happened on; it never fails the read.
    assert.ok(state.telemetry.kooneMacroStore);
  } finally {
    await s.disconnect();
  }
});

test('write progress follows KO-ONE preflight, SET acknowledgement and full readback without claiming success', async () => {
  for (const ignoreWrite of [false, true]) {
    const d = new Receiver(),
      s = create(d);
    await s.connect();
    d.ignoreWrite = ignoreWrite;
    const phases = [],
      traffic = [];
    let phase,
      settled = false;
    s.addEventListener('writephasechange', event => {
      phase = event.detail;
      phases.push(phase);
    });
    const send = d.sendFeatureReport.bind(d);
    d.sendFeatureReport = async (id, bytes) => {
      traffic.push({ write: bytes[5] < 128, phase });
      return send(id, bytes);
    };
    const pending = s.setDpi(1700, { confirm: true });
    pending.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      }
    );
    if (ignoreWrite) await assert.rejects(pending, /readback/);
    else assert.equal((await pending).state.dpi.current, 1700);
    assert.equal(settled, true);
    assert.deepEqual(phases, ['checking', 'sending', 'verifying']);
    const at = traffic.findIndex(row => row.write);
    assert.ok(at > 0 && at < traffic.length - 1);
    assert.ok(traffic.slice(0, at).every(row => row.phase === 'checking' && !row.write));
    assert.equal(traffic[at].phase, 'sending');
    assert.equal(traffic.filter(row => row.write).length, 1);
    assert.ok(traffic.slice(at + 1).every(row => row.phase === 'verifying' && !row.write));
    // Phase notifications never publish success; ignored writes still reject.
    assert.equal(phases.includes('ready'), false);
    await s.disconnect();
  }
});

test('KO-ONE settle delays keep the vendor app values', async () => {
  const d = macroReceiver();
  let pending = 1;
  d.alterReply = (reply, q) => {
    if (q[4] === 1 && q[5] === 128 && pending-- > 0) reply[0] = 0xa0;
    return reply;
  };
  const waits = [],
    s = fastPause(createKooneSession(d), ms => {
      const q = d.sends.at(-1);
      waits.push([`${q[4]}:${q[5]}`, ms]);
    });
  try {
    await s.connect();
    await s.setDpi(1700, { confirm: true });
  } finally {
    await s.disconnect();
  }
  const waitsAfter = key => waits.filter(([k]) => k === key).map(([, ms]) => ms);
  // 100 ms after the firmware, battery and DPI color GETs, and after every SET.
  for (const key of ['0:129', '0:131', '2:129', '1:1'])
    assert.deepEqual([...new Set(waitsAfter(key))], [100], key);
  // The DPI table waits 100 ms after its GET, then 20 ms once it is ready.
  const table = waitsAfter('1:129');
  assert.ok(table.length >= 4);
  assert.deepEqual(
    table,
    table.map((_, i) => (i % 2 ? 20 : 100))
  );
  // Macro storage waits 50 ms after a size GET and 30 ms after a content GET.
  assert.deepEqual([...new Set(waitsAfter('4:129'))], [50]);
  assert.deepEqual([...new Set(waitsAfter('4:131'))], [30]);
  // The one pending polling-rate reply cost one more 20 ms wait before the poll.
  assert.equal(waitsAfter('1:128').length, d.sends.filter(q => q[4] === 1 && q[5] === 128).length + 1);
  const rest = waits.filter(
    ([k]) => !['0:129', '0:131', '2:129', '1:1', '1:129', '4:129', '4:131'].includes(k)
  );
  assert.ok(rest.length >= 50);
  assert.deepEqual([...new Set(rest.map(([, ms]) => ms))], [20]);
});
