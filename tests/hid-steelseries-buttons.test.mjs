import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AeroxDevice } from './helpers/steelseries-aerox-device.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  envDir: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }
});
after(() => vite.close());
const buttons = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-buttons.ts');
await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-codec.ts');
const { createMouseSession } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { canApplyHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/steelseries-aerox-buttons.json', import.meta.url), 'utf8')
);
const original = () => Uint8Array.from(fixture.records.flat());
const frame = (...data) => {
  const out = new Uint8Array(64);
  out.set(data);
  return out;
};
const command = (button, actionId) => ({ kind: 'buttonAction', button, actionId });
const consent = { confirm: true };
const device = () => {
  const d = new AeroxDevice();
  d.buttonBytes = original();
  return d;
};
const session = d => createMouseSession(d, { timeoutMs: 200, hidApi: new EventTarget() });

function readWindows(d) {
  const set = d.sent.findIndex(row => row[0] === 0x2a),
    save = d.sent.findIndex(row => row[0] === 0x11);
  assert.ok(set >= 0 && save > set);
  for (const slice of [d.sent.slice(0, set), d.sent.slice(set + 1, save), d.sent.slice(save + 1)]) {
    assert.ok(slice.filter(row => row[0] === 0xaa).length >= 2);
    for (const id of [0xad, 0xae, 0xab, 0xa3]) assert.ok(slice.filter(row => row[0] === id).length >= 2);
  }
}

test('AA decoder retains all 40 bytes and rejects bad framing or nonzero trailing bytes', () => {
  const bytes = frame(0xaa, ...original());
  assert.deepEqual(buttons.decodeAeroxButtons(bytes), original());
  const copy = buttons.decodeAeroxButtons(bytes);
  copy[2] ^= 1;
  assert.equal(bytes[3], original()[2]);
  for (const bad of [bytes.slice(0, 41), frame(0x2a, ...original()), frame(0, 0xaa, ...original())])
    assert.throws(() => buttons.decodeAeroxButtons(bad));
  bytes[63] = 1;
  assert.throws(() => buttons.decodeAeroxButtons(bytes));
});

test('2A encoder changes only one function byte, preserving parameters, seven other records and config', () => {
  const config = device().snapshot(),
    before = structuredClone(config);
  const edit = buttons.encodeAeroxButton(config, fixture.edit.button, fixture.edit.actionId);
  const expected = original();
  expected[10] = 5;
  assert.deepEqual(edit.frame, frame(0x2a, ...expected));
  assert.deepEqual(edit.expected.buttons, expected);
  assert.deepEqual(config, before);
  assert.deepEqual(edit.expected.table, before.table);
  assert.equal(edit.expected.pollingCode, before.pollingCode);
  assert.equal(edit.expected.brightness, before.brightness);
  edit.expected.buttons[0] = 255;
  assert.deepEqual(config, before);
});

test('buttons expose six physical targets, five mouse actions, and an opaque unimplemented current action', () => {
  const capability = buttons.aeroxButtonCapabilities(original());
  assert.equal(capability.buttons.length, 6);
  assert.equal(capability.actions.length, 5);
  assert.equal(capability.buttons[2].current, 'raw:51');
  assert.equal(capability.keyboard, undefined);
  assert.equal(capability.macro, undefined);
  assert.deepEqual(capability.buttons[0].options, ['mouse:left']);
  assert.ok(capability.buttons.slice(1).every(row => row.options.length === 5));
});

test('left-click preservation counts only physical buttons, never a wheel mapping', () => {
  const config = device().snapshot();
  assert.throws(() => buttons.encodeAeroxButton(config, 1, 'mouse:right'), /left-click/);
  config.buttons[0] = 0x51;
  config.buttons[30] = 1;
  assert.throws(() => buttons.encodeAeroxButton(config, 2, 'mouse:middle'), /left-click/);
  const restored = buttons.encodeAeroxButton(config, 3, 'mouse:left');
  assert.equal(restored.expected.buttons[10], 1);
  assert.ok(
    buttons
      .aeroxButtonCapabilities(config.buttons)
      .buttons.every(row => row.options.length === 1 && row.options[0] === 'mouse:left')
  );
});

