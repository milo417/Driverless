import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { NapeBindingsDevice } from './helpers/nape-bindings-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  configFile: false,
  root,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  cacheDir:
    'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/keychron/vite-cache/bindings',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/nape-bindings-codec.ts');
const { createNapeSession } = await vite.ssrLoadModule('/lib/protocols/nape-session.ts');
const { canApplyHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const { settingGroupDraftState, settingDraftScope } = await vite.ssrLoadModule(
  '/lib/protocols/setting-drafts.ts'
);
const session = d => createNapeSession(d, { timeoutMs: 200, hidApi: new EventTarget() });
const groups = state => state.settingGroups.filter(g => g.id.startsWith('nape-'));
const fields = (state, id) =>
  Object.fromEntries(state.settingGroups.find(g => g.id === id).fields.map(f => [f.key, f.current]));
const set = (s, id, values) => s.setSettingGroup(id, values, { confirm: true });
const dv = bytes => {
  const a = new Uint8Array(bytes.length + 8);
  a.set(bytes, 4);
  return new DataView(a.buffer, 4, bytes.length);
};
const packet = prefix => {
  const b = new Uint8Array(32);
  b.set(prefix);
  return b;
};
const connected = async (t, options = {}) => {
  const d = new NapeBindingsDevice(options),
    s = session(d);
  t.after(() => s.disconnect());
  return { d, s, state: await s.connect() };
};

test('official vectors preserve packet size, byte order and zero padding', async () => {
  const vectors = JSON.parse(
    await readFile(new URL('./fixtures/nape-bindings-official-vectors.json', import.meta.url), 'utf8')
  );
  const methods = {
    keysRead: codec.encodeNapeKeysRead,
    key: codec.encodeNapeKey,
    encoderRead: codec.encodeNapeEncoderRead,
    encoder: codec.encodeNapeEncoder,
    gesturesRead: codec.encodeNapeGesturesRead,
    gestures: codec.encodeNapeGestures
  };
  for (const row of vectors.vectors)
    assert.deepEqual(methods[row.name](...row.args), packet(row.prefix), row.name);
});
test('binding codecs reject invalid addresses, values, array lengths and reply envelopes', () => {
  for (const value of [-1, 0, 9, 0.5, NaN, Infinity]) {
    for (const encode of [
      codec.encodeNapeKeysRead,
      codec.encodeNapeKey,
      codec.encodeNapeEncoderRead,
      codec.encodeNapeEncoder
    ])
      assert.throws(() => encode(value, 0, 209));
    assert.throws(() => codec.decodeNapeKeys(dv(packet([18, 0, 14, 14])), value));
    assert.throws(() => codec.decodeNapeEncoder(dv(packet([20, 1, 0, 0])), value, 0));
  }
  for (const value of [-1, 6, 0.5, NaN]) assert.throws(() => codec.encodeNapeKey(1, value, 209));
  for (const value of [-1, 65536, 0.5, NaN]) assert.throws(() => codec.encodeNapeKey(1, 0, value));
  for (const value of [-1, 2, NaN]) assert.throws(() => codec.encodeNapeEncoder(1, value, 209));
  for (const value of [null, [], [0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 65536], new Array(4), [0, , 0, 0]])
    assert.throws(() => codec.encodeNapeGestures(value));
  const keys = packet([18, 0, 14, 14, 0x12, 0x34]);
  assert.equal(codec.decodeNapeKeys(dv(keys), 1)[0], 0x1234);
  for (const change of [b => (b[0] = 19), b => (b[2] = 0), b => (b[3] = 12)]) {
    const b = keys.slice();
    change(b);
    assert.throws(() => codec.decodeNapeKeys(dv(b), 1));
  }
  assert.throws(() => codec.decodeNapeKeys(dv(keys.slice(0, 31)), 1));
  assert.equal(codec.decodeNapeEncoder(dv(packet([20, 2, 0, 1, 0x12, 0x34])), 2, 1), 0x1234);
  assert.throws(() => codec.decodeNapeEncoder(dv(packet([20, 2, 0, 0, 0x12, 0x34])), 2, 1));
  assert.deepEqual(
    codec.decodeNapeGestures(dv(packet([167, 42, 0x34, 0x12, 209, 0, 0, 0, 220, 0]))),
    [0x1234, 209, 0, 220]
  );
});
test('connect publishes physical layout identifiers, conservative actions and layer-scoped drafts', async t => {
  const { d, s, state } = await connected(t, { layers: 8 });
  assert.equal(groups(state).length, 9);
  assert.equal(state.settingsTarget, 'nape-layer:1');
  assert.equal(state.hardwareVerified, false);
  assert.equal(fields(state, 'nape-button-03').code, 211);
  assert.equal(fields(state, 'nape-button-01').code, 209);
  assert.equal(fields(state, 'nape-encoder-ccw').code, 217);
  assert.equal(fields(state, 'nape-encoder-cw').code, 218);
  const opaque = state.settingGroups.find(g => g.id === 'nape-button-m1').fields[0];
  assert.ok(opaque.options.includes(0x6a01));
  assert.ok(!opaque.options.includes(0x6a02));
  assert.match(opaque.optionLabels[0x6a01].en, /Keep saved/);
  assert.equal(d.mutations.length, 0);
  const next = (await set(s, 'activeLayer', { layer: 2 })).state;
  assert.equal(next.settingsTarget, 'nape-layer:2');
  assert.notEqual(settingDraftScope(state, 'session'), settingDraftScope(next, 'session'));
  const global = state.settingGroups.find(g => g.id === 'nape-gestures');
  assert.equal(
    settingDraftScope(settingGroupDraftState(state, global), 'session'),
    settingDraftScope(settingGroupDraftState(next, global), 'session')
  );
});
for (const receiver of [false, true])
  test(`button SET and independent GET preserve all layers on ${receiver ? 'receiver' : 'wired'}`, async t => {
    const { d, s } = await connected(t, { receiver });
    const before = d.memory();
    let next = (await set(s, 'nape-button-03', { code: 213 })).state;
    const expected = structuredClone(before);
    expected.keymaps[0][0] = 213;
    assert.deepEqual(d.memory(), expected);
    assert.equal(fields(next, 'nape-button-03').code, 213);
    assert.deepEqual(d.mutations[0], packet([5, 1, 0, 0, 0, 213]));
    assert.equal(d.sent.filter(p => p[0] === 18).length, 18);
    const count = d.mutations.length;
    await set(s, 'nape-button-03', { code: 213 });
    assert.equal(d.mutations.length, count);
    next = (await set(s, 'nape-button-03', { code: 0 })).state;
    assert.equal(fields(next, 'nape-button-03').code, 0);
    next = (await set(s, 'nape-button-03', { code: 211 })).state;
    assert.equal(fields(next, 'nape-button-03').code, 211);
  });
for (const receiver of [false, true])
  test(`all eight raw layer addresses and endpoint writes preserve independent memory on ${receiver ? 'receiver' : 'wired'}`, async t => {
    const { d, s, state } = await connected(t, { receiver, layers: 8 });
    const addresses = d.sent.filter(p => p[0] === 0xa7 && p[1] === 0x38).map(p => p[2]);
    assert.deepEqual(addresses, [1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(
      d.sent.filter(p => p[0] === 18).map(p => (p[1] << 8) | p[2]),
      [14, 28, 42, 56, 70, 84, 98, 112, 14, 28, 42, 56, 70, 84, 98, 112]
    );
    assert.deepEqual(
      d.sent.filter(p => p[0] === 20).map(p => [p[1], p[3]]),
      Array.from({ length: 2 }, () =>
        Array.from({ length: 8 }, (_, i) => [
          [i + 1, 0],
          [i + 1, 1]
        ])
      ).flat(2)
    );
    assert.equal(fields(state, 'activeLayer').layer, 1);
    assert.match(state.settingGroups.find(g => g.id === 'nape-button-03').label.en, /layer 1/);
    assert.ok(!state.settingGroups.find(g => g.id === 'nape-button-03').fields[0].options.includes(1));
    assert.ok(!state.settingGroups.find(g => g.id === 'nape-encoder-cw').fields[0].options.includes(1));
    const memory = d.memory(),
      angles = [...d.layerAngles];
    const stages = [...d.stages],
      rates = [d.usb, d.rf];
    for (const layer of [8, 1]) {
      const start = d.sent.length;
      let next = (await set(s, 'activeLayer', { layer })).state;
      assert.equal(d.layer, layer);
      assert.equal(fields(next, 'activeLayer').layer, layer);
      assert.equal(next.settingsTarget, `nape-layer:${layer}`);
      assert.match(
        next.settingGroups.find(g => g.id === 'trackballOrientation').label.en,
        new RegExp(`layer ${layer}`)
      );
      assert.match(
        next.settingGroups.find(g => g.id === 'nape-button-03').label.en,
        new RegExp(`layer ${layer}`)
      );
      assert.equal(
        next.settingGroups.find(g => g.id === 'nape-button-03').fields[0].options.includes(1),
        layer > 1
      );
      assert.equal(next.orientation.current, angles[layer - 1] * 45);
      assert.deepEqual(d.mutations.at(-1), packet([167, 45, layer]));
      next = (await set(s, 'trackballOrientation', { degrees: 225 })).state;
      angles[layer - 1] = 5;
      assert.equal(next.orientation.current, 225);
      assert.deepEqual(d.mutations.at(-1), packet([167, 57, layer, 5]));
      next = (await set(s, 'nape-button-03', { code: 213 })).state;
      memory.keymaps[layer - 1][0] = 213;
      assert.equal(fields(next, 'nape-button-03').code, 213);
      assert.deepEqual(d.mutations.at(-1), packet([5, layer, 0, 0, 0, 213]));
      next = (await set(s, 'nape-encoder-cw', { code: 220 })).state;
      memory.encoders[layer - 1][1] = 220;
      assert.equal(fields(next, 'nape-encoder-cw').code, 220);
      assert.deepEqual(d.mutations.at(-1), packet([21, layer, 0, 1, 0, 220]));
      assert.deepEqual(d.memory(), memory);
      assert.deepEqual(d.layerAngles, angles);
      assert.deepEqual(d.stages, stages);
      assert.deepEqual([d.usb, d.rf], rates);
      const lastWrite = d.sent.findLastIndex(p => p[0] === 21);
      const after = d.sent.slice(lastWrite + 1);
      assert.ok(after.some(p => p[0] === 163));
      assert.ok(after.some(p => p[0] === 167 && p[1] === 32));
      assert.ok(after.some(p => p[0] === 167 && p[1] === 56 && p[2] === layer));
      assert.ok(after.some(p => p[0] === 18 && p[2] === layer * 14));
      assert.ok(after.some(p => p[0] === 20 && p[1] === layer && p[3] === 1));
      assert.equal(d.sent.slice(start).filter(p => p[0] === 18).length, 128);
    }
    assert.equal(d.mutations.length, 8);
  });

test('invalid groups, arbitrary raw codes and last-left replacement reject before any I/O', async t => {
  const { d, s } = await connected(t);
  const count = d.sent.length;
  for (const [id, values] of [
    ['nape-button-01', { code: 0 }],
    ['nape-button-03', { code: 0x6a01 }],
    ['nape-button-03', { code: NaN }],
    ['nape-button-03', {}],
    ['nape-button-03', { code: 212, extra: 0 }],
    ['nape-button-missing', { code: 209 }],
    ['nape-gestures', { up: 0 }]
  ])
    await assert.rejects(set(s, id, values));
  await assert.rejects(s.setSettingGroup('nape-button-03', { code: 213 }), /confirmation/);
  assert.equal(d.sent.length, count);
  assert.equal(d.mutations.length, 0);
  await set(s, 'nape-button-03', { code: 209 });
  await set(s, 'nape-button-01', { code: 0 });
  assert.equal(d.keymaps[0][0], 209);
  assert.equal(d.keymaps[0][2], 0);
});
test('encoder directions and hidden-layer keys remain independent', async t => {
  const { d, s } = await connected(t);
  await set(s, 'activeLayer', { layer: 3 });
  const before = d.memory();
  await set(s, 'nape-encoder-cw', { code: 220 });
  await set(s, 'nape-encoder-ccw', { code: 219 });
  before.encoders[2] = [219, 220];
  assert.deepEqual(d.memory(), before);
  assert.deepEqual(d.mutations.slice(-2), [packet([21, 3, 0, 1, 0, 220]), packet([21, 3, 0, 0, 0, 219])]);
});
test('gesture updates preserve opaque saved actions and support clear and restore', async t => {
  const { d, s, state } = await connected(t);
  const before = d.memory();
  const values = { ...fields(state, 'nape-gestures'), right: 220 };
  const command = { kind: 'settingGroup', groupId: 'nape-gestures', values };
  assert.ok(canApplyHardwareCommand(state, command));
  let next = (await performHardwareCommand(s, command)).state;
  before.gestures[3] = 220;
  assert.deepEqual(d.memory(), before);
  assert.deepEqual(d.mutations[0], packet([167, 41, 4, 18, 217, 0, 218, 0, 220, 0]));
  next = (await set(s, 'nape-gestures', { up: 0, down: 0, left: 0, right: 0 })).state;
  assert.deepEqual(fields(next, 'nape-gestures'), { up: 0, down: 0, left: 0, right: 0 });
  next = (await set(s, 'nape-gestures', { up: 217, down: 218, left: 219, right: 220 })).state;
  assert.equal(fields(next, 'nape-gestures').up, 217);
  assert.deepEqual(d.tapHold, before.tapHold);
  assert.deepEqual(d.combos, before.combos);
});
for (const domain of ['buttons', 'encoder', 'gestures'])
  test(`${domain} read failure hides only that domain and explicit refresh recovers it`, async t => {
    const d = new NapeBindingsDevice();
    d.drop.add(domain);
    const s = session(d);
    t.after(() => s.disconnect());
    const state = await s.connect();
    const counts = { buttons: 3, encoder: 7, gestures: 8 };
    assert.equal(groups(state).length, counts[domain]);
    assert.equal(state.featureIssues.length, 1);
    assert.equal(state.dpi.current, 800);
    const attempts = d.sent.length;
    await s.setDpi(900, { confirm: true });
    assert.ok(d.sent.length > attempts);
    assert.equal(d.opened, true);
    d.drop.clear();
    const fresh = await s.read();
    assert.equal(groups(fresh).length, 9);
    assert.equal(fresh.featureIssues, undefined);
  });
test('bad optional keymap size is local and does not publish fabricated mappings', async t => {
  const d = new NapeBindingsDevice();
  d.replyTransform = (b, p) => {
    if (p[0] === 18) b[3] = 12;
    return b;
  };
  const s = session(d);
  t.after(() => s.disconnect());
  const state = await s.connect();
  assert.equal(groups(state).length, 3);
  assert.match(state.featureIssues[0].message, /size mismatch/);
  assert.equal(d.opened, true);
});
test('ignored setters are rejected even when a valid ACK arrives', async t => {
  const { d, s } = await connected(t);
  d.ignoreWrites = true;
  await assert.rejects(set(s, 'nape-button-03', { code: 213 }), /readback mismatch/);
  assert.equal(d.mutations.length, 1);
  assert.equal(d.keymaps[0][0], 211);
  assert.equal(d.opened, false);
});
test('a post-write hidden-layer change is never accepted as target success', async t => {
  const { d, s } = await connected(t);
  d.afterWrite = () => {
    d.keymaps[2][6] ^= 1;
  };
  await assert.rejects(set(s, 'nape-encoder-cw', { code: 220 }), /another setting changed/);
  assert.equal(d.mutations.length, 1);
});
test('post-write optional read loss is reported as uncertain without retrying the SET', async t => {
  const { d, s } = await connected(t);
  let published;
  s.addEventListener('statechange', event => (published = event.detail));
  d.afterWrite = p => {
    if (p[0] === 5) d.drop.add('buttons');
  };
  await assert.rejects(set(s, 'nape-button-03', { code: 213 }), /write was sent.*readback is unavailable/);
  assert.equal(d.mutations.length, 1);
  assert.equal(d.keymaps[0][0], 213);
  assert.equal(d.opened, true);
  assert.equal(groups(published).length, 3);
  assert.equal(published.dpi.current, 800);
  const count = d.sent.length;
  await assert.rejects(s.setDpi(900, { confirm: true }), /refresh/i);
  assert.equal(d.sent.length, count);
  d.drop.clear();
  d.afterWrite = undefined;
  const next = await s.read();
  assert.equal(fields(next, 'nape-button-03').code, 213);
  assert.equal(d.mutations.length, 1);
});
test('mapping loss before SET publishes a demoted state and requires explicit refresh', async t => {
  const { d, s } = await connected(t);
  let published;
  s.addEventListener('statechange', event => (published = event.detail));
  d.drop.add('buttons');
  await assert.rejects(set(s, 'nape-button-03', { code: 213 }), /refresh/i);
  assert.equal(d.mutations.length, 0);
  assert.equal(groups(published).length, 3);
});
test('wrong encoder ACK direction cannot acknowledge the write', async t => {
  const { d, s } = await connected(t);
  d.ackTransform = (b, p) => {
    if (p[0] === 21) b[3] = 1 - p[3];
    return b;
  };
  await assert.rejects(set(s, 'nape-encoder-ccw', { code: 219 }), /timed out/);
  assert.equal(d.mutations.length, 1);
});
test('a reply arriving before a hung send cannot enable mappings', async t => {
  const d = new NapeBindingsDevice();
  d.onSend = p => {
    if (p[0] === 18) {
      d.emit(packet([18, 0, 14, 14]));
      return new Promise(() => {});
    }
  };
  const s = session(d);
  t.after(() => s.disconnect());
  await assert.rejects(s.connect(), /timed out/);
  assert.equal(d.mutations.length, 0);
});
test('caller payload mutation and queued edits cannot redirect the displayed layer', async t => {
  const { d, s } = await connected(t);
  const values = { code: 213 };
  const pending = set(s, 'nape-button-03', values);
  values.code = 0;
  await pending;
  assert.equal(d.keymaps[0][0], 213);
  const first = set(s, 'activeLayer', { layer: 2 });
  const second = set(s, 'nape-button-04', { code: 213 });
  await first;
  await assert.rejects(second, /refresh/i);
  assert.equal(d.keymaps[1][1], 212);
});
test('receiver identity is checked after mapping reads and prevents SET on a changed child', async t => {
  const { d, s } = await connected(t, { receiver: true });
  let changed = false;
  d.replyTransform = (b, p) => {
    if (p[0] === 18 && !changed) {
      changed = true;
      d.slots[0].pid = 0x0441;
    }
    return b;
  };
  await assert.rejects(set(s, 'nape-button-03', { code: 213 }), /receiver|child|identity|active/i);
  assert.equal(d.mutations.length, 0);
});
