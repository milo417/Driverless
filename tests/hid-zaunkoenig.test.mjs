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
const codec = await vite.ssrLoadModule('/lib/protocols/zaunkoenig-codec.ts');
const { ZAUNKOENIG_CANDIDATES, getZaunkoenigCandidate, getZaunkoenigTransport } = await vite.ssrLoadModule(
  '/lib/protocols/zaunkoenig-candidates.ts'
);
const { createZaunkoenigSession, matchZaunkoenigAdapter } = await vite.ssrLoadModule(
  '/lib/protocols/zaunkoenig-session.ts'
);
const { createMouseSession, resolveMouseDriver } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { ADAPTER_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const report = (reportId, count) => ({ reportId, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({
  usagePage: 0xff00,
  usage: 1,
  featureReports: [report(2, 48), report(3, 4)],
  inputReports: [],
  outputReports: [],
  children: []
});
const viewOf = bytes => {
  const backing = new Uint8Array(bytes.length + 8);
  backing.fill(0xa5);
  backing.set(bytes, 3);
  return new DataView(backing.buffer, 3, bytes.length);
};
const configView = (word, bodyLength = 4) => {
  const bytes = new Uint8Array(bodyLength + 1);
  bytes[0] = 3;
  new DataView(bytes.buffer).setUint16(1, word, true);
  return viewOf(bytes);
};
const versionView = (version = 'parawizard new v0.8.0') =>
  viewOf(Uint8Array.from([2, ...new TextEncoder().encode(version), 0, 0]));
const candidate = pid => getZaunkoenigCandidate(0x0483, pid);
const confirm = { confirm: true };

class Device extends EventTarget {
  vendorId = 0x0483;
  productId = 0xa462;
  productName = 'Synthetic Zaunkoenig';
  collections = [channel()];
  opened = false;
  opens = 0;
  gets = [];
  sends = [];
  word = 0xa20f;
  version = 'parawizard new v0.8.0';
  bodyLength = 4;
  constructor(pid = 0xa462) {
    super();
    this.productId = pid;
    if (pid === 0xa3cf) this.word = 0xa407;
  }
  async open() {
    this.opens++;
    this.opened = true;
  }
  async close() {
    if (this.onClose) return this.onClose();
    this.opened = false;
  }
  async receiveFeatureReport(id) {
    assert.equal(this.opened, true);
    assert.ok([2, 3].includes(id));
    this.gets.push(id);
    if (this.onGet) {
      const reply = await this.onGet(id);
      if (reply !== undefined) return reply;
    }
    return id === 2 ? versionView(this.version) : configView(this.word, this.bodyLength);
  }
  async sendFeatureReport(id, data) {
    assert.equal(this.opened, true);
    assert.equal(id, 3);
    const frame = Uint8Array.from(data);
    this.sends.push(frame);
    assert.equal(frame.length, 4);
    assert.deepEqual([...frame.slice(2)], [0, 0], 'reset control must stay zero');
    if (this.onSend && (await this.onSend(frame)) === false) return;
    this.word = new DataView(frame.buffer).getUint16(0, true);
  }
}
const session = (device, options = {}) => createZaunkoenigSession(device, { timeoutMs: 1000, ...options });

test('both declared models register with the shared driver and permit actual Feature report sizes', async () => {
  for (const row of ZAUNKOENIG_CANDIDATES) {
    const device = new Device(row.productId);
    assert.equal(matchZaunkoenigAdapter(device).model, row.model);
    assert.equal(resolveMouseDriver(device).driver.id, 'zaunkoenig');
    assert.ok(
      ADAPTER_CANDIDATES.some(
        entry =>
          entry.vendorId === row.vendorId &&
          entry.productId === row.productId &&
          entry.adapterId === 'zaunkoenig-m2k-m3k-config'
      )
    );
    const connected = createMouseSession(device);
    const state = await connected.connect();
    assert.equal(state.model, row.model);
    assert.equal(state.dpi.current, 800);
    assert.equal(state.hardwareVerified, false);
    assert.equal(state.dpi.step, row.dpiStep);
    assert.equal(state.dpi.max, row.dpiMax);
    assert.deepEqual(device.gets, [2, 3, 3]);
    assert.equal(device.sends.length, 0);
    await connected.disconnect();
  }
  for (const bytes of [2, 4, 8]) {
    const device = new Device();
    device.collections[0].featureReports[1] = report(3, bytes);
    device.bodyLength = bytes;
    const connected = session(device);
    await connected.connect();
    await connected.setDpi(1600, confirm);
    assert.equal(device.sends[0].length, 4);
    await connected.disconnect();
  }
  const unknown = new Device();
  unknown.collections[0].featureReports.forEach(feature => (feature.items = []));
  assert.deepEqual(getZaunkoenigTransport(unknown), { versionReportBytes: null, configReportBytes: null });
  const connected = session(unknown);
  await connected.connect();
  await connected.disconnect();
});

test('descriptor matching rejects unknown IDs, missing channels, protected or conflicting reports without I/O', () => {
  for (const mutate of [
    d => (d.vendorId = 0x1532),
    d => (d.productId = 0xffff),
    d => (d.collections = []),
    d => (d.collections[0].usagePage = 1),
    d => d.collections[0].featureReports.pop(),
    d => (d.collections[0].featureReports[0].reportId = 1),
    d => (d.collections[0].featureReports[1] = report(3, 1)),
    d => (d.collections[0].featureReports[1].items[0].reportCount = NaN),
    d => (d.collections[0].featureReports[1].items[0].reportSize = 1),
    d => d.collections.push(channel()),
    d => d.collections[0].children.push({ ...channel(), usagePage: 7 }),
    d => d.collections[0].children.push(d.collections[0])
  ]) {
    const device = new Device();
    mutate(device);
    assert.equal(matchZaunkoenigAdapter(device), null);
    assert.throws(() => session(device));
    assert.equal(device.opens, 0);
  }
  const device = new Device();
  device.collections.unshift({
    usagePage: 1,
    usage: 2,
    featureReports: [],
    inputReports: [report(1, 8)],
    outputReports: [],
    children: []
  });
  assert.ok(matchZaunkoenigAdapter(device));
  assert.equal(device.gets.length, 0);
  assert.equal(matchZaunkoenigAdapter(null), null);
});

test('configuration masks preserve every unrelated bit and encode the model-specific CPI step', () => {
  for (const row of ZAUNKOENIG_CANDIDATES) {
    const lodCodes = Object.keys(row.lod).map(Number);
    let verified = 0;
    for (let word = 0; word <= 0xffff; word++) {
      if ((word & 511) >= row.dpiMax / row.dpiStep || !lodCodes.includes((word >>> 9) & 3)) continue;
      const decoded = codec.decodeZaunkoenigWord(word, row);
      const frame = codec.encodeZaunkoenigConfig(word, row);
      assert.equal(new DataView(frame.buffer).getUint16(0, true), word);
      assert.equal(frame[2] | frame[3], 0);
      const patched = codec.patchZaunkoenigConfig(decoded, row, { kind: 'dpi', value: 1600 });
      assert.equal(patched.word & 0xfe00, word & 0xfe00);
      assert.equal(patched.word & 511, row.productId === 0xa3cf ? 15 : 31);
      verified++;
    }
    assert.equal(verified, row.productId === 0xa3cf ? 7680 : 38400);
  }
  const row = candidate(0xa462),
    decoded = codec.decodeZaunkoenigWord(0xe20f, row);
  assert.equal(codec.patchZaunkoenigConfig(decoded, row, { kind: 'polling', value: 2000 }).word, 0xf20f);
  assert.equal(codec.patchZaunkoenigConfig(decoded, row, { kind: 'lod', value: 3 }).word, 0xe40f);
  assert.equal(
    codec.patchZaunkoenigConfig(decoded, row, { kind: 'angle-snapping', value: false }).word,
    0xa20f
  );
  assert.equal(
    codec.patchZaunkoenigConfig(decoded, row, { kind: 'swap-buttons', value: false }).word,
    0x620f
  );
});

test('firmware checks prevent premature I/O or settings publication', async () => {
  const old = new Device();
  old.version = 'parawizard new v0.7.9';
  const rejected = session(old);
  let states = 0;
  rejected.addEventListener('statechange', () => states++);
  await assert.rejects(rejected.connect(), /firmware/);
  assert.equal(states, 0);
  assert.deepEqual(old.gets, [2]);
  assert.equal(old.sends.length, 0);
  await rejected.disconnect();
  assert.equal(old.opened, false);
  for (const version of ['unrelated v0.8', 'parawizard new v0.80'])
    assert.throws(() => codec.decodeZaunkoenigVersion(versionView(version)), /firmware/);
  assert.throws(() => codec.decodeZaunkoenigVersion(viewOf(Uint8Array.from([3, 65, 0]))), /ID mismatch/);
  const device = new Device();
  const connected = session(device);
  await connected.connect();
  const reads = device.gets.length;
  await assert.rejects(connected.setDpi(1600), /confirmation/);
  await assert.rejects(connected.setPollingRate(1000, { confirm: false }), /confirmation/);
  assert.equal(device.gets.length, reads);
  assert.equal(device.sends.length, 0);
  await connected.disconnect();
});

test('M2K and M3K implement DPI, polling, LOD, angle snapping and button swap with independent readback', async () => {
  for (const pid of [0xa3cf, 0xa462]) {
    const device = new Device(pid);
    const connected = session(device);
    await connected.connect();
    const original = device.word;
    const changed = await connected.setDpi(1600, confirm);
    assert.equal(changed.dpi.current, 1600);
    assert.equal(device.word & 0xfe00, original & 0xfe00);
    assert.deepEqual([...device.sends[0]], [pid === 0xa3cf ? 15 : 31, original >>> 8, 0, 0]);
    assert.equal((await connected.setPollingRate(4000, confirm)).pollingRate.current, 4000);
    assert.equal((await connected.setLiftOffDistance(3, confirm)).liftOffDistance.current, 3);
    assert.equal((await connected.setAngleSnapping(true, confirm)).angleSnapping.current, true);
    const swapped = await connected.setSettingGroup('buttons', { swapButtons: 0 }, confirm);
    assert.equal(swapped.settingGroups[0].fields[0].current, 0);
    assert.equal(device.word & 0x2000, original & 0x2000, 'USB speed remains unchanged');
    assert.equal(device.sends.length, 5);
    assert.deepEqual(device.gets.slice(-3), [2, 3, 3]);
    assert.ok(device.sends.every(frame => frame[2] === 0 && frame[3] === 0));
    await connected.disconnect();
  }
});

test('full-speed devices show 1000 Hz and preserve inactive polling bits across no-ops and other writes', async () => {
  const device = new Device();
  device.word = 0x5a0f;
  const connected = session(device);
  const initial = await connected.connect();
  assert.deepEqual(initial.pollingRate, { current: 1000, options: [1000] });
  await connected.setPollingRate(1000, confirm);
  assert.equal(device.sends.length, 0);
  await assert.rejects(connected.setPollingRate(8000, confirm), /USB speed/);
  assert.equal(device.sends.length, 0);
  await connected.setDpi(1600, confirm);
  assert.equal(device.word & 0x3800, 0x1800);
  await connected.disconnect();
});

test('invalid inputs do no I/O and callers cannot mutate a captured edit or published limits', async () => {
  const device = new Device();
  const connected = session(device);
  const shown = await connected.connect();
  shown.dpi.max = 99999;
  shown.pollingRate.options.push(125);
  const reads = device.gets.length;
  for (const dpi of [0, 49, 75, 20050, NaN, Infinity])
    await assert.rejects(connected.setDpi(dpi, confirm), /DPI/);
  for (const hz of [125, 500, NaN]) await assert.rejects(connected.setPollingRate(hz, confirm), /Polling/);
  await assert.rejects(connected.setLiftOffDistance(4, confirm), /lift-off/);
  await assert.rejects(connected.setAngleSnapping(1, confirm), /boolean/);
  for (const values of [
    { swapButtons: 2 },
    { swapButtons: 0, highSpeedUsb: 1 },
    {},
    Object.create({ swapButtons: 1 })
  ])
    await assert.rejects(connected.setSettingGroup('buttons', values, confirm), /button/);
  assert.equal(device.gets.length, reads);
  assert.equal(device.sends.length, 0);
  const values = { swapButtons: 0 };
  const edit = connected.setSettingGroup('buttons', values, confirm);
  values.swapButtons = 1;
  const state = await edit;
  assert.equal(state.settingGroups[0].fields[0].current, 0);
  await connected.disconnect();
});

test('unchanged values skip SET and queued/stale edits require refresh before changing newer settings', async () => {
  const device = new Device();
  const connected = session(device);
  await connected.connect();
  await connected.setDpi(800, confirm);
  await connected.setLiftOffDistance(2, confirm);
  await connected.setAngleSnapping(false, confirm);
  assert.equal(device.sends.length, 0);
  const results = await Promise.allSettled([
    connected.setDpi(1600, confirm),
    connected.setPollingRate(4000, confirm)
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /requested/);
  assert.equal(device.sends.length, 1);
  device.word ^= 0x4000;
  await assert.rejects(connected.setPollingRate(4000, confirm), /displayed/);
  assert.equal(device.sends.length, 1);
  await connected.read();
  await connected.setPollingRate(4000, confirm);
  assert.equal(device.word & 0x4000, 0x4000);
  await connected.disconnect();
});

test('ignored SET, unrelated readback changes and malformed replies never publish success or retry writes', async () => {
  for (const mode of ['ignored', 'other-bit', 'wrong-id', 'short', 'unstable', 'firmware']) {
    const device = new Device();
    const connected = session(device);
    let states = 0;
    connected.addEventListener('statechange', () => states++);
    await connected.connect();
    device.onSend = frame => {
      if (mode === 'ignored') return false;
      if (mode === 'other-bit') {
        device.word = new DataView(frame.buffer).getUint16(0, true) ^ 0x8000;
        return false;
      }
      if (mode === 'firmware') device.version = 'parawizard new v0.7.0';
    };
    if (mode === 'wrong-id' || mode === 'short' || mode === 'unstable')
      device.onGet = id => {
        if (id !== 3 || !device.sends.length) return;
        if (mode === 'wrong-id') return viewOf(Uint8Array.from([2, 0, 0]));
        if (mode === 'short') return viewOf(Uint8Array.from([3, 0]));
        device.word ^= 0x8000;
      };
    await assert.rejects(connected.setDpi(1600, confirm));
    assert.equal(states, 1);
    assert.equal(device.sends.length, 1);
    await connected.disconnect();
    assert.equal(device.opened, false);
    await assert.rejects(connected.read());
    assert.equal(device.sends.length, 1);
  }
});

test('a Zaunkoenig value this build cannot read costs the settings, not the device', async () => {
  // The vendor page splits the two halves: deviceParseConfig masks and shifts the six
  // fields with no bound, no comparison and no throw; deviceBuildConfig throws for every
  // field, per productId. So the model range is a write rule and this read must survive it.
  const overRange = new Device();
  overRange.word = 0xa3f4; // M3K, CPI index 500 -> 25050 > 20000
  {
    const s = session(overRange);
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.dpi, undefined);
    assert.equal(state.telemetry.dpiX, undefined);
    assert.ok(
      state.featureIssues.some(issue => /CPI index 500/.test(issue.message)),
      JSON.stringify(state.featureIssues)
    );
    // Everything else in the same word is still published.
    assert.equal(state.pollingRate.current, 8000);
    assert.equal(state.liftOffDistance.current, 2);
    const word = overRange.word;
    await assert.rejects(s.setDpi(1600, confirm), /read-only/);
    await assert.rejects(s.setLiftOffDistance(2, confirm), /read-only/);
    assert.equal(overRange.word, word);
    assert.equal(overRange.sends.length, 0);
  }

  const unknownLod = new Device();
  unknownLod.word = 0xa60f; // M3K, lift-off code 3 has no mm value here
  {
    const state = await session(unknownLod).connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.liftOffDistance, undefined);
    assert.ok(state.featureIssues.some(issue => /lift-off code 3/.test(issue.message)));
    // The DPI came out of the same word and is unaffected.
    assert.equal(state.dpi.current, 800);
  }

  const m2k = new Device(0xa3cf);
  m2k.word = 0xa007; // M2K, lift-off code 0 is outside its 2/3
  {
    const state = await session(m2k).connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.liftOffDistance, undefined);
    assert.ok(state.featureIssues.some(issue => /lift-off code 0/.test(issue.message)));
  }
});

test('a device that stops decoding after display refuses the edit as stale and keeps the session', async () => {
  const d = new Device();
  const s = session(d);
  let disconnects = 0;
  s.addEventListener('disconnect', () => disconnects++);
  try {
    assert.equal((await s.connect()).writeMode, 'experimental-device');
    d.word = 0xa3f4; // M3K, CPI index 500 -> 25050 > 20000: the fresh read no longer decodes
    await assert.rejects(s.setDpi(1600, confirm), { code: 'stale', keepSession: true });
    assert.equal(d.sends.length, 0);
    assert.equal(disconnects, 0);
    assert.equal(d.opened, true);
    assert.equal((await s.read()).writeMode, 'read-only');
  } finally {
    await s.disconnect();
  }
});