test('button codec rejects unknown actions, wheel targets, invalid indices and incomplete source tables', () => {
  for (const value of [0, 7, 8, 1.5, NaN, '3', null])
    assert.throws(() => buttons.encodeAeroxButton(device().snapshot(), value, 'mouse:left'));
  for (const value of ['raw:51', 'keyboard', 'macro', 'dpi', 'wheel:up', 1, null])
    assert.throws(() => buttons.encodeAeroxButton(device().snapshot(), 3, value));
  for (const bytes of [new Uint8Array(30), new Uint8Array(41), [], null])
    assert.throws(() =>
      buttons.encodeAeroxButton({ ...device().snapshot(), buttons: bytes }, 3, 'mouse:left')
    );
});

test('formal factory reads AA independently and shared button command verifies live and saved settings', async () => {
  const d = device(),
    s = session(d),
    before = d.snapshot();
  try {
    const initial = await s.connect();
    assert.equal(initial.buttonActions.buttons[2].current, 'raw:51');
    assert.equal(canApplyHardwareCommand(initial, command(3, 'mouse:forward')), true);
    assert.equal(canApplyHardwareCommand(initial, command(1, 'mouse:right')), false);
    assert.equal(canApplyHardwareCommand(initial, command(7, 'mouse:left')), false);
    const state = (await performHardwareCommand(s, command(3, 'mouse:forward'))).state;
    assert.equal(state.buttonActions.buttons[2].current, 'mouse:forward');
    const expected = original();
    expected[10] = 5;
    assert.deepEqual(d.buttonBytes, expected);
    assert.deepEqual(d.persisted.buttons, expected);
    assert.deepEqual(d.snapshot().table, before.table);
    assert.equal(d.poll, before.pollingCode);
    assert.equal(d.brightness, before.brightness);
    assert.deepEqual(
      d.writes().map(row => row[0]),
      [0x2a, 0x11]
    );
    readWindows(d);
    assert.equal(state.hardwareVerified, false);
  } finally {
    await s.disconnect();
  }
});

test('unchanged mouse action never normalizes nonzero parameters and never saves', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    await s.setButtonAction(2, 'mouse:right', consent);
    assert.deepEqual(d.buttonBytes, original());
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});

test('session consent and invalid requests fail with zero additional I/O', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    const sent = d.sent.length;
    await assert.rejects(s.setButtonAction(3, 'mouse:left'), /confirmation/);
    for (const [id, action] of [
      [1, 'mouse:right'],
      [7, 'mouse:left'],
      [0, 'mouse:left'],
      [3, 'raw:51']
    ])
      await assert.rejects(s.setButtonAction(id, action, consent));
    assert.equal(d.sent.length, sent);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});

test('a stale hidden wheel parameter stops remapping before SET', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    d.buttonBytes[39] ^= 1;
    await assert.rejects(s.setButtonAction(3, 'mouse:left', consent), /since display/);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});

test('button changes are included in preflight for existing DPI writes', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    d.buttonBytes[1] ^= 1;
    await assert.rejects(s.setDpi(1600, consent), /since display/);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['ignored', 'live-parameter', 'post-save'])
  test(`button ${fault} prevents optimistic publication`, async () => {
    const d = device(),
      s = session(d);
    let states = 0;
    s.addEventListener('statechange', () => states++);
    try {
      await s.connect();
      if (fault === 'ignored') d.ignoreSettings.add(0x2a);
      d.onReply = (_reply, request) => {
        if (request[0] === (fault === 'post-save' ? 0x11 : 0x2a) && fault !== 'ignored')
          d.buttonBytes[39] ^= 1;
      };
      await assert.rejects(s.setButtonAction(3, 'mouse:left', consent), /readback mismatch/);
      assert.equal(states, 1);
      assert.equal(d.saveCalls, fault === 'post-save' ? 1 : 0);
      assert.equal(d.sent.filter(row => row[0] === 0x2a).length, 1);
      assert.equal((await s.read()).buttonActions.buttons.length, 6);
    } finally {
      await s.disconnect();
    }
  });

