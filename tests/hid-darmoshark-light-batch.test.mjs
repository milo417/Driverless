import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { DarmosharkBatchDevice, DARMOSHARK_BATCH_MODELS } from './helpers/darmoshark-batch-device.mjs';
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
const c = await vite.ssrLoadModule('/lib/protocols/darmoshark-light-codec.ts');
const { createDarmosharkSession } = await vite.ssrLoadModule('/lib/protocols/darmoshark-session.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const { canDispatchHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const yes = { confirm: true },
  session = d => createDarmosharkSession(d, { timeoutMs: 200 }),
  writes = d => d.sends.filter(q => q[0] === 5 && q[3] === 5);
const change = (s, mode) => s.setSettingGroup('darmoshark-light-mode', { mode }, yes);
const admitted = DARMOSHARK_BATCH_MODELS.filter(([pid]) => ![0x072d, 0x0722].includes(pid));
test('lighting admission matches fourteen exact source definitions and never creates more models', () => {
  assert.deepEqual(
    c.DARMOSHARK_LIGHT_PIDS,
    admitted.map(([pid]) => pid)
  );
  const pages = new DarmosharkBatchDevice(0x073c).current.lightPages;
  for (const page of [0, 1]) {
    const expected = new Uint8Array(64);
    expected.set([5, page, 131, 1]);
    expected[63] = (161 - 137 - page) & 255;
    assert.deepEqual(c.encodeDarmosharkLightRead(page), expected);
  }
  for (const mode of [0, 1, 2, 3]) {
    const expected = new Uint8Array(64);
    expected.set([5, 0, 130, 5, mode]);
    expected[63] = (161 - 140 - mode) & 255;
    assert.deepEqual(c.encodeDarmosharkLightMode(mode), expected);
    const after = c.expectedDarmosharkLightMode(pages, mode);
    assert.equal(c.decodeDarmosharkLightMode(after), mode);
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 64; j++) assert.equal(after[i][j], i === 0 && j === 6 ? mode : pages[i][j]);
  }
  for (const value of [-1, 4, 1.5, NaN, '1', null]) assert.throws(() => c.encodeDarmosharkLightMode(value));
  for (const value of [-1, 2, 0.5, '0']) assert.throws(() => c.encodeDarmosharkLightRead(value));
  for (const mutate of [
    p => (p[0] = p[0].slice(0, 63)),
    p => (p[1][1] = 0),
    p => (p[0][0] = 69),
    p => (p[1][3] = 4),
    p => (p[0][6] = 99)
  ]) {
    const next = structuredClone(pages);
    mutate(next);
    assert.throws(() => c.decodeDarmosharkLightMode(next));
  }
});

