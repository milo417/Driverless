import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { visibleMarkup } from './helpers/visible-markup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/zaunkoenig-codec.ts');
const { ZAUNKOENIG_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/zaunkoenig-candidates.ts');
const { createZaunkoenigSession } = await vite.ssrLoadModule('/lib/protocols/zaunkoenig-session.ts');
const { canApplyHardwareCommand, canDispatchHardwareCommand, performHardwareCommand } =
  await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const { canDispatchHardwareWrite, performHardwareWrite } = await vite.ssrLoadModule(
  '/lib/protocols/control-actions.ts'
);
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const report = (reportId, count) => ({ reportId, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({
  usagePage: 0xff00,
  usage: 1,
  children: [],
  inputReports: [],
  outputReports: [],
  featureReports: [report(2, 48), report(3, 4)]
});
const view = bytes => {
  const storage = new Uint8Array(bytes.length + 7);
  storage.set(bytes, 3);
  return new DataView(storage.buffer, 3, bytes.length);
};
const confirm = { confirm: true };
const request = mode => ({ kind: 'settingGroup', groupId: 'usb-speed', values: { mode } });

class Device extends EventTarget {
  vendorId = 0x0483;
  collections = [channel()];
  opened = false;
  sent = [];
  gets = [];
  constructor(productId) {
    super();
    this.productId = productId;
    this.word = productId === 0xa3cf ? 0xac07 : 0xaa0f;
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async receiveFeatureReport(id) {
    assert.equal(this.opened, true);
    this.gets.push(id);
    if (this.onGet) {
      const result = await this.onGet(id);
      if (result !== undefined) return result;
    }
    if (id === 2) return view(Uint8Array.from([2, ...new TextEncoder().encode('parawizard new v0.8.0'), 0]));
    assert.equal(id, 3);
    return view(Uint8Array.of(3, this.word & 255, this.word >>> 8, 0, 0));
  }
  async sendFeatureReport(id, data) {
    assert.equal(id, 3);
    assert.equal(data.length, 4);
    assert.equal(this.opened, true);
    const frame = Uint8Array.from(data);
    assert.deepEqual([...frame.slice(2)], [0, 0]);
    this.sent.push(frame);
    if (this.onSend && (await this.onSend(frame)) === false) return;
    this.word = frame[0] | (frame[1] << 8);
  }
}
const session = (device, options = {}) => createZaunkoenigSession(device, { timeoutMs: 200, ...options });
const never = () => assert.fail('Rendering must not write');
const render = (state, props = {}) =>
  visibleMarkup(
    renderToStaticMarkup(
      React.createElement(HardwareControls, {
        ...hardwareControlsProps(),
        state,
        connected: true,
        initialTab: 'performance',
        onApply: never,
        onApplyCommand: never,
        ...props
      })
    )
  );

for (const productId of [0xa3cf, 0xa462])
  test(`Zaunkoenig ${productId.toString(16)} completes all six source-listed settings through shared dispatch`, async () => {
    const d = new Device(productId),
      s = session(d);
    try {
      let state = await s.connect();
      for (const [kind, value] of [
        ['dpi', 1600],
        ['pollingRate', 2000],
        ['liftOffDistance', 3],
        ['angleSnapping', 1]
      ]) {
        assert.equal(canDispatchHardwareWrite(state, s, kind, value), true);
        state = await performHardwareWrite(s, kind, value);
      }
      const buttons = { kind: 'settingGroup', groupId: 'buttons', values: { swapButtons: 0 } };
      assert.equal(canDispatchHardwareCommand(state, s, buttons), true);
      state = await performHardwareCommand(s, buttons);
      assert.equal(canDispatchHardwareCommand(state, s, request(0)), true);
      state = await performHardwareCommand(s, request(0));
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.liftOffDistance.current, 3);
      assert.equal(state.angleSnapping.current, true);
      assert.equal(state.settingGroups.find(group => group.id === 'buttons').fields[0].current, 0);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(d.word & 0x1800, 0x1000);
      assert.equal(d.sent.length, 6);
      assert.equal(d.gets.length, 39);
      const performance = render(state),
        buttonPage = render(state, { initialTab: 'buttons' });
      for (const label of ['DPI', '回报率', '抬升高度', '直线修正', 'USB 速度配置'])
        assert.ok(performance.includes(label), label);
      assert.match(buttonPage, /交换左右键/);
    } finally {
      await s.disconnect();
    }
  });

test('Zaunkoenig USB mode modifies only bit 13 for every valid model configuration and keeps reset zero', () => {
  let configurations = 0;
  for (const candidate of ZAUNKOENIG_CANDIDATES) {
    for (let word = 0; word <= 0xffff; word++) {
      if (
        (word & 511) >= candidate.dpiMax / candidate.dpiStep ||
        !Object.hasOwn(candidate.lod, (word >>> 9) & 3)
      )
        continue;
      const current = codec.decodeZaunkoenigWord(word, candidate);
      for (const enabled of [false, true]) {
        const result = codec.patchZaunkoenigConfig(current, candidate, { kind: 'usb-speed', value: enabled });
        assert.equal(result.word, (word & 0xdfff) | (enabled ? 0x2000 : 0));
        assert.equal(result.word & 0xdfff, word & 0xdfff);
        assert.equal(result.pollingIndex, current.pollingIndex);
        const frame = codec.encodeZaunkoenigConfig(result.word, candidate);
        assert.deepEqual([...frame.slice(2)], [0, 0]);
      }
      configurations++;
    }
  }
  assert.equal(configurations, 46080);
});

for (const productId of [0xa3cf, 0xa462])
  test(`Zaunkoenig ${productId.toString(16)} switches USB configuration through unified dispatch and reads it back`, async () => {
    const d = new Device(productId),
      s = session(d);
    try {
      const initial = await s.connect(),
        original = d.word,
        command = request(0);
      assert.equal(initial.pollingRate.current, 4000);
      assert.equal(canApplyHardwareCommand(initial, command), true);
      assert.equal(canDispatchHardwareCommand(initial, s, command), true);
      const state = await performHardwareCommand(s, command);
      assert.equal(d.word, original & 0xdfff);
      assert.deepEqual(state.pollingRate, { current: 1000, options: [1000] });
      assert.equal(state.dpi.current, 800);
      assert.equal(state.hardwareVerified, false);
      assert.equal(d.sent.length, 1);
      assert.deepEqual(d.gets, [2, 3, 3, 2, 3, 3, 2, 3, 3]);
      const sent = d.sent.length;
      await s.setPollingRate(1000, confirm);
      assert.equal(d.sent.length, sent);
      await assert.rejects(s.setPollingRate(4000, confirm));
      assert.equal(d.sent.length, sent);
      const restored = await s.setSettingGroup('usb-speed', { mode: 1 }, confirm);
      assert.equal(d.word, original);
      assert.equal(restored.pollingRate.current, 4000);
      assert.equal(d.sent.length, 2);
    } finally {
      await s.disconnect();
    }
  });

test('Zaunkoenig USB mode validates before I/O and captures the requested value', async () => {
  const d = new Device(0xa462),
    s = session(d);
  try {
    await s.connect();
    const count = d.gets.length;
    for (const values of [
      null,
      {},
      [],
      { mode: -1 },
      { mode: 2 },
      { mode: '1' },
      { mode: 0, reset: 1 },
      Object.create({ mode: 1 })
    ])
      await assert.rejects(s.setSettingGroup('usb-speed', values, confirm));
    await assert.rejects(s.setSettingGroup('usb-speed', { mode: 0 }));
    assert.equal(d.gets.length, count);
    assert.equal(d.sent.length, 0);
    await s.setSettingGroup('usb-speed', { mode: 1 }, confirm);
    assert.equal(d.sent.length, 0);
    const values = { mode: 0 },
      pending = s.setSettingGroup('usb-speed', values, confirm);
    values.mode = 1;
    const state = await pending;
    assert.equal(state.pollingRate.current, 1000);
    assert.equal(d.word & 0x2000, 0);
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['stale', 'ignored', 'other-bit', 'disconnect', 'timeout'])
  test(`Zaunkoenig USB mode ${fault} leaves no false confirmation or automatic retry`, async () => {
    const d = new Device(0xa462),
      hid = new EventTarget(),
      s = session(d, { hidApi: hid, timeoutMs: 200 });
    let states = 0;
    s.addEventListener('statechange', () => states++);
    try {
      await s.connect();
      if (fault === 'stale') d.word ^= 0x4000;
      d.onSend = frame => {
        if (fault === 'ignored') return false;
        if (fault === 'other-bit') {
          d.word = (frame[0] | (frame[1] << 8)) ^ 0x8000;
          return false;
        }
        if (fault === 'disconnect') {
          hid.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
          return false;
        }
      };
      if (fault === 'timeout') d.onGet = () => (d.sent.length ? new Promise(() => {}) : undefined);
      await assert.rejects(s.setSettingGroup('usb-speed', { mode: 0 }, confirm));
      assert.equal(states, 1);
      assert.equal(d.sent.length, fault === 'stale' ? 0 : 1);
    } finally {
      await s.disconnect();
    }
  });

test('Zaunkoenig queued polling edit does not adopt the changed USB mode', async () => {
  const d = new Device(0xa462),
    s = session(d);
  try {
    await s.connect();
    const result = await Promise.allSettled([
      s.setSettingGroup('usb-speed', { mode: 0 }, confirm),
      s.setPollingRate(8000, confirm)
    ]);
    assert.equal(result[0].status, 'fulfilled');
    assert.equal(result[1].status, 'rejected');
    assert.equal(d.sent.length, 1);
    assert.equal(d.word & 0x1800, 0x0800);
  } finally {
    await s.disconnect();
  }
});

test('Zaunkoenig native USB choices render through shared settings with an explicit save and busy lock', async () => {
  const d = new Device(0xa462),
    s = session(d);
  try {
    const state = await s.connect(),
      html = render(state),
      sent = d.sent.length;
    assert.match(html, /USB 速度配置/);
    assert.match(html, /全速（1000 Hz）/);
    assert.match(html, /高速/);
    assert.match(html, /不会自动重试写入/);
    assert.match(html, /保存/);
    const locked = render(state, { busy: true });
    const controls = (locked.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || []).filter(
      button => button.includes('全速（1000 Hz）') || />高速<\/button>/.test(button)
    );
    assert.equal(controls.length, 2);
    assert.ok(controls.every(button => /^<button\b[^>]*disabled=""/.test(button)));
    assert.equal(d.sent.length, sent);
  } finally {
    await s.disconnect();
  }
});