test('well-framed optional numeric failures do not disable button remapping', async () => {
  const d = device(),
    s = session(d);
  d.poll = 9;
  d.brightness = 101;
  try {
    await s.connect();
    const state = (await s.setButtonAction(3, 'mouse:left', consent)).state;
    assert.equal(state.buttonActions.buttons[2].current, 'mouse:left');
    assert.equal(state.pollingRate, undefined);
    assert.deepEqual(
      state.featureIssues.map(row => row.feature),
      ['polling-rate', 'lighting']
    );
    assert.equal(d.poll, 9);
    assert.equal(d.brightness, 101);
  } finally {
    await s.disconnect();
  }
});

test('queued remaps cannot adopt a previously submitted edit silently', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    const results = await Promise.allSettled([
      s.setButtonAction(3, 'mouse:left', consent),
      s.setButtonAction(4, 'mouse:right', consent)
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.buttonBytes[15], 4);
    assert.deepEqual(
      d.writes().map(row => row[0]),
      [0x2a, 0x11]
    );
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['short', 'padding', 'timeout'])
  test(`AA ${fault} is a transport failure, with no writes or cached substitute`, async () => {
    const d = device(),
      s = session(d);
    d.onReply = (reply, request) => {
      if (request[0] !== 0xaa) return;
      if (fault === 'timeout') return false;
      if (fault === 'padding') reply[63] = 1;
      if (fault === 'short') {
        d.emitReply(reply.slice(0, 41));
        return false;
      }
    };
    try {
      await assert.rejects(s.connect());
      assert.equal(d.writes().length, 0);
      const sent = d.sent.length;
      await assert.rejects(s.read());
      assert.equal(d.sent.length, sent);
    } finally {
      await s.disconnect();
    }
  });

test('cancellation immediately after remap does not issue save', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    d.onReply = (_reply, request) => {
      if (request[0] === 0x2a) {
        s.cancel();
        return false;
      }
    };
    await assert.rejects(s.setButtonAction(3, 'mouse:left', consent), /cancelled/);
    assert.equal(d.saveCalls, 0);
  } finally {
    await s.disconnect();
  }
});

test('left click can move only after another physical button has been assigned it', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    await s.setButtonAction(2, 'mouse:left', consent);
    const state = (await s.setButtonAction(1, 'mouse:right', consent)).state;
    assert.equal(state.buttonActions.buttons[0].current, 'mouse:right');
    assert.equal(state.buttonActions.buttons[1].current, 'mouse:left');
    assert.deepEqual(d.buttonBytes.slice(30), original().slice(30));
  } finally {
    await s.disconnect();
  }
});

test('shared buttons render six source-defined targets, preserve opaque current value and lock when busy', async () => {
  const d = device(),
    s = session(d);
  try {
    const state = await s.connect(),
      sent = d.sent.length;
    const render = busy =>
      visibleMarkup(
        renderToStaticMarkup(
          React.createElement(HardwareControls, {
            ...hardwareControlsProps(),
            state,
            connected: true,
            busy,
            initialTab: 'buttons',
            onApply: () => assert.fail('SSR wrote'),
            onApplyCommand: () => assert.fail('SSR wrote')
          })
        )
      );
    const html = render(false);
    assert.match(html, /实体键 6/);
    assert.doesNotMatch(html, /实体键 7/);
    assert.match(html, /raw:51/);
    const locked = render(true);
    const selects = locked.match(/<select\b[^>]*>/g) ?? [];
    assert.equal(selects.length, 6);
    for (const select of selects) assert.match(select, /disabled/);
    assert.equal(d.sent.length, sent);
    state.buttonActions.buttons[0].options.push('mouse:right');
    await assert.rejects(s.setButtonAction(1, 'mouse:right', consent), /left-click/);
  } finally {
    await s.disconnect();
  }
});