test('M3XS Pro v2: each effect on each profile preserves all three mode records and other configurations', async () => {
  const d = new DarmosharkBatchDevice(0x073c),
    s = session(d),
    expected = structuredClone(d.banks);
  let sent = 0;
  try {
    let state = await s.connect();
    for (let p = 0; p < 5; p++) {
      state = await s.setSettingGroup('darmoshark-profile', { profile: p + 1 }, yes);
      for (const mode of [3, 0, 2, 1]) {
        const command = { kind: 'settingGroup', groupId: 'darmoshark-light-mode', values: { mode } };
        assert.equal(canDispatchHardwareCommand(state, s, command), expected[p].lightPages[0][6] !== mode);
        if (expected[p].lightPages[0][6] !== mode) sent++;
        state = await performHardwareCommand(s, command);
        expected[p].lightPages[0][6] = mode;
        assert.equal(state.settingGroups.find(g => g.id === command.groupId).fields[0].current, mode);
        assert.equal(state.telemetry.activeProfile, p + 1);
        assert.deepEqual(d.banks, expected);
      }
    }
    assert.equal(writes(d).length, sent);
    assert.equal(d.settingsWrites().length, 0);
    for (const q of writes(d)) assert.ok(q.slice(5, 63).every(v => v === 0));
  } finally {
    await s.disconnect();
  }
});
test('legacy layouts and the two null-light declarations never query or publish the new light mode', async () => {
  for (const [pid, variant] of [
    [0x072d, 'dms_v2'],
    [0x0722, 'dms_v2'],
    [0x073c, 'dms']
  ]) {
    const d = new DarmosharkBatchDevice(pid, variant),
      s = session(d);
    try {
      const state = await s.connect();
      assert.equal(
        state.settingGroups.some(g => g.id === 'darmoshark-light-mode'),
        false
      );
      const n = d.sends.length;
      await assert.rejects(change(s, 1));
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
for (const fault of ['unknown-mode', 'truncated', 'missing-page', 'wrong-sequence', 'changing'])
  test(`optional lighting ${fault} leaves DPI, profile selection and stored colors intact`, async () => {
    const d = new DarmosharkBatchDevice(0x073c),
      s = session(d);
    let lightReads = 0;
    d.onReply = (r, q) => {
      if (q[0] === 5 && q[3] === 1) {
        lightReads++;
        if (fault === 'unknown-mode' && q[1] === 0) r[6] = 99;
        if (fault === 'truncated') return r.slice(0, 8);
        if (fault === 'missing-page' && q[1] === 1) return null;
        if (fault === 'wrong-sequence') r[1] ^= 1;
        if (fault === 'changing' && lightReads === 3) r[15] ^= 1;
      }
      return r;
    };
    try {
      const state = await s.connect();
      assert.equal(state.dpi.current, 1000);
      assert.equal(
        state.settingGroups.some(g => g.id === 'darmoshark-light-mode'),
        false
      );
      assert.equal(
        state.featureIssues.some(i => i.feature === 'lighting'),
        true
      );
      const original = structuredClone(d.banks.map(b => b.lightPages));
      await s.setDpi(1250, yes);
      assert.deepEqual(
        d.banks.map(b => b.lightPages),
        original
      );
      assert.equal(writes(d).length, 0);
      d.onReply = undefined;
      const recovered = await s.read();
      assert.equal(
        recovered.settingGroups.some(g => g.id === 'darmoshark-light-mode'),
        true
      );
    } finally {
      await s.disconnect();
    }
  });
test('profile switching retries the new profile lighting after a prior optional failure', async () => {
  const d = new DarmosharkBatchDevice(0x073c),
    s = session(d);
  d.onReply = (r, q) => (q[0] === 5 && d.selected === 2 ? r.slice(0, 8) : r);
  try {
    const initial = await s.connect();
    assert.equal(
      initial.settingGroups.some(g => g.id === 'darmoshark-light-mode'),
      false
    );
    const next = await s.setSettingGroup('darmoshark-profile', { profile: 1 }, yes);
    assert.equal(next.settingGroups.find(g => g.id === 'darmoshark-light-mode').fields[0].current, 0);
  } finally {
    await s.disconnect();
  }
});
for (const fault of [
  'stale-mode',
  'stale-record',
  'ignored',
  'ignored-save',
  'neighbor',
  'profile',
  'wrong-ack',
  'cancel',
  'lost-readback'
])
  test(`lighting ${fault} never reports a confirmed change or retries a write`, async () => {
    const d = new DarmosharkBatchDevice(0x073c),
      s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    try {
      await s.connect();
      if (fault === 'stale-mode') d.current.lightPages[0][6] = 0;
      if (fault === 'stale-record') d.current.lightPages[1][9]++;
      if (fault === 'ignored') d.ignoreLight = true;
      if (fault === 'ignored-save') d.ignoreSave = true;
      if (fault === 'wrong-ack')
        d.onReply = (r, q) => {
          if (q[0] === 5 && q[3] === 5) r[3] = 4;
          return r;
        };
      if (fault === 'cancel')
        d.onRequest = q => {
          if (q[0] === 5 && q[3] === 5) s.cancel();
        };
      d.afterSave = () => {
        if (fault === 'neighbor') d.current.lightPages[1][9]++;
        if (fault === 'profile') d.selected = 0;
        if (fault === 'lost-readback') d.onReply = (r, q) => (q[0] === 5 ? r.slice(0, 7) : r);
      };
      await assert.rejects(change(s, 1));
      assert.equal(publications, 1);
      assert.equal(writes(d).length, fault.startsWith('stale') ? 0 : 1);
      assert.equal(
        d.saves().length,
        fault.startsWith('stale') || ['wrong-ack', 'cancel'].includes(fault) ? 0 : 1
      );
    } finally {
      await s.disconnect();
    }
  });
test('light mode invalid input, missing consent and same-value changes cannot write', async () => {
  const d = new DarmosharkBatchDevice(0x073c),
    s = session(d);
  try {
    await s.connect();
    const n = d.sends.length;
    for (const values of [
      null,
      {},
      [],
      { mode: 4 },
      { mode: -1 },
      { mode: 1.5 },
      { mode: '1' },
      { mode: 1, extra: 2 }
    ])
      await assert.rejects(() => s.setSettingGroup('darmoshark-light-mode', values, yes));
    await assert.rejects(() => s.setSettingGroup('darmoshark-light-mode', { mode: 1 }));
    assert.equal(d.sends.length, n);
    await change(s, 2);
    assert.equal(writes(d).length, 0);
    assert.equal(d.saves().length, 0);
    const values = { mode: 1 },
      p = s.setSettingGroup('darmoshark-light-mode', values, yes);
    values.mode = 3;
    assert.equal((await p).settingGroups.find(g => g.id === 'darmoshark-light-mode').fields[0].current, 1);
  } finally {
    await s.disconnect();
  }
});
test('queued lighting or profile edits cannot reuse the preceding result as their displayed baseline', async () => {
  const d = new DarmosharkBatchDevice(0x073c),
    s = session(d);
  try {
    await s.connect();
    const a = await Promise.allSettled([change(s, 1), change(s, 0)]);
    assert.deepEqual(
      a.map(r => r.status),
      ['fulfilled', 'rejected']
    );
    assert.equal(writes(d).length, 1);
    await s.read();
    const b = await Promise.allSettled([
      s.setSettingGroup('darmoshark-profile', { profile: 1 }, yes),
      change(s, 3)
    ]);
    assert.deepEqual(
      b.map(r => r.status),
      ['fulfilled', 'rejected']
    );
    assert.equal(writes(d).length, 1);
  } finally {
    await s.disconnect();
  }
});
test('unavailable lighting gets its own unified notice without enabling a control', async () => {
  const d = new DarmosharkBatchDevice(0x073c),
    s = session(d);
  d.onReply = (r, q) => (q[0] === 5 ? r.slice(0, 8) : r);
  try {
    const state = await s.connect();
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
    assert.match(html, /data-feature-issue="lighting"/);
    assert.match(html, /灯光读取失败/);
    assert.doesNotMatch(html, /鼠标灯效/);
  } finally {
    await s.disconnect();
  }
});
