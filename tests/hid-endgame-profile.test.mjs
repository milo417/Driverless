import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  EndgameProfileMemoryDevice as Device,
  endgameProfileChannel
} from './helpers/endgame-profile-memory-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { createEndgameProfileSession, matchEndgameProfileAdapter } = await vite.ssrLoadModule(
  '/lib/protocols/endgame-profile-session.ts'
);
const codec = await vite.ssrLoadModule('/lib/protocols/endgame-profile-codec.ts');
const { ENDGAME_PROFILE_CANDIDATES } = await vite.ssrLoadModule(
  '/lib/protocols/endgame-profile-candidates.ts'
);
const { canApplyHardwareCommand, canDispatchHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const { canDispatchHardwareWrite } = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const create = (device, options = {}) => createEndgameProfileSession(device, { timeoutMs: 1000, ...options });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const word = (bytes, offset) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
const fingerprint = pages =>
  JSON.stringify(Object.fromEntries(Object.entries(pages).map(([page, bytes]) => [page, [...bytes]])));

test('profile family matches only the three source-derived IDs and unique FFA1:A5 report 0', () => {
  for (const candidate of ENDGAME_PROFILE_CANDIDATES) {
    const d = new Device();
    d.productId = candidate.productId;
    assert.equal(matchEndgameProfileAdapter(d).model, candidate.model);
  }
  for (const mutate of [
    d => (d.vendorId = 1),
    d => (d.productId = 0x1910),
    d => (d.productId = 0x1964),
    d => (d.productId = 0x1980),
    d => (d.collections[0].usage = 1),
    d => (d.collections[0].usagePage = 0xff01),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 65),
    d => (d.collections[0].featureReports[0].reportId = 1),
    d => d.collections.push(endgameProfileChannel()),
    d => d.collections[0].featureReports.push(d.collections[0].featureReports[0])
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchEndgameProfileAdapter(d), null);
    assert.equal(d.sends.length, 0);
  }
});
for (const candidate of ENDGAME_PROFILE_CANDIDATES)
  test(`${candidate.model} reads active profile and contextual controls without SET52`, async () => {
    const d = new Device();
    d.productId = candidate.productId;
    const s = create(d);
    try {
      const state = await s.connect();
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.telemetry.firmware, '1.6.40');
      assert.equal(state.telemetry.activeProfile, 3);
      assert.equal(state.activeDpiStage.current, 2);
      assert.equal(state.dpi.current, 800);
      assert.equal(state.dpi.axes, 'x');
      assert.deepEqual(state.telemetry.dpiStages[1], { x: 800, y: 900 });
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(state.dpi.max, candidate.dpiMax);
      assert.equal(state.dpi.values.includes(10050), false);
      assert.equal(state.dpi.values.includes(10100), true);
      assert.equal(
        state.settingGroups.some(group => group.id === 'endgame-rgb'),
        candidate.rgb
      );
      assert.equal(state.macros, undefined);
      assert.equal(d.writes, 0);
      assert.ok(d.sends.every(packet => [19, 17, 51].includes(packet[1])));
      assert.equal(state.buttonActions.buttons.length, 5);
      assert.equal(state.buttonActions.keyboard.usages.length, 41);
    } finally {
      await s.disconnect();
    }
  });
