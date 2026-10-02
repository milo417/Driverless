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
const codec = await vite.ssrLoadModule('/lib/protocols/pwnage-dpi-codec.ts'),
  { createMouseSession } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/pwnage-native-dpi.json', import.meta.url), 'utf8')
);
const timeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 10 ? 1 : ms, ...args);
after(async () => {
  globalThis.setTimeout = timeout;
  await vite.close();
});
const yes = { confirm: true },
  hex = b => Buffer.from(b).toString('hex');
const which = name =>
  name.includes('stages_info')
    ? 'table'
    : name.includes('active_stage')
      ? 'active'
      : name.includes('max_range')
        ? 'maximum'
        : 'colors';
async function connected(d = new Device()) {
  const s = createMouseSession(d, { timeoutMs: 1000 });
  return { d, s, state: await s.connect() };
}
for (const [i, v] of oracle.vectors.entries()) {
  if (v.name === 'set_device_dpi_max_range') continue;
  test(`Pwnage native DPI command ${i + 1}`, () => {
    let bytes;
    const k = which(v.name);
    if (v.name.startsWith('get_')) bytes = codec.encodePwnageDpiRead(k, v.args[0]);
    else if (k === 'table') {
      const values = v.args[2];
      bytes = codec.encodePwnageDpiTable(
        v.args[0],
        Array.from({ length: v.args[1] }, (_, i) => ({ x: values[2 * i], y: values[2 * i + 1] })),
        65535
      );
    } else if (k === 'active') bytes = codec.encodePwnageDpiActive(v.args[0], v.args[1], 6);
    else {
      const values = v.args[1];
      bytes = codec.encodePwnageDpiColors(
        v.args[0],
        Array.from({ length: values.length / 3 }, (_, i) => ({
          r: values[3 * i],
          g: values[3 * i + 1],
          b: values[3 * i + 2]
        }))
      );
    }
    assert.equal(hex(bytes), v.hex);
  });
}
for (const [i, r] of oracle.responses.entries())
  test(`Pwnage original DPI parser ${i + 1}`, () => {
    const kind = which(r.name),
      frame = Uint8Array.from(Buffer.from(r.hex, 'hex')),
      raw = new Uint8Array(77);
    raw.set(frame, 5);
    const bytes = codec.decodePwnageDpiReply(
      new DataView(raw.buffer, 5, 64),
      codec.encodePwnageDpiRead(kind, kind === 'maximum' ? undefined : r.args[0])
    );
    const value =
      kind === 'table'
        ? codec.decodePwnageDpiTable(bytes).flatMap(s => [s.x, s.y])
        : kind === 'colors'
          ? codec.decodePwnageDpiColors(bytes).flatMap(c => [c.r, c.g, c.b])
          : kind === 'active'
            ? codec.decodePwnageDpiActive(bytes)
            : codec.decodePwnageDpiMaximum(bytes);
    assert.deepEqual(value, r.parsed);
    if (r.editable === false) {
      const stages = codec.decodePwnageDpiTable(bytes);
      assert.equal(
        codec.validPwnageDpiSnapshot({ stages, active: 0, colors: stages.map(() => ({ r: 0, g: 0, b: 0 })) }),
        false
      );
    }
  });
for (const profile of [0, 1, 4])
  test(`Pwnage DPI profile ${profile} uses the original three-step order`, async () => {
    const d = new Device();
    d.profile = profile;
    const { s, state } = await connected(d),
      before = structuredClone(d.profiles);
    try {
      assert.deepEqual(state.dpiTable, {
        min: 50,
        max: 36000,
        step: 1,
        minStages: 2,
        maxStages: 2,
        axes: 'independent'
      });
      assert.equal(state.telemetry.dpiY, 500);
      const stages = [
          { y: 51, x: 50 },
          { y: 1800, x: 1600 }
        ],
        after = await s.setDpiTable(stages, yes);
      assert.deepEqual(after.telemetry.dpiStages, [
        { x: 50, y: 51 },
        { x: 1600, y: 1800 }
      ]);
      const writes = d.writes();
      assert.equal(writes.length, 3);
      assert.deepEqual(
        writes.map(b => [b[4], b[5]]),
        [
          [1, 1],
          [1, 2],
          [2, 1]
        ]
      );
      assert.equal(
        hex(writes[0]),
        oracle.vectors.find(
          v => v.name === 'set_device_dpi_stages_info' && v.args[0] === profile && v.args[1] === 2
        ).hex
      );
      assert.equal(after.activeDpiStage.current, 1);
      assert.deepEqual(after.dpiColors.colors, before[profile].colors);
      for (let i = 0; i < before.length; i++)
        assert.deepEqual(
          d.profiles[i],
          i === profile
            ? {
                ...before[i],
                stages: [
                  { x: 50, y: 51 },
                  { x: 1600, y: 1800 }
                ]
              }
            : before[i]
        );
    } finally {
      await s.disconnect();
    }
  });
