import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createServer } from 'vite';
import { classicDeviceFixture, makeFrame } from './helpers/compx-classic-device.mjs';
const vite = await createServer({
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/compx-classic-macros.ts');
const { createCompxSession } = await vite.ssrLoadModule('/lib/protocols/compx-session.ts');
const { COMPX_CONFIG_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/compx-candidates.ts');
const { canApplyHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const Device = classicDeviceFixture(COMPX_CONFIG_CANDIDATES);
const setup = (dialect = 'lamzu') => {
  const d = new Device();
  if (dialect === 'wlmouse') {
    d.vendorId = 0x36a7;
    d.productId = 0xa883;
  }
  const s = createCompxSession(d, { timeoutMs: 1000 });
  s.pause = async () => {};
  return { d, s };
};
const events = [
  { type: 'key', usage: 4, pressed: true },
  { type: 'delay', milliseconds: 50 },
  { type: 'key', usage: 4, pressed: false }
];
for (const dialect of ['lamzu', 'wlmouse']) {
  test(`${dialect} independently encoded frames and event tags`, () => {
    assert.deepEqual(
      [...codec.encodeClassicMacroOperation({ operation: 'allocate', slot: 2, size: 123 }, dialect)].slice(
        0,
        12
      ),
      [0, 0, 2, 6, 4, 1, 0, 2, 0, 0, 0, 123]
    );
    assert.deepEqual(
      [
        ...codec.encodeClassicMacroOperation(
          { operation: 'write', slot: 2, offset: 51, data: [2, 4] },
          dialect
        )
      ].slice(0, 15),
      [0, 0, 2, 9, 4, 3, 0, 2, 0, 0, 0, 51, 2, 2, 4]
    );
    assert.deepEqual(
      [...codec.encodeClassicMacroBinding(3, 5, { slot: 2, mode: 'repeat', repeat: 4 }, dialect)].slice(
        0,
        14
      ),
      [0, 0, 2, 8, 3, 0, 3, 5, 0, 16, 3, 0, 2, 4]
    );
    assert.deepEqual(codec.encodeClassicMacroEvents(events, dialect), [2, 4, 32, 50, 3, 4]);
    assert.deepEqual(codec.decodeClassicMacroEvents([2, 4, 33, 0, 50, 3, 4], dialect), events);
    assert.equal(codec.decodeClassicMacroEvents([255, 4], dialect), undefined);
    assert.throws(() =>
      codec.encodeClassicMacroOperation({ operation: 'read', slot: 1, offset: 0, count: 51 }, dialect)
    );
    assert.throws(() =>
      codec.encodeClassicMacroOperation({ operation: 'allocate', slot: 5, size: 1 }, dialect)
    );
  });
  test(`${dialect} upload chunks, bind twice, preserve references, unbind and delete`, async () => {
    const { d, s } = setup(dialect);
    try {
      let state = await s.connect();
      assert.equal(state.macros.slots.length, dialect === 'lamzu' ? 3 : 4);
      assert.equal(state.macros.slots[0].byteLength, 6);
      assert.equal(state.telemetry.classicMacroStore.bindings.length, 15);
      const upload = Array(33).fill(events).flat();
      state = (await s.setMacro(2, upload, { confirm: true })).state;
      assert.deepEqual(state.macros.slots[1].events, upload);
      const writes = d.writes.filter(q => q[4] === 4);
      assert.equal(writes.filter(q => q[5] === 1).length, 1);
      assert.deepEqual(
        writes.filter(q => q[5] === 3).map(q => q[12]),
        [51, 51, 51, 45]
      );
      for (const q of writes.filter(q => q[5] === 3)) {
        const i = d.sends.indexOf(q),
          next = d.sends.findIndex((p, j) => j > i && p[4] === 4 && p[5] === 3);
        assert.ok(d.sends.slice(i + 1, next === -1 ? undefined : next).some(p => p[4] === 4 && p[5] === 131));
      }
      state = (await s.setMacroBinding(4, { slot: 2, mode: 'hold', repeat: 1 }, { confirm: true })).state;
      assert.equal(state.macros.slots[1].editable, true);
      assert.equal(state.macros.slots[1].deletable, false);
      assert.equal(
        canApplyHardwareCommand(state, {
          kind: 'macroBinding',
          button: 5,
          binding: { slot: 2, mode: 'repeat', repeat: 3 }
        }),
        true
      );
      state = (await s.setMacroBinding(5, { slot: 2, mode: 'repeat', repeat: 3 }, { confirm: true })).state;
      assert.equal(state.macros.slots[1].references, 2);
      state = (await s.setMacro(2, events, { confirm: true })).state;
      assert.deepEqual(state.macros.slots[1].events, events);
      assert.equal(state.macros.slots[1].references, 2);
      const count = d.writes.length;
      await assert.rejects(s.deleteMacro(2, { confirm: true }), /Unbind/);
      assert.equal(d.writes.length, count);
      await s.setButtonAction(4, 'mouse.back', { confirm: true });
      state = (await s.setButtonAction(5, 'mouse.forward', { confirm: true })).state;
      assert.equal(state.macros.slots[1].editable, true);
      state = (await s.deleteMacro(2, { confirm: true })).state;
      assert.equal(state.macros.slots[1].byteLength, 0);
      assert.deepEqual(state.macros.slots[0].events, events);
      await assert.rejects(s.setMacroBinding(1, { slot: 1, mode: 'hold', repeat: 1 }, { confirm: true }));
    } finally {
      await s.disconnect();
    }
  });
  test(`${dialect} referenced content can be replaced while opaque slots remain preserved`, async () => {
    const { d, s } = setup(dialect);
    d.otherProfiles[3][4] = { id: 5, type: 17, data: [0, 1] };
    d.macros.set(2, [255, 1]);
    try {
      const state = await s.connect();
      assert.equal(state.macros.slots[0].references, 1);
      assert.equal(state.macros.slots[0].editable, true);
      assert.equal(state.macros.slots[0].deletable, false);
      assert.equal(state.macros.slots[1].events, undefined);
      assert.equal(state.macros.slots[1].editable, false);
      assert.equal(state.macros.slots[2].editable, true);
      await s.setMacro(3, events, { confirm: true });
      await s.setMacro(
        1,
        [
          { type: 'key', usage: 5, pressed: true },
          { type: 'key', usage: 5, pressed: false }
        ],
        { confirm: true }
      );
      assert.deepEqual(d.otherProfiles[3][4], { id: 5, type: 17, data: [0, 1] });
      assert.deepEqual(d.macros.get(2), [255, 1]);
    } finally {
      await s.disconnect();
    }
  });
  test(`${dialect} optional macro status does not erase basic controls or invent empty data`, async () => {
    const { d, s } = setup(dialect);
    d.macroFault = q => makeFrame(q, [], 0xa3);
    try {
      const state = await s.connect();
      assert.ok(state.dpi);
      assert.ok(state.sleepTimeout);
      assert.ok(state.buttonActions);
      assert.equal(state.macros.slots.length, 0);
      assert.equal(state.featureIssues[0].feature, 'macros');
      assert.match(state.featureIssues[0].message, /0xa3/);
      await s.setDpi(1800, { confirm: true });
    } finally {
      await s.disconnect();
    }
  });
}
test('stale content, hidden-profile drift and caller mutation are detected before macro SET', async () => {
  for (const kind of ['contents', 'reference']) {
    const { d, s } = setup();
    try {
      await s.connect();
      if (kind === 'contents') d.macros.set(3, [2, 5]);
      else d.otherProfiles[2][4] = { id: 5, type: 17, data: [0, 3] };
      await assert.rejects(s.setMacro(3, events, { confirm: true }), /changed/);
      assert.equal(d.writes.length, 0);
    } finally {
      await s.disconnect();
    }
  }
  const { d, s } = setup();
  try {
    await s.connect();
    const binding = { slot: 1, mode: 'repeat', repeat: 2 },
      pending = s.setMacroBinding(4, binding, { confirm: true });
    binding.slot = 3;
    await pending;
    assert.deepEqual(d.settings.buttonAssignments[3].data, [0, 1, 2]);
  } finally {
    await s.disconnect();
  }
});
test('ignored upload, torn reads and cancellation never retry a SET or publish guessed content', async () => {
  const { d, s } = setup();
  try {
    await s.connect();
    d.ignoreWrites = true;
    await assert.rejects(s.setMacro(2, events, { confirm: true }), /allocation readback/);
    assert.equal(d.writes.length, 1);
    assert.equal(d.writes[0][5], 1);
    assert.equal(d.opened, false);
  } finally {
    await s.disconnect();
  }
  const torn = setup();
  let reads = 0;
  torn.d.macroGetHook = q => {
    if (q[5] === 131 && q[7] === 1 && ++reads === 1) torn.d.macros.set(1, [2, 5, 32, 50, 3, 5]);
  };
  try {
    await assert.rejects(torn.s.connect(), /changed during/);
    assert.equal(torn.d.writes.length, 0);
  } finally {
    await torn.s.disconnect();
  }
  const cancelled = setup();
  try {
    await cancelled.s.connect();
    cancelled.s.cancel();
    await assert.rejects(cancelled.s.setMacro(2, events, { confirm: true }));
    assert.equal(cancelled.d.writes.length, 0);
  } finally {
    await cancelled.s.disconnect();
  }
});

test('malformed event input never becomes deletion and an existing macro cannot bypass primary-click repair', async () => {
  const { d, s } = setup();
  try {
    await s.connect();
    for (const value of [undefined, null, false, 0, '', {}])
      await assert.rejects(s.setMacro(1, value, { confirm: true }));
    assert.equal(d.writes.length, 0);
    assert.deepEqual(d.macros.get(1), [2, 4, 32, 50, 3, 4]);
  } finally {
    await s.disconnect();
  }
  const noLeft = setup();
  noLeft.d.settings.buttonAssignments[0] = { id: 1, type: 17, data: [0, 1] };
  try {
    await noLeft.s.connect();
    await assert.rejects(
      noLeft.s.setMacroBinding(1, { slot: 1, mode: 'repeat', repeat: 2 }, { confirm: true }),
      /left-click/
    );
    assert.equal(noLeft.d.writes.length, 0);
  } finally {
    await noLeft.s.disconnect();
  }
  const large = setup();
  large.d.macros.set(2, Array(4092).fill(0));
  try {
    const state = await large.s.connect();
    assert.ok(state.macros.slots.every(slot => !slot.editable));
    await assert.rejects(large.s.setMacro(3, events, { confirm: true }));
    assert.equal(large.d.writes.length, 0);
  } finally {
    await large.s.disconnect();
  }
});

test('acknowledged unknown profile bindings cannot masquerade as a complete reference map', async () => {
  const { d, s } = setup();
  d.otherProfiles[3][4] = { id: 5, type: 255, data: Array(10).fill(0) };
  try {
    const state = await s.connect();
    assert.ok(state.macros.slots.every(slot => !slot.editable));
    assert.equal(state.featureIssues[0].feature, 'macros');
    await assert.rejects(s.setMacro(2, events, { confirm: true }));
    assert.equal(d.writes.length, 0);
  } finally {
    await s.disconnect();
  }
});

test('classic references to empty, opaque or unread macros remain visible and can be explicitly unbound', async () => {
  for (const dialect of ['lamzu', 'wlmouse'])
    for (const kind of ['empty', 'opaque', 'unread']) {
      const { d, s } = setup(dialect);
      d.settings.buttonAssignments[3] = { id: 4, type: 17, data: [0, 1] };
      d.macros.set(1, kind === 'empty' ? [] : [255, 1]);
      if (kind === 'unread') d.macroFault = q => makeFrame(q, [], 0xa3);
      try {
        const state = await s.connect(),
          row = state.buttonActions.buttons.find(b => b.id === 4);
        assert.equal(row.current, 'macro.binding');
        assert.equal(row.macro.slot, 1);
        assert.equal(
          canApplyHardwareCommand(state, { kind: 'buttonAction', button: 4, actionId: 'mouse.back' }),
          true
        );
        assert.equal(
          canApplyHardwareCommand(state, {
            kind: 'macroBinding',
            button: 5,
            binding: { slot: 1, mode: 'hold', repeat: 1 }
          }),
          false
        );
        const after = (await s.setButtonAction(4, 'mouse.back', { confirm: true })).state;
        assert.equal(after.buttonActions.buttons.find(b => b.id === 4).current, 'mouse.back');
        assert.deepEqual(d.macros.get(1), kind === 'empty' ? [] : [255, 1]);
        assert.equal(d.writes.length, 1);
        assert.equal(d.writes[0][4], 3);
      } finally {
        await s.disconnect();
      }
    }
});