test('native-prefix and offset DataViews remain exact; short or extra frames reject', async () => {
  const d = new Device();
  d.prefix = true;
  d.replyOffset = 5;
  const s = create(d);
  try {
    assert.equal((await s.connect()).dpi.current, 800);
  } finally {
    await s.disconnect();
  }
  for (const size of [0, 63, 66])
    assert.throws(() => codec.decodeEndgameProfileFeature(new DataView(new ArrayBuffer(size))));
  const wrong = new Uint8Array(65);
  wrong[0] = 1;
  assert.throws(() => codec.decodeEndgameProfileFeature(new DataView(wrong.buffer)));
});
test('every profile edit uses native save order and independent full readback before publication', async () => {
  const d = new Device(),
    s = create(d);
  const states = [];
  s.addEventListener('statechange', event => states.push(event.detail));
  try {
    await s.connect();
    const before = structuredClone(d.activePages),
      inactive = fingerprint(d.profiles[0]);
    const start = d.sends.length;
    const after = await s.setDpi(1600, { confirm: true });
    assert.equal(after.dpi.current, 1600);
    assert.equal(after.telemetry.dpiY, 900);
    assert.equal(states.length, 2);
    assert.deepEqual(
      d.writePackets.map(packet => packet[3]),
      [1, 2, 3, 4, 6, 0]
    );
    assert.ok(d.writePackets.every(packet => packet[4] === 2 && packet[5] === 2 && packet[6] === 3));
    const expected = structuredClone(before);
    new DataView(expected[0].buffer).setUint16(6, 1601, true);
    assert.equal(fingerprint(d.activePages), fingerprint(expected));
    assert.equal(fingerprint(d.profiles[0]), inactive);
    const transaction = d.sends.slice(start),
      lastSet = transaction.findLastIndex(packet => packet[1] === 52);
    assert.ok(transaction.slice(lastSet + 1).filter(packet => packet[1] === 51).length >= 12);
    assert.equal(word(d.activePages[2], 12), '課'.charCodeAt(0));
  } finally {
    await s.disconnect();
  }
});
test('linked DPI changes preserve hidden stored Y while projecting linked axes', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    const state = await s.setDpiStage(1, 1250, { confirm: true });
    assert.equal(word(d.activePages[3], 4), 400);
    assert.deepEqual(state.telemetry.dpiStages[0], { x: 1250, y: 1250 });
    assert.equal(state.dpiStageControls.stageAxes[1], 'xy');
    assert.equal(state.dpiStageControls.stageAxes[2], 'x');
  } finally {
    await s.disconnect();
  }
});
test('full X/Y group retains enabled slots and selects independent encoding for unequal axes', async () => {
  const d = new Device(),
    s = create(d);
  try {
    const state = await s.connect(),
      command = { kind: 'settingGroup', groupId: 'endgame-stage-3-axes', values: { x: 1800, y: 2000 } };
    assert.equal(canDispatchHardwareCommand(state, s, command), true);
    const pending = s.setSettingGroup(command.groupId, command.values, { confirm: true });
    command.values.x = 2200;
    const after = await pending;
    assert.deepEqual(after.telemetry.dpiStages[2], { x: 1800, y: 2000 });
    assert.equal(word(d.activePages[0], 8), 1800);
    assert.equal(word(d.activePages[3], 8), 2001);
    assert.equal(after.activeDpiStage.options.includes(3), false);
  } finally {
    await s.disconnect();
  }
});
test('stage modes preserve hidden Y, protect active slot and permit source-supported stage switching', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    await s.setSettingGroup('endgame-stage-2-mode', { enabled: 1, independent: 0 }, { confirm: true });
    assert.equal(word(d.activePages[3], 6), 900);
    const linked = await s.read();
    assert.equal(linked.dpi.axes, 'xy');
    assert.equal(linked.telemetry.dpiY, 800);
    const split = await s.setSettingGroup(
      'endgame-stage-2-mode',
      { enabled: 1, independent: 1 },
      { confirm: true }
    );
    assert.equal(split.telemetry.dpiY, 900);
    const count = d.writes;
    await assert.rejects(
      s.setSettingGroup('endgame-stage-2-mode', { enabled: 0, independent: 1 }, { confirm: true })
    );
    assert.equal(d.writes, count);
    await s.setActiveDpiStage(4, { confirm: true });
    await s.setSettingGroup('endgame-stage-2-mode', { enabled: 0, independent: 1 }, { confirm: true });
    assert.equal(word(d.activePages[0], 6), 800);
    assert.equal((await s.read()).activeDpiStage.current, 4);
  } finally {
    await s.disconnect();
  }
});
test('sensor flags, colors and LOD preserve every unrelated page byte', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    const expected = structuredClone(d.activePages);
    await s.setSettingGroup('endgame-motion-smooth', { enabled: 1 }, { confirm: true });
    await s.setSettingGroup('endgame-ripple', { enabled: 1 }, { confirm: true });
    await s.setSettingGroup('endgame-slam', { enabled: 1 }, { confirm: true });
    await s.setAngleSnapping(true, { confirm: true });
    await s.setLiftOffDistance(2, { confirm: true });
    await s.setDpiColor(3, { r: 213, g: 34, b: 55 }, { confirm: true });
    new DataView(expected[0].buffer).setUint32(12, 0x40003000 | 32 | 64 | 32768 | 8, true);
    expected[0][23] = 2;
    expected[0][29] = 213;
    expected[0][33] = 34;
    expected[0][37] = 55;
    assert.equal(fingerprint(d.activePages), fingerprint(expected));
    assert.equal(d.writes, 36);
  } finally {
    await s.disconnect();
  }
});
test('RGB group changes enable bit plus effect bytes without touching DPI stage colors', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    const expected = structuredClone(d.activePages);
    const values = { enabled: 0, mode: 4, r: 27, g: 45, b: 81, brightness: 63, speed: 72 };
    const after = await s.setSettingGroup('endgame-rgb', values, { confirm: true });
    expected[6].set([4, 27, 45, 81, 63, 28], 4);
    new DataView(expected[0].buffer).setUint32(12, 0x40002000, true);
    assert.equal(fingerprint(d.activePages), fingerprint(expected));
    assert.equal(
      after.settingGroups
        .find(group => group.id === 'endgame-rgb')
        .fields.find(field => field.key === 'enabled').current,
      0
    );
  } finally {
    await s.disconnect();
  }
});
test('keyboard uses page-qualified little-endian words and all eight modifiers, then clears only its binding', async () => {
  const d = new Device(),
    s = create(d);
  try {
    const state = await s.connect();
    assert.equal(
      canApplyHardwareCommand(state, {
        kind: 'keyboardBinding',
        button: 4,
        binding: { usage: 4, modifiers: 165 }
      }),
      true
    );
    const after = await s.setKeyboardBinding(4, { usage: 4, modifiers: 165 }, { confirm: true });
    assert.equal(word(d.activePages[1], 10), 0x0704);
    assert.equal(d.activePages[1][21], 165);
    assert.equal(d.activePages[0][42], 7);
    assert.deepEqual(after.buttonActions.buttons.find(button => button.id === 4).keyboard, {
      usage: 4,
      modifiers: 165
    });
    await s.setButtonAction(4, 'dpi-up', { confirm: true });
    assert.equal(word(d.activePages[1], 10), 0);
    assert.equal(d.activePages[1][21], 0);
    assert.equal(d.activePages[0][42], 10);
    await assert.rejects(s.setKeyboardBinding(1, { usage: 4, modifiers: 0 }, { confirm: true }));
    await assert.rejects(s.setKeyboardBinding(4, { usage: 0x704, modifiers: 0 }, { confirm: true }));
  } finally {
    await s.disconnect();
  }
});
test('unknown raw DPI and binding values stay readable and do not suppress unrelated controls', async () => {
  const d = new Device();
  new DataView(d.activePages[0].buffer).setUint16(6, 802, true);
  d.activePages[0][41] = 7;
  new DataView(d.activePages[1].buffer).setUint16(8, 0x1234, true);
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.dpi, undefined);
    assert.equal(state.dpiStageControls.stages.length, 3);
    assert.equal(state.pollingRate.current, 1000);
    assert.match(state.buttonActions.buttons[0].current, /raw/);
    assert.equal(state.featureIssues[0].feature, 'dpi');
    await s.setDpiColor(2, { r: 1, g: 2, b: 3 }, { confirm: true });
    await s.setPollingRate(500, { confirm: true });
    await s.setButtonAction(3, 'middle-click', { confirm: true });
    assert.equal(word(d.activePages[0], 6), 802);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});