test('Pwnage active selection and DPI color changes each use one independent native setter', async () => {
  const { d, s } = await connected();
  try {
    await s.setActiveDpiStage(2, yes);
    assert.equal(d.writes().length, 1);
    assert.deepEqual([d.writes()[0][4], d.writes()[0][5], d.writes()[0][7]], [1, 2, 2]);
    const old = structuredClone(d.profiles);
    await s.setDpiColor(2, { b: 3, g: 2, r: 1 }, yes);
    assert.equal(d.writes().length, 2);
    assert.deepEqual(d.profiles[0].stages, old[0].stages);
    assert.equal(d.profiles[0].active, 1);
    assert.deepEqual(d.profiles[0].colors[1], { r: 1, g: 2, b: 3 });
    await s.setDpiStage(1, 1200, yes);
    assert.equal(d.writes().length, 5);
    assert.deepEqual(d.profiles[0].stages, [
      { x: 1200, y: 1200 },
      { x: 800, y: 900 }
    ]);
    assert.equal(d.profiles[0].active, 1);
    await s.setDpi(1600, yes);
    assert.equal(d.writes().length, 8);
    assert.deepEqual(d.profiles[0].stages[1], { x: 1600, y: 1600 });
    assert.deepEqual(d.profiles[0].colors[1], { r: 1, g: 2, b: 3 });
  } finally {
    await s.disconnect();
  }
});
test('Pwnage DPI validates range, retained count, consent and field shapes before I/O', async () => {
  const { d, s } = await connected();
  try {
    const count = d.sends.length;
    for (const call of [
      () => s.setDpi(1000),
      () => s.setDpi(49, yes),
      () => s.setDpi(36001, yes),
      () => s.setDpi(NaN, yes),
      () => s.setDpiStage(0, 800, yes),
      () => s.setActiveDpiStage(3, yes),
      () => s.setDpiTable([{ x: 800, y: 800 }], yes),
      () =>
        s.setDpiTable(
          [
            { x: 800, y: 800, extra: 0 },
            { x: 800, y: 800 }
          ],
          yes
        ),
      () => s.setDpiColor(1, { r: 256, g: 0, b: 0 }, yes)
    ])
      await assert.rejects(call);
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});
for (const command of [0x81, 0x82])
  test(`Pwnage DPI GET ${command} failure leaves scalar controls usable`, async () => {
    const d = new Device();
    d.unsupported.add(command);
    const { s, state } = await connected(d);
    try {
      assert.equal(state.dpi, undefined);
      assert.equal(state.activeDpiStage, undefined);
      assert.ok(state.featureIssues.some(i => i.feature === 'dpi'));
      await s.setPollingRate(2000, yes);
      await s.setMotionSync(false, yes);
      assert.equal(d.writes().length, 2);
      assert.equal(d.opened, true);
      d.unsupported.clear();
      assert.ok((await s.read()).dpiTable);
    } finally {
      await s.disconnect();
    }
  });
test('missing DPI range preserves device values, active selection, color and scalar controls', async () => {
  const d = new Device();
  d.unsupported.add(0x8c);
  const { s, state } = await connected(d);
  try {
    assert.equal(state.dpi, undefined);
    assert.equal(state.telemetry.dpiX, 400);
    assert.ok(state.activeDpiStage);
    assert.ok(state.dpiColors);
    await assert.rejects(s.setDpi(800, yes), { code: 'unavailable' });
    await s.setActiveDpiStage(2, yes);
    await s.setDpiColor(1, { r: 3, g: 2, b: 1 }, yes);
    await s.setPollingRate(500, yes);
    assert.equal(d.writes().length, 3);
    d.unsupported.clear();
    d.maximumDpi = 26000;
    const read = await s.read();
    assert.equal(read.dpi.max, 26000);
    await assert.rejects(s.setDpi(26001, yes));
  } finally {
    await s.disconnect();
  }
});
test('Pwnage range loss during DPI preflight sends no SET and keeps the transport open', async () => {
  const { d, s } = await connected();
  try {
    d.unsupported.add(0x8c);
    await assert.rejects(s.setDpi(800, yes), /range/);
    assert.equal(d.writes().length, 0);
    assert.equal(d.opened, true);
    await s.read();
    await s.setMotionSync(false, yes);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
for (const failAt of [1, 2, 3])
  test(`Pwnage DPI acknowledgement failure at step ${failAt} never retries or advances`, async () => {
    const { d, s } = await connected();
    try {
      d.transform = (bytes, q) => {
        if (q[5] < 0x80 && d.writes().length === failAt) bytes[0] = 0xa2;
      };
      let published = 0;
      s.addEventListener('statechange', () => published++);
      await assert.rejects(
        s.setDpiTable(
          [
            { x: 1200, y: 1300 },
            { x: 1400, y: 1500 }
          ],
          yes
        ),
        /step/
      );
      assert.equal(d.writes().length, failAt);
      assert.equal(published, 0);
      assert.equal(d.opened, true);
    } finally {
      await s.disconnect();
    }
  });
for (const fault of ['ignored', 'color-damage', 'profile-change', 'missing-readback'])
  test(`Pwnage complete DPI edit ${fault} is reported as uncertain`, async () => {
    const { d, s } = await connected();
    try {
      if (fault === 'ignored') d.ignoreWrites = true;
      if (fault === 'color-damage')
        d.onWrite = q => {
          if (q[4] === 2) d.profiles[0].colors[0].r ^= 1;
        };
      if (fault === 'profile-change') d.onWrite = () => (d.profile = 1);
      if (fault === 'missing-readback')
        d.onWrite = q => {
          if (q[4] === 2) d.unsupported.add(0x81);
        };
      await assert.rejects(s.setDpi(1200, yes), /readback|profile/);
      assert.equal(d.writes().length, fault === 'profile-change' ? 1 : 3);
      assert.equal(d.opened, true);
    } finally {
      await s.disconnect();
    }
  });
test('Pwnage DPI pipeline restores native intermediate active/color side effects', async () => {
  const { d, s } = await connected(),
    before = structuredClone(d.profiles[0]);
  d.onWrite = q => {
    if (q[4] === 1 && q[5] === 1) {
      d.profiles[0].active = 1;
      d.profiles[0].colors = [
        { r: 0, g: 0, b: 0 },
        { r: 0, g: 0, b: 0 }
      ];
    }
  };
  try {
    await s.setDpiStage(2, 1234, yes);
    assert.equal(d.profiles[0].active, before.active);
    assert.deepEqual(d.profiles[0].colors, before.colors);
    assert.deepEqual(d.profiles[0].stages[1], { x: 1234, y: 1234 });
    assert.equal(d.writes().length, 3);
  } finally {
    await s.disconnect();
  }
});
test('Pwnage preserves additional stored colors beyond the visible DPI stage count', async () => {
  const d = new Device();
  d.profiles[0].colors.push(...Array.from({ length: 4 }, (_, i) => ({ r: 11 + i, g: 22 + i, b: 33 + i })));
  const hidden = structuredClone(d.profiles[0].colors.slice(2)),
    { s, state } = await connected(d);
  try {
    assert.equal(state.dpiColors.colors.length, 2);
    await s.setDpiStage(1, 1200, yes);
    assert.deepEqual(d.profiles[0].colors.slice(2), hidden);
    assert.equal(d.writes()[2][3], 19);
    await s.setDpiColor(2, { r: 3, g: 2, b: 1 }, yes);
    assert.deepEqual(d.profiles[0].colors.slice(2), hidden);
  } finally {
    await s.disconnect();
  }
});
test('Pwnage six existing stages remain editable without inventing an add-stage action', async () => {
  const d = new Device();
  d.profiles[0].stages = Array.from({ length: 6 }, (_, i) => ({ x: 800 * (i + 1), y: 900 * (i + 1) }));
  d.profiles[0].colors = Array.from({ length: 6 }, (_, i) => ({ r: i, g: i + 1, b: i + 2 }));
  d.profiles[0].active = 5;
  const { s, state } = await connected(d);
  try {
    assert.equal(state.dpiTable.minStages, 6);
    assert.equal(state.dpiTable.maxStages, 6);
    await s.setDpi(1234, yes);
    assert.deepEqual(d.profiles[0].stages[5], { x: 1234, y: 1234 });
    assert.equal(d.profiles[0].active, 5);
    assert.equal(d.writes()[0][3], 26);
  } finally {
    await s.disconnect();
  }
});
test('Pwnage unchanged edits and caller mutation cannot rewrite hidden stages', async () => {
  const { d, s, state } = await connected();
  try {
    const original = structuredClone(d.profiles[0]);
    state.telemetry.dpiStages[0].x = 999;
    state.dpiColors.colors[0].r = 0;
    await s.setActiveDpiStage(1, yes);
    await s.setDpiTable(structuredClone(original.stages), yes);
    assert.equal(d.writes().length, 0);
    const draft = [
        { x: 1300, y: 1400 },
        { x: 1500, y: 1600 }
      ],
      pending = s.setDpiTable(draft, yes);
    draft[0].x = 3300;
    await pending;
    assert.equal(d.profiles[0].stages[0].x, 1300);
    const first = s.setDpiStage(1, 1700, yes),
      second = s.setDpiColor(2, { r: 1, g: 2, b: 3 }, yes),
      results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes().length, 6);
  } finally {
    await s.disconnect();
  }
});
