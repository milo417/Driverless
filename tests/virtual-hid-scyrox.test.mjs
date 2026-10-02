import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  ScyroxVirtualDevice,
  installScyroxVirtualHid
} from '../scripts/research/virtual-hid/scyrox-buttons-device.mjs';

const seed = JSON.parse(
  await readFile(new URL('../research/artifacts/scyrox-virtual-seed-20260909.json', import.meta.url), 'utf8')
);
const capture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/vendor-virtual-hid-scyrox-20260909.json', import.meta.url),
    'utf8'
  )
);
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createScyroxSession } = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const allow = { confirm: true };
const expectedWrites = capture.actions.flatMap(action => action.writes);
const config = bytes => Buffer.from(bytes).toString('hex');

async function connected({ receiver = false } = {}) {
  const device = new ScyroxVirtualDevice(
    { ...seed, ...(receiver ? { productId: 0xf5f4, transport: 5 } : {}) },
    { delayMs: 0 }
  );
  const hid = installScyroxVirtualHid(device, {});
  const session = createScyroxSession(device, { timeoutMs: 300, settleMs: 0, hidApi: hid });
  await session.connect();
  return { device, hid, session };
}
async function exchange(device, bytes) {
  const reply = new Promise(resolve => device.addEventListener('inputreport', resolve, { once: true }));
  await device.sendReport(8, Uint8Array.from(bytes));
  const event = await reply;
  return [...new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)];
}

test('official UI and Driverless produce identical SET bytes and final state on the independent oracle', async () => {
  const official = new ScyroxVirtualDevice(seed, { delayMs: 0 });
  await official.open();
  for (const bytes of expectedWrites) assert.deepEqual(await exchange(official, bytes), bytes);
  const { device, session } = await connected();
  try {
    await session.setDpi(1200, allow);
    await session.setPollingRate(500, allow);
    await session.setLiftOffDistance(2, allow);
    await session.setDebounce(6, allow);
    await session.setSleepTimeout(5, allow);
    const state = await session.setAngleSnapping(true, allow);
    assert.deepEqual(device.writes, expectedWrites);
    assert.deepEqual(device.snapshot(), official.snapshot());
    assert.equal(config(device.snapshot().config), capture.final.configHex);
    assert.equal(state.hardwareVerified, false);
    assert.equal(device.evidence.hardwareVerified, false);
  } finally {
    await session.disconnect();
    await official.close();
  }
});

for (const kind of [
  'echo-without-store',
  'transport-error',
  'unrelated-byte-after-write',
  'disconnect-after-write',
  'identity-after-write'
]) {
  test(`fault ${kind}: no false successful setting or repeated SET`, async () => {
    const { device, session } = await connected({ receiver: true });
    device.inject({ kind, opcode: 7 });
    try {
      await assert.rejects(session.setDpi(1200, allow));
      const writes = device.writes.length;
      assert.equal(writes, 1);
      await assert.rejects(session.setDpi(1600, allow));
      assert.equal(device.writes.length, writes);
    } finally {
      await session.disconnect();
    }
  });
}

for (const kind of ['drop-response', 'bad-checksum', 'truncate-response', 'wrong-report-id']) {
  test(`fault ${kind} on fresh readback: rejects instead of trusting a valid write ACK`, async () => {
    const { device, session } = await connected();
    device.inject({ kind, opcode: 8, afterWrite: true });
    try {
      await assert.rejects(session.setDpi(1200, allow));
      assert.equal(device.writes.length, 1);
      await assert.rejects(session.setDpi(1600, allow));
      assert.equal(device.writes.length, 1);
    } finally {
      await session.disconnect();
    }
  });
  test(`fault ${kind} on ACK only: fresh full readback proves persistence without repeating SET`, async () => {
    const { device, session } = await connected();
    device.inject({ kind, opcode: 7 });
    try {
      const result = await session.setDpi(1200, allow);
      assert.equal(result.dpi.current, 1200);
      assert.equal(device.writes.length, 1);
      assert.ok(device.trace.filter(row => row.kind === 'send' && row.bytes[0] === 8).length > 100);
    } finally {
      await session.disconnect();
    }
  });
}

test('stale configuration and profile/pairing changes stop writes before mutation', async () => {
  for (const variant of ['config', 'profile', 'pairing']) {
    const { device, session } = await connected({ receiver: true });
    if (variant === 'config') device.mutateByte(200, 1);
    else if (variant === 'profile') device.mutateIdentity({ profile: 3 });
    else device.mutateIdentity({ rfid: [1, 2, 3] });
    try {
      await assert.rejects(session.setDpi(1200, allow));
      assert.equal(device.writes.length, 0);
    } finally {
      await session.disconnect();
    }
  }
});

