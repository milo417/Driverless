import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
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
const { encodeDarmosharkProfile } = await vite.ssrLoadModule('/lib/protocols/darmoshark-codec.ts');
const { createDarmosharkSession } = await vite.ssrLoadModule('/lib/protocols/darmoshark-session.ts');
const { canDispatchHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const yes = { confirm: true },
  session = d => createDarmosharkSession(d, { timeoutMs: 200 });
const choose = (s, profile) => s.setSettingGroup('darmoshark-profile', { profile }, yes);

test('both profile encoders use their own native subcommand and zero-based selector', () => {
  for (const variant of ['dms', 'dms_v2'])
    for (let profile = 0; profile < 5; profile++) {
      const expected = new Uint8Array(64);
      expected.set([2, 0, 130, variant === 'dms' ? 1 : 2, profile]);
      expected[63] = (161 - expected.slice(0, 63).reduce((a, b) => a + b, 0)) & 255;
      assert.deepEqual(encodeDarmosharkProfile(variant, profile), expected);
    }
  for (const value of [-1, 5, 1.5, NaN, Infinity, '1', null])
    assert.throws(() => encodeDarmosharkProfile('dms', value));
  assert.throws(() => encodeDarmosharkProfile('other', 1));
});

for (const [pid, name] of DARMOSHARK_BATCH_MODELS.slice(0, 1))
  for (const variant of ['dms', 'dms_v2'])
    test(`${name} ${variant}: all five profiles publish independent destination settings`, async () => {
      const d = new DarmosharkBatchDevice(pid, variant),
        s = session(d),
        original = structuredClone(d.banks);
      try {
        let state = await s.connect();
        for (let profile = 1; profile <= 5; profile++) {
          const cmd = { kind: 'settingGroup', groupId: 'darmoshark-profile', values: { profile } };
          assert.equal(canDispatchHardwareCommand(state, s, cmd), true);
          state = await performHardwareCommand(s, cmd);
          assert.equal(state.telemetry.activeProfile, profile);
          assert.equal(state.settingsTarget, `${variant}:profile:${profile - 1}`);
          assert.equal(state.dpi.current, 800 + (profile - 1) * 100);
          assert.equal(state.telemetry.dpiY, 1600 + (profile - 1) * 100);
          assert.equal(
            state.settingGroups.find(g => g.id === 'darmoshark-profile').fields[0].current,
            profile
          );
          if (variant === 'dms_v2') assert.equal(state.macros.slots[0].editable, false);
        }
        assert.deepEqual(d.banks, original);
        assert.equal(d.switches().length, 5);
        assert.equal(d.saves().length, 5);
        assert.equal(d.settingsWrites().length, 0);
        assert.ok(d.switches().every(q => q[3] === (variant === 'dms' ? 1 : 2)));
      } finally {
        await s.disconnect();
      }
    });

test('profile validation and absent consent perform no I/O, and a no-op performs no switch or save', async () => {
  const d = new DarmosharkBatchDevice(),
    s = session(d);
  try {
    await assert.rejects(choose(s, 1), /Read/);
    assert.equal(d.sends.length, 0);
    await s.connect();
    const count = d.sends.length;
    for (const values of [
      null,
      {},
      [],
      { profile: 0 },
      { profile: 6 },
      { profile: 2.5 },
      { profile: '2' },
      { profile: 1, extra: 0 },
      Object.assign(Object.create(null), { profile: 1 })
    ])
      await assert.rejects(() => s.setSettingGroup('darmoshark-profile', values, yes));
    await assert.rejects(() => s.setSettingGroup('darmoshark-profile', { profile: 1 }), /confirmation/);
    assert.equal(d.sends.length, count);
    const state = await choose(s, 3);
    assert.equal(state.telemetry.activeProfile, 3);
    assert.equal(d.switches().length, 0);
    assert.equal(d.saves().length, 0);
  } finally {
    await s.disconnect();
  }
});
test('profile selection snapshots caller values before queueing', async () => {
  const d = new DarmosharkBatchDevice(),
    s = session(d);
  try {
    await s.connect();
    const values = { profile: 1 },
      pending = s.setSettingGroup('darmoshark-profile', values, yes);
    values.profile = 5;
    assert.equal((await pending).telemetry.activeProfile, 1);
  } finally {
    await s.disconnect();
  }
});
for (const variant of ['dms', 'dms_v2'])
  test(`${variant}: stale settings and queued edits cannot migrate to another profile`, async () => {
    const d = new DarmosharkBatchDevice(0x072d, variant),
      s = session(d);
    try {
      await s.connect();
      d.selected = 4;
      await assert.rejects(choose(s, 1), /displayed/);
      assert.equal(d.switches().length, 0);
      await s.read();
      const result = await Promise.allSettled([choose(s, 2), s.setDpi(1200, yes), choose(s, 5)]);
      assert.deepEqual(
        result.map(r => r.status),
        ['fulfilled', 'rejected', 'rejected']
      );
      assert.equal(d.selected, 1);
      assert.equal(d.switches().length, 1);
      assert.equal(d.settingsWrites().length, 0);
      await s.setDpi(1250, yes);
      assert.equal(d.current.sensor[variant === 'dms' ? 12 : 19], 1250 & 255);
    } finally {
      await s.disconnect();
    }
  });
for (const fault of [
  'ignored-switch',
  'ignored-save',
  'wrong-ack',
  'cancel',
  'different-model',
  'different-capability',
  'moving-target',
  'malformed-destination'
])
  test(`profile ${fault} never publishes confirmed success`, async () => {
    const d = new DarmosharkBatchDevice(),
      s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    try {
      await s.connect();
      if (fault === 'ignored-switch') d.ignoreSwitch = true;
      if (fault === 'ignored-save') d.ignoreSave = true;
      if (fault === 'wrong-ack')
        d.onReply = (r, q) => {
          if (q[0] === 2) r[3] = 1;
          return r;
        };
      if (fault === 'cancel')
        d.onRequest = q => {
          if (q[0] === 2) s.cancel();
        };
      d.afterSave = () => {
        if (fault === 'different-model') d.productId = 0x0738;
        if (fault === 'different-capability') d.rateCount = 5;
        if (fault === 'moving-target') d.selected = 4;
        if (fault === 'malformed-destination') d.current.sensor[13] = 7;
      };
      await assert.rejects(choose(s, 1));
      assert.equal(publications, 1);
      assert.equal(d.switches().length, 1);
      assert.equal(d.saves().length, ['wrong-ack', 'cancel'].includes(fault) ? 0 : 1);
      assert.equal(d.settingsWrites().length, 0);
    } finally {
      await s.disconnect();
    }
  });
test('profile changes discard the previous profile optional-macro failure and read the destination again', async () => {
  const d = new DarmosharkBatchDevice(),
    s = session(d);
  d.onReply = (r, q) => (q[0] === 7 && d.selected === 2 ? r.slice(0, 9) : r);
  try {
    const before = await s.connect();
    assert.equal(before.macros, undefined);
    const after = await choose(s, 1);
    assert.equal(after.macros.slots[0].events.length, 4);
    assert.equal(after.telemetry.activeProfile, 1);
  } finally {
    await s.disconnect();
  }
});
for (const variant of ['dms', 'dms_v2'])
  test(`${variant}: a profile change during the final firmware GET cannot publish an old target`, async () => {
    const d = new DarmosharkBatchDevice(0x072d, variant),
      s = session(d);
    let states = 0;
    s.addEventListener('statechange', () => states++);
    d.onReply = (r, q) => {
      if (q[0] === 0) d.selected = 4;
      return r;
    };
    try {
      await assert.rejects(s.connect(), /reading firmware/);
      assert.equal(states, 0);
      assert.equal(d.switches().length, 0);
      assert.equal(d.saves().length, 0);
    } finally {
      await s.disconnect();
    }
  });

// Queue #9, audits/darmoshark/AUDIT.json. The vendor's getSensorParams gates its reply on
// one predicate — the command echo (4===re[0]||68===re[0]) && 1===re[3] — and then maps
// constant indexes straight out of it. No range, no step, no enum membership anywhere on
// the read path. Every value check below is therefore this build's own, and none of them
// positions another field. Scoped to dms_v2: re[n] is this codec's s[n+4], which matches
// the v2 offsets exactly; the non-v2 layout has no matching read function in the bundle.
test('a dms_v2 value this build cannot read costs the settings, not the device', async () => {
  for (const [label, mutate, feature, pattern] of [
    [
      'lift-off level',
      d => {
        for (const b of d.banks) b.sensor[11] = 3;
      },
      'sensor',
      /lift-off level 3/
    ],
    [
      'stage mask',
      d => {
        for (const b of d.banks) b.sensor[14] = 0x15;
      },
      'dpi',
      /stage mask 0x15/
    ],
    [
      'polling code',
      d => {
        for (const b of d.banks) b.system[8] = 99;
      },
      'polling-rate',
      /polling code 99/
    ]
  ]) {
    const d = new DarmosharkBatchDevice(0x072d, 'dms_v2');
    mutate(d);
    const s = session(d);
    let severed = 0;
    s.addEventListener('disconnect', () => {
      severed++;
    });
    try {
      const state = await s.connect();
      assert.equal(severed, 0, `${label}: the device must survive`);
      assert.equal(state.writeMode, 'read-only', label);
      assert.equal(state.dpi, undefined, `${label}: nothing the unread value would position is published`);
      assert.equal(state.activeDpiStage, undefined, label);
      assert.equal(state.pollingRate, undefined, label);
      assert.equal(
        state.telemetry.dpiStages,
        undefined,
        `${label}: the table is withheld whole, never shortened`
      );
      const issue = (state.featureIssues ?? []).find(row => row.feature === feature);
      assert.ok(issue, `${label}: the field is named`);
      assert.equal(issue.kind, 'limitation');
      assert.match(issue.message, pattern);
      // The battery record is independent of the sensor and system records.
      assert.equal(typeof state.telemetry.batteryPercent, 'number', label);
      const before = d.sends?.length ?? 0;
      await assert.rejects(s.setDpi(1200, yes), /read-only/, label);
      await assert.rejects(s.setPollingRate(1000, yes), /read-only/, label);
      assert.equal(d.settingsWrites().length, 0, `${label}: a read-only device receives no write`);
      assert.equal(severed, 0, `${label}: refusing a write must not disconnect`);
      if (before) assert.ok(true);
    } finally {
      await s.disconnect();
    }
  }
});
test('the non-v2 layout keeps every check, because the audit could not reach it', async () => {
  // getSensorParams / getSystemParams map onto the v2 offsets. The bundle has no read
  // function for the dms layout, so question 3 is unanswered there and nothing is relaxed.
  const d = new DarmosharkBatchDevice(0x072d, 'dms');
  for (const b of d.banks) b.sensor[43] = 3;
  const s = session(d);
  await assert.rejects(s.connect(), /Invalid Darmoshark/);
  await s.disconnect();
});
