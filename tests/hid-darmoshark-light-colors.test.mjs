import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DarmosharkBatchDevice } from './helpers/darmoshark-batch-device.mjs';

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
const codec = await vite.ssrLoadModule('/lib/protocols/darmoshark-light-codec.ts');
const { createDarmosharkSession } = await vite.ssrLoadModule('/lib/protocols/darmoshark-session.ts');
const commands = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const evidence = JSON.parse(
  await readFile(new URL('./fixtures/darmoshark-model-definitions.json', import.meta.url), 'utf8')
);
const yes = { confirm: true },
  group = mode => `darmoshark-light-color-${mode}`,
  writes = d => d.sends.filter(q => q[0] === 5 && q[3] === 4);
export function colorDevice(pid = 0x073c, variant = 'dms_v2') {
  const d = new DarmosharkBatchDevice(pid, variant);
  for (const bank of d.banks)
    for (const [page, offset] of [
      [0, 7],
      [0, 35],
      [1, 4]
    ]) {
      bank.lightPages[page].set([0, 7, 9, 173, 0, 0, 20, 30, 40], offset);
    }
  return d;
}
const session = d => createDarmosharkSession(d, { timeoutMs: 200 });
const change = (s, mode, color = { r: 0, g: 128, b: 255 }) => s.setSettingGroup(group(mode), color, yes);

test('color record encoder matches literal OEM framing and changes only three bytes', () => {
  const pages = colorDevice().current.lightPages;
  for (const mode of [0, 2]) {
    const page = mode === 0 ? 0 : 1,
      offset = mode === 0 ? 7 : 4;
    const expected = new Uint8Array(64);
    expected.set([5, 0, 157, 4, mode, 0, 7, 9, 173, 0, 0, 0, 128, 255]);
    expected.set(pages[page].slice(offset + 9, offset + 28), 14);
    expected[63] = (161 - expected.slice(0, 63).reduce((a, b) => a + b, 0)) & 255;
    const result = codec.planDarmosharkLightColor(pages, mode, { r: 0, g: 128, b: 255 });
    assert.deepEqual(result.packet, expected);
    const after = structuredClone(pages);
    after[page].set([0, 128, 255], offset + 6);
    assert.deepEqual(result.expected, after);
    assert.deepEqual(codec.darmosharkLightColor(pages, mode), { r: 20, g: 30, b: 40 });
  }
});

for (const model of evidence.models.filter(row => Array.isArray(row.light)))
  test(`${model.sourceName} v2: both colors in all five profiles retain other records and active mode`, async () => {
    const d = colorDevice(model.productId),
      s = session(d),
      expected = structuredClone(d.banks);
    try {
      let state = await s.connect();
      for (let p = 0; p < 5; p++) {
        state = await s.setSettingGroup('darmoshark-profile', { profile: p + 1 }, yes);
        for (const mode of [0, 2]) {
          const color = { r: p, g: 128 + mode, b: 255 - p },
            cmd = { kind: 'settingGroup', groupId: group(mode), values: color };
          assert.equal(commands.canDispatchHardwareCommand(state, s, cmd), true);
          state = await commands.performHardwareCommand(s, cmd);
          expected[p].lightPages[mode === 0 ? 0 : 1].set(Object.values(color), mode === 0 ? 13 : 10);
          assert.deepEqual(d.banks, expected);
          assert.equal(state.telemetry.activeProfile, p + 1);
          assert.deepEqual(
            Object.fromEntries(
              state.settingGroups.find(g => g.id === group(mode)).fields.map(f => [f.key, f.current])
            ),
            color
          );
        }
      }
      assert.equal(writes(d).length, 10);
      assert.equal(d.settingsWrites().length, 0);
      assert.equal(d.sends.filter(q => q[0] === 5 && q[3] === 5).length, 0);
    } finally {
      await s.disconnect();
    }
  });

test('unknown record constants hide only their own color editor and never normalize opaque bytes', async () => {
  for (const field of [0, 1, 4, 5]) {
    const d = colorDevice();
    d.current.lightPages[0][7 + field] ^= 1;
    const s = session(d);
    try {
      const original = structuredClone(d.current.lightPages),
        state = await s.connect();
      assert.equal(
        state.settingGroups.some(g => g.id === group(0)),
        false
      );
      assert.equal(
        state.settingGroups.some(g => g.id === group(2)),
        true
      );
      assert.equal(
        state.settingGroups.some(g => g.id === 'darmoshark-light-mode'),
        true
      );
      const n = d.sends.length;
      await assert.rejects(change(s, 0));
      assert.equal(d.sends.length, n);
      await change(s, 2);
      assert.deepEqual(d.current.lightPages[0], original[0]);
      assert.equal((await s.setDpi(1250, yes)).dpi.current, 1250);
    } finally {
      await s.disconnect();
    }
  }
});