test('expanded independent oracle verifies media and keyboard data before binding the physical button', async () => {
  const bytes = Buffer.from(seed.configHex, 'hex');
  bytes.set([1, 1, 0, 83, 1, 2, 0, 82, 1, 4, 0, 80, 1, 8, 0, 76, 1, 16, 0, 68, 6, 5, 64, 10], 96);
  const device = new ScyroxVirtualDevice(
    { ...seed, configHex: bytes.toString('hex'), shortcutsHex: 'a5'.repeat(192) },
    { delayMs: 0 }
  );
  const hid = installScyroxVirtualHid(device, {}),
    session = createScyroxSession(device, { timeoutMs: 300, settleMs: 0, hidApi: hid });
  const initial = await session.connect(),
    expected = device.memory();
  assert.equal(initial.buttonActions.buttons[4].current, 'mouse.forward');
  const media = await session.setButtonAction(5, 'media.play-pause', allow);
  expected.set([2, 130, 205, 0, 66, 205, 0, 245], 384);
  expected.set([5, 0, 0, 80], 112);
  assert.deepEqual(device.memory(), expected);
  assert.equal(media.buttonActions.buttons[4].current, 'media.play-pause');
  assert.deepEqual(
    device.writes.map(frame => [frame[2] * 256 + frame[3], ...frame.slice(5, 5 + frame[4])]),
    [
      [384, 2, 130, 205, 0, 66, 205, 0, 245],
      [112, 5, 0, 0, 80]
    ]
  );
  const keyboard = await session.setKeyboardBinding(5, { usage: 6, modifiers: 1 }, allow);
  expected.set([4, 128, 1, 0, 129, 6, 0, 65, 6, 0, 64, 1, 0, 193], 384);
  assert.deepEqual(device.memory(), expected);
  assert.deepEqual(keyboard.buttonActions.buttons[4].keyboard, { usage: 6, modifiers: 1 });
  assert.deepEqual(
    device.writes.slice(2).map(frame => [frame[2] * 256 + frame[3], ...frame.slice(5, 5 + frame[4])]),
    [
      [384, 4, 128, 1, 0, 129, 6, 0, 65, 6, 0],
      [394, 64, 1, 0, 193]
    ]
  );
  assert.deepEqual(device.snapshot().config.slice(116, 120), [6, 5, 64, 10]);
  await session.disconnect();
});

test('independent Scyrox oracle persists literal macro bytes, matching button slots, and delete clearing', async () => {
  const configBytes = Buffer.from(seed.configHex, 'hex');
  configBytes.set([1, 1, 0, 83, 1, 2, 0, 82, 1, 4, 0, 80, 1, 8, 0, 76, 1, 16, 0, 68, 2, 1, 0, 82], 96);
  const device = new ScyroxVirtualDevice({ ...seed, configHex: configBytes.toString('hex') }, { delayMs: 0 });
  const hid = installScyroxVirtualHid(device, {}),
    session = createScyroxSession(device, { timeoutMs: 300, settleMs: 0, hidApi: hid });
  try {
    await session.connect();
    const before = device.memory(),
      events = [
        { type: 'key', usage: 4, pressed: true },
        { type: 'delay', milliseconds: 250 },
        { type: 'key', usage: 4, pressed: false },
        { type: 'delay', milliseconds: 0 }
      ];
    let state = await session.setMacro(4, events, allow);
    assert.deepEqual(state.macros.slots[3].events, events);
    const expected = before.slice(),
      header = new Uint8Array(31);
    header.fill(255);
    header.set([7, 77, 97, 99, 114, 111, 32, 52]);
    expected.set(header, 1920);
    expected.set([2, 129, 4, 0, 0, 250, 65, 4, 0, 0, 0, 143], 1951);
    assert.deepEqual(device.memory(), expected);
    assert.deepEqual(device.writes.at(-1).slice(2, 6), [7, 159, 1, 2]);
    state = await session.setMacroBinding(4, { slot: 4, mode: 'repeat', repeat: 250 }, allow);
    assert.deepEqual(device.memory().slice(108, 112), Uint8Array.of(6, 3, 250, 82));
    assert.equal(state.macros.slots[3].references, 1);
    state = await session.deleteMacro(4, allow);
    assert.equal(state.buttonActions.buttons[3].current, 'mouse.disabled');
    assert.deepEqual(state.macros.slots[3].events, []);
    assert.ok(
      device
        .memory()
        .slice(1920, 2304)
        .every(byte => byte === 0)
    );
    assert.equal(device.evidence.hardwareVerified, false);
  } finally {
    await session.disconnect();
  }
});
