import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PwnageMemoryDevice as Device } from './helpers/pwnage-memory-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
const codec = await vite.ssrLoadModule('/lib/protocols/pwnage-button-codec.ts'),
  { createMouseSession } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/pwnage-native-buttons.json', import.meta.url), 'utf8')
);
const timeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 10 ? 1 : ms, ...args);
after(async () => {
  globalThis.setTimeout = timeout;
  await vite.close();
});
const yes = { confirm: true },
  hex = b => Buffer.from(b).toString('hex');
async function connect(d = new Device()) {
  const s = createMouseSession(d, { timeoutMs: 1000 });
  return { d, s, state: await s.connect() };
}
for (const kind of [0, 1, 4, 5, 7, 16, 17, 18])
  test(`Pwnage native button kind ${kind} complete wire/parser matrix`, () => {
    for (const v of oracle.vectors.filter(v => v.kind === kind)) {
      const bytes = Uint8Array.from(Buffer.from(v.replyHex, 'hex')),
        backing = new Uint8Array(79);
      backing.set(bytes, 7);
      const request = codec.encodePwnageButtonRead(v.profile, v.button),
        reply = codec.decodePwnageButtonReply(new DataView(backing.buffer, 7, 64), request),
        record = codec.decodePwnageButtonRecord(reply);
      assert.equal(record.id, v.button);
      assert.equal(record.kind, kind);
      assert.deepEqual(record.data, v.data);
      assert.deepEqual(record.raw, bytes.slice(8));
      if (kind >= 16)
        assert.throws(() => codec.encodePwnageButtonWrite(v.profile, v.button, v), /Unreviewed/);
      else assert.equal(hex(codec.encodePwnageButtonWrite(v.profile, v.button, v)), v.hex);
    }
  });
test('Pwnage button GET matrix and exact native keyboard range', () => {
  for (const v of oracle.reads) assert.equal(hex(codec.encodePwnageButtonRead(v.profile, v.button)), v.hex);
  assert.deepEqual(
    codec.PWNAGE_KEYBOARD_USAGES.map(k => k.usage),
    oracle.keyboard.map(k => k.usage)
  );
  assert.equal(codec.PWNAGE_KEYBOARD_USAGES.length, 41);
});
test('Pwnage malformed button envelopes reject before publishing a record', () => {
  const v = oracle.vectors.find(v => v.kind === 4),
    raw = Uint8Array.from(Buffer.from(v.replyHex, 'hex')),
    q = codec.encodePwnageButtonRead(v.profile, v.button);
  for (const mutate of [
    b => (b[0] = 0xa2),
    b => (b[2] = 3),
    b => (b[4] = 1),
    b => (b[5] = 0),
    b => (b[6] = 2),
    b => (b[7] = 5),
    b => (b[10] = 54),
    b => (b[3] = 4),
    b => (b[3] = 59)
  ]) {
    const b = raw.slice();
    mutate(b);
    assert.throws(() => codec.decodePwnageButtonReply(new DataView(b.buffer), q));
  }
  assert.throws(() => codec.decodePwnageButtonReply(new DataView(new ArrayBuffer(63)), q));
});
for (const profile of [0, 4])
  test(`Pwnage 8193 profile ${profile} button edit confirms one SET and preserved full state`, async () => {
    const d = new Device();
    d.productId = 0x2001;
    d.profile = profile;
    const { s, state } = await connect(d),
      before = structuredClone(d.profiles);
    try {
      assert.equal(state.buttonActions.buttons.length, 5);
      assert.equal(state.buttonActions.keyboard.modifierMask, 15);
      assert.deepEqual(state.buttonActions.buttons[0].options, ['left-click']);
      const after = await s.setButtonAction(5, 'dpi-cycle-up', yes),
        writes = d.writes();
      assert.equal(writes.length, 1);
      assert.equal(
        hex(writes[0]),
        oracle.vectors.find(v => v.profile === profile && v.button === 5 && v.kind === 7 && v.data[0] === 6)
          .hex
      );
      assert.equal(after.buttonActions.buttons[4].current, 'dpi-cycle-up');
      const expected = structuredClone(before);
      expected[profile].buttons[4] = { kind: 7, data: [6], reserved: 0, tail: [] };
      assert.deepEqual(d.profiles, expected);
      assert.ok(d.sends.filter(b => b[4] === 3 && b[5] === 0x80 && b[7] === 5).length >= 6);
    } finally {
      await s.disconnect();
    }
  });