test('legacy and undeclared light modules remain excluded without new light I/O', async () => {
  for (const [pid, variant] of [
    [0x072d, 'dms_v2'],
    [0x0722, 'dms_v2'],
    [0x073c, 'dms']
  ]) {
    const d = colorDevice(pid, variant),
      s = session(d);
    try {
      const state = await s.connect();
      assert.equal(
        state.settingGroups.some(g => g.id.startsWith('darmoshark-light-color-')),
        false
      );
      const n = d.sends.length;
      await assert.rejects(change(s, 0));
      assert.equal(d.sends.length, n);
      assert.equal(
        d.sends.some(q => q[0] === 5),
        false
      );
    } finally {
      await s.disconnect();
    }
  }
});

test('invalid RGB, unsupported effect, missing consent and no-op cannot send a color write', async () => {
  const d = colorDevice(),
    s = session(d);
  try {
    await s.connect();
    const n = d.sends.length;
    for (const value of [
      null,
      {},
      [],
      { r: 0, g: 1 },
      { r: 0, g: 1, b: 2, extra: 0 },
      { r: -1, g: 0, b: 0 },
      { r: 256, g: 0, b: 0 },
      { r: 0.5, g: 0, b: 0 },
      { r: NaN, g: 0, b: 0 },
      { r: '0', g: 0, b: 0 }
    ])
      await assert.rejects(() => change(s, 0, value));
    await assert.rejects(() => s.setSettingGroup(group(0), { r: 1, g: 2, b: 3 }));
    for (const mode of [1, 3, -1, NaN])
      assert.throws(() => codec.planDarmosharkLightColor(d.current.lightPages, mode, { r: 0, g: 0, b: 0 }));
    assert.equal(d.sends.length, n);
    await change(s, 0, { r: 20, g: 30, b: 40 });
    assert.equal(writes(d).length, 0);
    assert.equal(d.saves().length, 0);
    const color = { r: 1, g: 2, b: 3 },
      pending = change(s, 0, color);
    color.r = 255;
    const next = await pending;
    assert.equal(next.settingGroups.find(g => g.id === group(0)).fields[0].current, 1);
  } finally {
    await s.disconnect();
  }
});

for (const fault of [
  'stale',
  'ignored',
  'ignored-save',
  'wrong-ack',
  'neighbor',
  'mode',
  'profile',
  'lost-readback',
  'cancel'
])
  test(`effect color ${fault} never publishes success or repeats a write`, async () => {
    const d = colorDevice(),
      s = session(d);
    let published = 0;
    s.addEventListener('statechange', () => published++);
    try {
      await s.connect();
      if (fault === 'stale') d.current.lightPages[1][25]++;
      if (fault === 'ignored') d.ignoreLight = true;
      if (fault === 'ignored-save') d.ignoreSave = true;
      if (fault === 'wrong-ack')
        d.onReply = (r, q) => {
          if (q[0] === 5 && q[3] === 4) r[3] = 5;
          return r;
        };
      if (fault === 'cancel')
        d.onRequest = q => {
          if (q[0] === 5 && q[3] === 4) s.cancel();
        };
      d.afterSave = () => {
        if (fault === 'neighbor') d.current.lightPages[1][25]++;
        if (fault === 'mode') d.current.lightPages[0][6] = 1;
        if (fault === 'profile') d.selected = 0;
        if (fault === 'lost-readback') d.onReply = (r, q) => (q[0] === 5 ? r.slice(0, 7) : r);
      };
      await assert.rejects(change(s, 0));
      assert.equal(published, 1);
      assert.equal(writes(d).length, fault === 'stale' ? 0 : 1);
      assert.equal(d.saves().length, ['stale', 'wrong-ack', 'cancel'].includes(fault) ? 0 : 1);
    } finally {
      await s.disconnect();
    }
  });

test('queued color edits remain bound to the original displayed profile and full light pages', async () => {
  const d = colorDevice(),
    s = session(d);
  try {
    await s.connect();
    const results = await Promise.allSettled([change(s, 0), change(s, 2)]);
    assert.deepEqual(
      results.map(r => r.status),
      ['fulfilled', 'rejected']
    );
    assert.equal(writes(d).length, 1);
    await s.read();
    const switched = await Promise.allSettled([
      s.setSettingGroup('darmoshark-profile', { profile: 1 }, yes),
      change(s, 2)
    ]);
    assert.deepEqual(
      switched.map(r => r.status),
      ['fulfilled', 'rejected']
    );
    assert.equal(writes(d).length, 1);
  } finally {
    await s.disconnect();
  }
});

test('unified lighting controls expose only the two stored colors with RGB byte bounds', async () => {
  const d = colorDevice(),
    s = session(d);
  try {
    const state = await s.connect();
    const groups = state.settingGroups.filter(g => g.id.startsWith('darmoshark-light-color-'));
    assert.equal(groups.length, 2);
    for (const g of groups) {
      assert.deepEqual(g.color, { r: 'r', g: 'g', b: 'b' });
      assert.ok(g.fields.every(f => f.min === 0 && f.max === 255 && f.step === 1));
    }
    const html = renderToStaticMarkup(
      React.createElement(HardwareControls, {
        ...hardwareControlsProps(),
        state,
        connected: true,
        initialTab: 'lighting',
        onApply() {},
        onApplyCommand() {}
      })
    );
    assert.match(html, /常亮颜色色值/);
    assert.match(html, /呼吸颜色色值/);
    assert.match(html, /value="#141e28"/);
  } finally {
    await s.disconnect();
  }
});