test('unknown RGB and polling values hide only their controls and remain byte-preserved', async () => {
  const d = new Device();
  d.activePages[6][4] = 33;
  d.activePages[0][18] = 99;
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.pollingRate, undefined);
    assert.equal(
      state.settingGroups.some(group => group.id === 'endgame-rgb'),
      false
    );
    await s.setDpiStage(1, 800, { confirm: true });
    assert.equal(d.activePages[6][4], 33);
    assert.equal(d.activePages[0][18], 99);
  } finally {
    await s.disconnect();
  }
});
test('an unavailable optional firmware response leaves independently read profile controls usable', async () => {
  const d = new Device();
  d.onSend = packet => {
    if (packet[1] === 17) {
      d.replies.push(d.response(99));
      return false;
    }
  };
  const s = create(d);
  try {
    const state = await s.connect();
    assert.equal(state.telemetry.firmware, undefined);
    assert.match(state.featureIssues[0].message, /Firmware/);
    assert.equal((await s.setPollingRate(500, { confirm: true })).pollingRate.current, 500);
  } finally {
    await s.disconnect();
  }
});
test('invalid targets, missing consent and equal values never write', async () => {
  const d = new Device(),
    s = create(d);
  try {
    const state = await s.connect();
    state.dpi.max = 65535;
    state.buttonActions.keyboard.usages.push({ usage: 99, label: { zh: 'fake', en: 'fake' } });
    for (const action of [
      () => s.setDpi(1600),
      () => s.setDpi(10050, { confirm: true }),
      () => s.setDpiStage(0, 800, { confirm: true }),
      () => s.setActiveDpiStage(3, { confirm: true }),
      () => s.setPollingRate(8000, { confirm: true }),
      () => s.setButtonAction(3, 'custom-app', { confirm: true }),
      () => s.setSettingGroup('endgame-stage-1-axes', { x: 800 }, { confirm: true }),
      () => s.setKeyboardBinding(3, { usage: 99, modifiers: 0 }, { confirm: true })
    ])
      await assert.rejects(action());
    await s.setDpi(800, { confirm: true });
    await s.setPollingRate(1000, { confirm: true });
    await s.setLiftOffDistance(1, { confirm: true });
    assert.equal(d.writes, 0);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});
test('volatile wireless GET tails do not conflict with the five-byte preserved wireless write page', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    assert.ok(d.volatileTick >= 2);
    await s.setDpiStage(1, 800, { confirm: true });
    assert.ok(d.volatileTick >= 6);
    assert.equal(d.writePackets.find(packet => packet[3] === 4)[8], 0);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['ack', 'readback', 'profile', 'unrelated-byte'])
  test(`write ${fault} fault stops the transaction with no success publication`, async () => {
    const d = new Device(),
      s = create(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    try {
      await s.connect();
      if (fault === 'ack')
        d.afterWrite = () => {
          d.replies[d.replies.length - 1] = d.response(99);
        };
      if (fault === 'readback') d.ignoreWrites = true;
      if (fault === 'profile')
        d.afterWrite = packet => {
          if (packet[3] === 0) d.activeProfile = 1;
        };
      if (fault === 'unrelated-byte')
        d.afterWrite = packet => {
          if (packet[3] === 0) d.activePages[0][49] ^= 1;
        };
      await assert.rejects(s.setDpi(1600, { confirm: true }), /partially/);
      assert.equal(publications, 1);
      assert.equal(d.writes, fault === 'ack' ? 1 : 6);
      await assert.rejects(s.read());
      assert.equal(d.opened, false);
    } finally {
      await s.disconnect();
    }
  });
test('stale displayed snapshots and queued commands cannot overwrite another configuration', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    d.activePages[0][49] ^= 1;
    await assert.rejects(s.setDpi(1600, { confirm: true }), /displayed/);
    assert.equal(d.writes, 0);
  } finally {
    await s.disconnect();
  }
  const next = create(d);
  try {
    await next.connect();
    const results = await Promise.allSettled([
      next.setDpi(1600, { confirm: true }),
      next.setPollingRate(500, { confirm: true })
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /requested/);
    assert.equal(d.writes, 6);
  } finally {
    await next.disconnect();
  }
});
test('full reads are serialized and cannot publish a mixture of profiles', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    let active = 0,
      max = 0;
    d.onReceive = async () => {
      active++;
      max = Math.max(max, active);
      await tick();
      active--;
    };
    await Promise.all([s.read(), s.read()]);
    assert.equal(max, 1);
    d.onSend = packet => {
      if (packet[1] === 51 && packet[3] === 3) d.activeProfile = 1;
    };
    await assert.rejects(s.read(), /target|profile/i);
    assert.equal(d.writes, 0);
  } finally {
    await s.disconnect();
  }
});
test('unmatched pages and malformed framing never authorize writes', async () => {
  for (const fault of ['page', 'length']) {
    const d = new Device();
    d.onSend = packet => {
      if (packet[1] === 51) {
        const bytes = d.response(21, [6, 4, 4, 5]);
        d.replies.push(bytes);
        return false;
      }
    };
    if (fault === 'length') d.onReceive = () => new DataView(new ArrayBuffer(63));
    const s = create(d);
    try {
      await assert.rejects(s.connect());
      assert.equal(d.writes, 0);
    } finally {
      await s.disconnect();
    }
  }
});
test('cancellation after one SET stops remaining pages, readback and queued work', async () => {
  const d = new Device(),
    s = create(d);
  try {
    await s.connect();
    d.afterWrite = () => s.cancel();
    const results = await Promise.allSettled([s.setDpi(1600, { confirm: true }), s.read()]);
    assert.ok(results.every(result => result.status === 'rejected'));
    assert.equal(d.writes, 1);
    assert.equal(d.sends.at(-1)[1], 52);
    assert.equal(d.opened, false);
  } finally {
    await s.disconnect();
  }
});
