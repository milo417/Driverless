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
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const { ENDGAME_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/endgame-candidates.ts');
const { createEndgameSession } = await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
const { canApplyHardwareCommand, canDispatchHardwareCommand, performHardwareCommand } =
  await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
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
class Device extends EventTarget {
  vendorId = 0x3367;
  productId = 0x1964;
  collections = [channel()];
  opened = false;
  sends = [];
  bytes = Uint8Array.from({ length: 1024 }, (_, i) => i % 251);
  constructor(pid = 0x1964) {
    super();
    this.productId = pid;
    this.bytes[5] = 8;
    this.bytes[9] = 1;
    this.bytes[12] = 0;
    this.bytes[14] = 3;
    this.bytes[111] = 0;
    this.bytes[113] = 0;
    const view = new DataView(this.bytes.buffer);
    for (let i = 0; i < 4; i++) {
      this.bytes[35 + 5 * i] = Number(i === 1);
      view.setUint16(36 + 5 * i, 400 * (i + 1), true);
      view.setUint16(38 + 5 * i, 400 * (i + 1) + (i === 1 ? 50 : 0), true);
    }
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, bytes) {
    this.sends.push({ id, bytes: Uint8Array.from(bytes) });
    if (id === 0xa0) this.bytes = bytes.slice(15, 1039);
  }
  async receiveFeatureReport(id) {
    const bytes = new Uint8Array(id === 0xa0 ? 1040 : 63);
    bytes[0] = 1;
    if (id === 0xa0) bytes.set(this.bytes, 15);
    return new DataView(bytes.buffer);
  }
}
const session = d => createEndgameSession(d, { timeoutMs: 1000 });
const groupId = stage => `endgame-dpi-${stage}-axes`;
const command = (stage, x, y) => ({ kind: 'settingGroup', groupId: groupId(stage), values: { x, y } });
function expectedAxes(bytes, stage, x, y) {
  const result = bytes.slice(),
    offset = 35 + (stage - 1) * 5,
    view = new DataView(result.buffer);
  result[offset] = Number(x !== y);
  view.setUint16(offset + 1, x, true);
  view.setUint16(offset + 3, y, true);
  return result;
}

for (const candidate of ENDGAME_CANDIDATES.slice(0, 1))
  test(`${candidate.model}: independent stored axes use the existing verified full transaction`, async () => {
    const d = new Device(candidate.productId),
      s = session(d);
    try {
      const before = await s.connect(),
        groups = before.settingGroups.filter(group => group.id.startsWith('endgame-dpi-'));
      assert.equal(groups.length, 3);
      assert.deepEqual(
        groups[1].fields.map(({ key, current }) => ({ key, current })),
        [
          { key: 'x', current: 800 },
          { key: 'y', current: 850 }
        ]
      );
      assert.equal(before.activeDpiStage, undefined);
      assert.equal(before.dpi, undefined);
      const cmd = command(2, 1600, 3200);
      assert.equal(canApplyHardwareCommand(before, cmd), true);
      assert.equal(canDispatchHardwareCommand(before, s, cmd), true);
      const expected = expectedAxes(d.bytes, 2, 1600, 3200),
        pending = s.setSettingGroup(cmd.groupId, cmd.values, { confirm: true });
      cmd.values.y = 6400;
      const next = (await pending).state;
      assert.deepEqual(next.telemetry.dpiStages[1], { x: 1600, y: 3200 });
      assert.deepEqual(d.bytes, expected);
      assert.deepEqual(
        d.sends.map(row => row.id),
        [0xa1, 0xa1, 0xa1, 0xa1, 0xa0, 0xa1, 0xa1]
      );
      assert.equal(d.sends[4].bytes[0], 0x11);
      assert.deepEqual(d.sends[4].bytes.slice(15, 1039), expected);
      const stores = d.sends.filter(row => row.id === 0xa0).length;
      await performHardwareCommand(s, command(2, 1600, 3200));
      assert.equal(d.sends.filter(row => row.id === 0xa0).length, stores);
      const linked = expectedAxes(expected, 2, 3200, 3200);
      await performHardwareCommand(s, command(2, 3200, 3200));
      assert.deepEqual(d.bytes, linked);
      assert.equal(d.bytes[40], 0);
      assert.equal(d.bytes[14], 3);
      assert.deepEqual(d.bytes.slice(50, 55), expected.slice(50, 55));
    } finally {
      await s.disconnect();
    }
  });

test('axes codec retains both native little-endian words and rejects unsupported stages or values', () => {
  const d = new Device(),
    payload = new Uint8Array(1040);
  payload[0] = 1;
  payload.set(d.bytes, 15);
  const config = codec.readEndgameConfig(payload, ENDGAME_CANDIDATES[0]);
  const packet = codec.encodeEndgameDpiAxes(config, ENDGAME_CANDIDATES[0], 1, 1250, 26000);
  assert.deepEqual([...packet.expected.slice(35, 40)], [1, 0xe2, 0x04, 0x90, 0x65]);
  assert.deepEqual(packet.expected, expectedAxes(d.bytes, 1, 1250, 26000));
  assert.deepEqual(config.bytes, d.bytes);
  for (const [stage, x, y] of [
    [0, 800, 800],
    [4, 800, 800],
    [1, 825, 800],
    [1, 800, NaN],
    [1, 800, 30000]
  ])
    assert.throws(() => codec.encodeEndgameDpiAxes(config, ENDGAME_CANDIDATES[0], stage, x, y));
});

test('fourth-stage split uses its own axes and preserves the different third-stage pair', () => {
  const d = new Device();
  d.bytes[14] = 4;
  const payload = new Uint8Array(1040);
  payload[0] = 1;
  payload.set(d.bytes, 15);
  const config = codec.readEndgameConfig(payload, ENDGAME_CANDIDATES[0]);
  const next = codec.encodeEndgameDpiAxes(config, ENDGAME_CANDIDATES[0], 4, 1600, 3200);
  assert.equal(next.expected[50], 1);
  assert.equal(next.expected[45], 0);
  assert.deepEqual(next.expected, expectedAxes(d.bytes, 4, 1600, 3200));
});

test('unknown/disabled groups, missing consent and model-specific steps reject before any I/O', async () => {
  const d = new Device(0x1978),
    s = session(d);
  try {
    const state = await s.connect(),
      sends = d.sends.length;
    assert.equal(canApplyHardwareCommand(state, command(1, 10010, 800)), false);
    for (const values of [
      null,
      [],
      {},
      { x: 800 },
      { x: 800, y: 800, extra: 0 },
      { x: 10010, y: 800 },
      { x: 800, y: 10040 },
      { x: 0, y: 800 }
    ])
      await assert.rejects(s.setSettingGroup(groupId(1), values, { confirm: true }));
    await assert.rejects(s.setSettingGroup(groupId(4), { x: 800, y: 800 }, { confirm: true }));
    await assert.rejects(s.setSettingGroup(groupId(1), { x: 800, y: 800 }));
    assert.equal(d.sends.length, sends);
    assert.equal(d.opened, true);
    assert.equal(canApplyHardwareCommand(state, command(1, 10050, 30000)), true);
  } finally {
    await s.disconnect();
  }
});

test('native axes groups render in the unified controls without inventing a running DPI stage', async () => {
  const d = new Device(0x1980),
    s = session(d);
  try {
    const state = await s.connect(),
      sends = d.sends.length,
      neverWrite = () => assert.fail('Rendering must not write');
    const render = extra =>
      visibleMarkup(
        renderToStaticMarkup(
          React.createElement(HardwareControls, {
            ...hardwareControlsProps(),
            state,
            connected: true,
            onApply: neverWrite,
            onApplyCommand: neverWrite,
            ...extra
          })
        )
      );
    const html = render({});
    assert.match(html, /存储档位 2 独立轴/);
    assert.match(html, /aria-label="档位 2 X"[^>]*value="800"/);
    assert.match(html, /aria-label="档位 2 Y"[^>]*value="850"/);
    assert.doesNotMatch(html, /存储档位 4 独立轴/);
    assert.equal(state.activeDpiStage, undefined);
    const locked = render({ busy: true });
    const axes = (locked.match(/<input\b[^>]*>/g) || []).filter(tag =>
      /aria-label="档位 [123] [XY]"/.test(tag)
    );
    assert.equal(axes.length, 6);
    assert.ok(axes.every(tag => tag.includes('disabled=""')));
    assert.equal(d.sends.length, sends);
  } finally {
    await s.disconnect();
  }
});