test('Pwnage keyboard combination applies the native modifier byte and independent readback', async () => {
  const { d, s } = await connect();
  try {
    const state = await s.setKeyboardBinding(4, { modifiers: 3, usage: 40 }, yes);
    assert.equal(d.writes().length, 1);
    assert.deepEqual(state.buttonActions.buttons[3].keyboard, { modifiers: 3, usage: 40 });
    assert.equal(
      hex(d.writes()[0]),
      oracle.vectors.find(
        v => v.profile === 0 && v.button === 4 && v.kind === 4 && v.data[0] === 3 && v.data[1] === 40
      ).hex
    );
    await s.setButtonAction(4, 'play-pause', yes);
    assert.equal(d.writes().length, 2);
    assert.equal(
      hex(d.writes()[1]),
      oracle.vectors.find(v => v.profile === 0 && v.button === 4 && v.kind === 5 && v.data[1] === 205).hex
    );
  } finally {
    await s.disconnect();
  }
});
test('Pwnage disabled state is read exactly, and the final left-click binding stays available', async () => {
  const { d, s } = await connect();
  try {
    await assert.rejects(s.setButtonAction(1, 'disabled', yes), /left-click/);
    await assert.rejects(s.setKeyboardBinding(1, { usage: 4, modifiers: 0 }, yes), /left-click/);
    assert.equal(d.writes().length, 0);
    await s.setButtonAction(4, 'left-click', yes);
    const disabled = await s.setButtonAction(1, 'disabled', yes);
    assert.equal(disabled.buttonActions.buttons[0].current, 'disabled');
    assert.equal(disabled.buttonActions.buttons[3].current, 'left-click');
    assert.equal(d.writes().length, 2);
    await assert.rejects(s.setButtonAction(4, 'back', yes), /left-click/);
    await s.setButtonAction(1, 'left-click', yes);
    await s.setButtonAction(4, 'back', yes);
    assert.equal(d.writes().length, 4);
  } finally {
    await s.disconnect();
  }
});
test('Pwnage opaque macro bindings survive other button and DPI changes byte-for-byte', async () => {
  const d = new Device();
  d.profiles[0].buttons[3] = { kind: 17, data: [0xab, 0xcd], reserved: 0, tail: [0x73, 0x91] };
  const { s, state } = await connect(d),
    raw = structuredClone(d.profiles[0].buttons[3]);
  try {
    assert.equal(state.buttonActions.buttons[3].current, 'unrecognized-17');
    assert.equal(state.macros, undefined);
    assert.deepEqual(state.telemetry.buttonAssignments[3], { id: 4, type: 17, data: [0xab, 0xcd] });
    await s.setButtonAction(5, 'next-track', yes);
    await s.setDpi(1200, yes);
    await s.setPollingRate(500, yes);
    assert.deepEqual(d.profiles[0].buttons[3], raw);
    assert.equal(d.writes().length, 5);
  } finally {
    await s.disconnect();
  }
});
test('Pwnage button GET failure is local and explicit refresh recovers it', async () => {
  const d = new Device();
  d.unsupported.add('3:128');
  const { s, state } = await connect(d);
  try {
    assert.equal(state.buttonActions, undefined);
    assert.equal(state.featureIssues.length, 1);
    assert.equal(state.featureIssues[0].feature, 'buttons');
    await s.setPollingRate(2000, yes);
    await s.setDpi(1200, yes);
    assert.equal(d.writes().length, 4);
    await assert.rejects(s.setButtonAction(4, 'mute', yes), { code: 'unavailable' });
    d.unsupported.clear();
    assert.ok((await s.read()).buttonActions);
    await s.setButtonAction(4, 'mute', yes);
    assert.equal(d.writes().length, 5);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['ignored', 'other-button', 'profile', 'readback-lost', 'wrong-ack'])
  test(`Pwnage button ${fault} remains uncertain without a retry`, async () => {
    const { d, s } = await connect();
    try {
      if (fault === 'ignored') d.ignoreWrites = true;
      if (fault === 'other-button') d.onWrite = () => (d.profiles[0].buttons[2].data = [1]);
      if (fault === 'profile') d.onWrite = () => (d.profile = 1);
      if (fault === 'readback-lost') d.onWrite = () => d.unsupported.add('3:128');
      if (fault === 'wrong-ack')
        d.transform = (b, q) => {
          if (q[4] === 3 && q[5] === 0) b[7] = 1;
        };
      let published = 0;
      s.addEventListener('statechange', () => published++);
      await assert.rejects(s.setButtonAction(4, 'mute', yes), /readback|confirmed|profile/);
      assert.equal(published, 0);
      assert.equal(d.writes().length, 1);
      assert.equal(d.opened, true);
      await assert.rejects(s.setButtonAction(5, 'back', yes), /Read/);
    } finally {
      await s.disconnect();
    }
  });
test('Pwnage button invalid drafts, unsupported macro writes and no-op edits send no hidden SET', async () => {
  const { d, s } = await connect();
  try {
    const count = d.sends.length;
    for (const call of [
      () => s.setButtonAction(4, 'mute'),
      () => s.setButtonAction(0, 'mute', yes),
      () => s.setButtonAction(6, 'mute', yes),
      () => s.setButtonAction(4, 'macro', yes),
      () => s.setKeyboardBinding(4, { usage: 45, modifiers: 0 }, yes),
      () => s.setKeyboardBinding(4, { usage: 4, modifiers: 16 }, yes),
      () => s.setKeyboardBinding(4, { usage: 4, modifiers: 0, extra: 1 }, yes)
    ])
      await assert.rejects(call);
    assert.equal(d.sends.length, count);
    await s.setButtonAction(4, 'back', yes);
    assert.equal(d.writes().length, 0);
    const first = s.setButtonAction(4, 'mute', yes),
      second = s.setKeyboardBinding(5, { usage: 4, modifiers: 1 }, yes),
      results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
test('Pwnage externally changed opaque binding invalidates a pending button draft', async () => {
  const { d, s } = await connect();
  try {
    d.profiles[0].buttons[4] = { kind: 18, data: [0, 7], reserved: 0, tail: [] };
    await assert.rejects(s.setButtonAction(4, 'mute', yes), /preflight/);
    assert.equal(d.writes().length, 0);
    const state = await s.read();
    state.buttonActions.buttons[4].current = 'left-click';
    await s.setButtonAction(4, 'play-pause', yes);
    assert.equal(d.profiles[0].buttons[4].kind, 18);
  } finally {
    await s.disconnect();
  }
});
