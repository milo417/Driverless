import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const names = {
  razer: 'razer',
  corsair: 'corsair',
  buttons: 'darmoshark-button',
  lights: 'darmoshark-light',
  endgame: 'endgame-profile',
  ksnake: 'ksnake',
  keychron: 'keychron',
  compx: 'compx',
  pwnage: 'pwnage-dpi',
  roccat: 'roccat'
};
const compiled = await build({
  stdin: {
    contents: Object.entries(names)
      .map(([key, name]) => `export * as ${key} from './lib/protocols/${name}-codec.ts';`)
      .join('\n'),
    resolveDir: process.cwd()
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  logLevel: 'silent'
});
const c = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`
);
const family = { format: 'openrazer', polling: 'legacy', dpiMax: 26000, pollingRates: [125, 500, 1000] };
const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const profilePages = () => {
  const pages = Object.fromEntries(
    [
      [0, 50],
      [1, 25],
      [2, 36],
      [3, 12],
      [4, 5],
      [6, 10]
    ].map(([page, size]) => {
      const bytes = new Uint8Array(size);
      bytes.set([page, 2, 2, 3]);
      return [page, bytes];
    })
  );
  [401, 801, 1601, 3201].forEach((value, i) =>
    new DataView(pages[0].buffer).setUint16(4 + 2 * i, value, true)
  );
  [400, 800, 1600, 3200].forEach((value, i) =>
    new DataView(pages[3].buffer).setUint16(4 + 2 * i, value, true)
  );
  pages[0][16] = 1;
  pages[0].set([0, 0, 1, 7], 17);
  pages[0][23] = 1;
  return pages;
};
const endgameModel = { vendorId: 0x3367, productId: 0x1906, model: 'OP1', dpiMax: 26000, rgb: false };
const ksnakeConfig = () => ({
  raw: new Uint8Array(64),
  lightMode: 0,
  rate: 1000,
  stageCount: 3,
  activeStage: 2,
  stages: [400, 800, 1600, 0, 0, 0],
  scroll: 0,
  lod: 0,
  sensor: 0,
  debounce: 0,
  sleep: 0,
  highspeed: 0,
  wake: 0,
  moveLight: 0
});
const lightPages = () =>
  [0, 1].map(page => {
    const b = new Uint8Array(64);
    b.set([5, page, 0x83, 1]);
    return b;
  });

test('Razer rejects holes in the preserved reserved tuple', () => {
  for (const reserved of [new Array(2), [0, ,], [-1, 0], [256, 0]])
    assert.throws(() =>
      c.razer.encodeRazerWrite(
        {
          operation: 'set-dpi-stages',
          transaction: 1,
          activeStage: 1,
          stages: [{ x: 800, y: 900, reserved }]
        },
        family
      )
    );
  const frame = c.razer.encodeRazerWrite(
    {
      operation: 'set-dpi-stages',
      transaction: 1,
      activeStage: 1,
      stages: [{ x: 800, y: 900, reserved: [0xab, 0xcd] }]
    },
    family
  );
  assert.deepEqual([...frame.slice(11, 18)], [0, 3, 32, 3, 132, 0xab, 0xcd]);
});
test('Razer incomplete firmware components cannot enable rotation', () => {
  const raw = new Array(80);
  raw[0] = 1;
  assert.equal(c.razer.razerRotationFirmwareSupported(raw), false);
  const valid = new Array(80).fill(0);
  valid[2] = 19;
  assert.equal(c.razer.razerRotationFirmwareSupported(valid), true);
});
test('Razer active-stage remains strict for both frame formats', () => {
  for (const format of ['openrazer', 'captured-v4']) {
    const profile = { ...family, format };
    const raw = new Uint8Array(format === 'openrazer' ? 38 : 80);
    raw.set([1, 1, 1, 1, 3, 32, 3, 132]);
    assert.deepEqual(c.razer.readRazerDpiStages(raw, profile).stages[0], { x: 800, y: 900 });
    for (const active of [0, 2, 255]) {
      const bad = raw.slice();
      bad[1] = active;
      assert.throws(() => c.razer.readRazerDpiStages(bad, profile), /active DPI stage/);
      assert.throws(() => c.razer.decodeRazerDpiStages(bad, profile));
    }
    assert.throws(() => c.razer.readRazerDpiStages(raw.subarray(1), profile));
    assert.throws(() =>
      c.razer.encodeRazerWrite(
        { operation: 'set-dpi-stages', transaction: 1, activeStage: 0, stages: [{ x: 800, y: 900 }] },
        profile
      )
    );
  }
});
test('Corsair identity refuses an incomplete interval field', () => {
  for (const length of [0, 15, 16, 63, 65])
    assert.throws(() => c.corsair.corsairIdentity(new Uint8Array(length)));
  const raw = new Uint8Array(70).subarray(3, 67);
  raw.set([0x34, 0x12, 0x78, 0x56, 0x1c, 0x1b, 0x5c, 0x1b, 1], 8);
  assert.deepEqual(c.corsair.corsairIdentity(raw), {
    firmware: 0x1234,
    bootloader: 0x5678,
    vendorId: 0x1b1c,
    productId: 0x1b5c,
    interval: 1
  });
});
test('Corsair stage refuses missing RGB and keeps mixed GET/SET byte order', () => {
  for (const length of [0, 8, 9, 10, 11, 63, 65])
    assert.throws(() => c.corsair.corsairStage(new Uint8Array(length)));
  const raw = new Uint8Array(70).subarray(3, 67);
  raw.set([9, 96, 10, 40, 61, 78, 99], 5);
  const stage = c.corsair.corsairStage(raw);
  assert.deepEqual(stage, { x: 2400, y: 2600, rgb: [61, 78, 99] });
  assert.deepEqual(
    [...c.corsair.corsairStageWrite(2, stage).slice(0, 12)],
    [7, 19, 210, 0, 1, 96, 9, 40, 10, 61, 78, 99]
  );
});
test('Corsair command direction requires a boolean', () => {
  for (const direction of ['false', 1, {}, null])
    assert.throws(() => c.corsair.corsairPacket(direction, 0x13));
  assert.equal(c.corsair.corsairPacket(false, 0x13)[0], 14);
  assert.equal(c.corsair.corsairPacket(true, 0x13)[0], 7);
});
test('Darmoshark left-click protection needs a full physical-button record', () => {
  for (const raw of [new Uint8Array(), Uint8Array.of(1), Uint8Array.of(1, 0), Uint8Array.of(1, 0, 240)])
    assert.equal(c.buttons.darmosharkKeepsLeft([{ index: 0, raw }], 1, Uint8Array.of(0, 0, 0, 0)), false);
  assert.equal(
    c.buttons.darmosharkKeepsLeft([{ index: -1, raw: Uint8Array.of(1, 0, 240, 0) }], 1, new Uint8Array(4)),
    false
  );
  assert.equal(
    c.buttons.darmosharkKeepsLeft([{ index: 0, raw: Uint8Array.of(1, 0, 240, 0) }], 1, new Uint8Array(4)),
    true
  );
  assert.equal(
    c.buttons.darmosharkKeepsLeft([{ index: 0, raw: Uint8Array.of(1, 0, 240, 0) }], 0, new Uint8Array()),
    false
  );
});
test('Darmoshark light decoder refuses a missing second page', () => {
  const pages = lightPages();
  delete pages[1];
  assert.throws(() => c.lights.decodeDarmosharkLightMode(pages));
  assert.equal(c.lights.decodeDarmosharkLightMode(lightPages()), 0);
});
test('Darmoshark light equality never equates missing or partial pages', () => {
  const a = lightPages(),
    b = lightPages();
  assert.equal(c.lights.sameDarmosharkLights(a, b), true);
  for (const missing of [[], [a[0]], new Array(2), [a[0], a[1].subarray(0, 12)]])
    assert.equal(c.lights.sameDarmosharkLights(missing, b), false);
  b[1][62] = 1;
  assert.equal(c.lights.sameDarmosharkLights(a, b), false);
});
test('Endgame table edits cannot skip unspecified slots', () => {
  const pages = profilePages(),
    snapshot = c.endgame.decodeEndgameProfilePages(pages, endgameModel),
    before = structuredClone(pages);
  const sparse = new Array(4);
  sparse[1] = { x: 1200, y: 1200 };
  assert.throws(() =>
    c.endgame.changeEndgameProfile(snapshot, endgameModel, { kind: 'table', stages: sparse })
  );
  assert.deepEqual(pages, before);
  const next = c.endgame.changeEndgameProfile(snapshot, endgameModel, {
    kind: 'axes',
    stage: 2,
    x: 1200,
    y: 900
  });
  const expected = structuredClone(pages);
  expected[0].set([0xb1, 4], 6);
  expected[3].set([0x85, 3], 6);
  assert.deepEqual(next, expected);
});
test('Endgame save refuses missing, truncated and wrong-target pages before packets', () => {
  for (const mutate of [
    p => delete p[3],
    p => (p[6] = p[6].slice(0, 4)),
    p => (p[1][1] = 1),
    p => (p[3][0] = 4)
  ]) {
    const pages = profilePages();
    mutate(pages);
    assert.throws(() => c.endgame.encodeEndgameProfileSave(pages));
  }
  const pages = profilePages(),
    frames = c.endgame.encodeEndgameProfileSave(pages);
  assert.deepEqual(
    frames.map(f => f[3]),
    [1, 2, 3, 4, 6, 0]
  );
  frames.forEach(f => {
    assert.equal(f[1], 52);
    assert.deepEqual([...f.slice(3, 3 + pages[f[3]].length)], [...pages[f[3]]]);
  });
});
test('Endgame unknown interval cannot satisfy a missing polling target', () => {
  const pages = profilePages();
  pages[0][20] = 255;
  const snapshot = c.endgame.decodeEndgameProfilePages(pages, endgameModel);
  assert.deepEqual(snapshot.polling, { current: 1000, options: [500, 1000] });
  for (const value of [undefined, NaN, 125, null, '500'])
    assert.throws(() => c.endgame.changeEndgameProfile(snapshot, endgameModel, { kind: 'rate', value }));
  const next = c.endgame.changeEndgameProfile(snapshot, endgameModel, { kind: 'rate', value: 500 }),
    expected = structuredClone(pages);
  expected[0][17] = 1;
  assert.deepEqual(next, expected);
  assert.equal(pages[0][20], 255);
});
test('K-snake complete settings reject absent enabled and disabled words', () => {
  for (const index of [0, 5]) {
    const config = ksnakeConfig();
    delete config.stages[index];
    assert.throws(() => c.ksnake.encodeKsnakeConfig(config));
  }
  const config = ksnakeConfig();
  config.stages[5] = 65535;
  const frame = c.ksnake.encodeKsnakeConfig(config);
  assert.deepEqual([...frame.slice(13, 19)], [0x90, 1, 0x20, 3, 0x40, 6]);
  assert.deepEqual([...frame.slice(23, 25)], [255, 255]);
});
test('K-snake complete button table cannot silently erase an absent slot', () => {
  const bindings = [
    [32, 1, 0, 0],
    [32, 2, 0, 0],
    [32, 4, 0, 0],
    [32, 8, 0, 0],
    [32, 16, 0, 0],
    [33, 85, 0, 0],
    [33, 56, 1, 0]
  ];
  delete bindings[2];
  assert.throws(() => c.ksnake.encodeKsnakeButtons({ bindings, raw: new Uint8Array(64) }, 2, [32, 2, 0, 0]));
});
test('Keychron unknown polling plus undefined input cannot create an empty table SET', () => {
  const raw = new Uint8Array(63);
  raw[0] = 6;
  const status = c.keychron.decodeKeychronStatus(viewOf(raw), 'wired');
  assert.equal(status.rate, undefined);
  assert.throws(() => c.keychron.encodeKeychronWrite(status, 'polling-rate', undefined));
  raw[49] = 3;
  raw.set([0, 1, 2], 43);
  const valid = c.keychron.decodeKeychronStatus(viewOf(raw), 'wired');
  assert.deepEqual(
    [...c.keychron.encodeKeychronWrite(valid, 'polling-rate', 500).packet.slice(0, 10)],
    [65, 1, 1, 0, 1, 2, 0, 0, 0, 3]
  );
});
test('CompX G-Wolves slot operations never default a missing slot to zero', () => {
  for (const operation of ['size', 'delete', 'allocate', 'chunk-read', 'chunk-write'])
    for (const slot of [undefined, 0, NaN])
      assert.throws(
        () =>
          c.compx.encodeGwolvesMacroOperation({ operation, slot, size: 1, offset: 0, count: 1, data: [7] }),
        /slot/
      );
  assert.deepEqual(
    [...c.compx.encodeGwolvesMacroOperation({ operation: 'delete', slot: 2 }).slice(0, 8)],
    [0, 0, 2, 2, 4, 2, 0, 2]
  );
  assert.equal(c.compx.encodeGwolvesMacroOperation({ operation: 'capacity' })[5], 128);
});
test('Pwnage all profile writers reject missing profile while the maximum GET stays unprofiled', () => {
  for (const profile of [undefined, -1, 255, NaN])
    for (const write of [
      () => c.pwnage.encodePwnageDpiTable(profile, [{ x: 800, y: 900 }], 26000),
      () => c.pwnage.encodePwnageDpiActive(profile, 0, 1),
      () => c.pwnage.encodePwnageDpiColors(profile, [{ r: 1, g: 2, b: 3 }])
    ])
      assert.throws(write, /profile/);
  assert.equal(c.pwnage.encodePwnageDpiRead('maximum')[6], 0);
  assert.deepEqual([...c.pwnage.encodePwnageDpiActive(254, 0, 1).slice(0, 8)], [0, 0, 2, 2, 1, 2, 255, 1]);
});
test('Pwnage a complete snapshot requires dense stage and color arrays', () => {
  const valid = { stages: [{ x: 800, y: 900 }], colors: [{ r: 1, g: 2, b: 3 }], active: 0, maximum: 26000 };
  assert.equal(c.pwnage.validPwnageDpiSnapshot(valid), true);
  for (const bad of [
    { ...valid, stages: new Array(1) },
    { ...valid, colors: new Array(1) },
    { ...valid, colors: [{ r: 256, g: 2, b: 3 }] }
  ])
    assert.equal(c.pwnage.validPwnageDpiSnapshot(bad), false);
});
test('ROCCAT unknown edit discriminator never becomes a DPI write', () => {
  const raw = new Uint8Array(41);
  raw.set([6, 41, 0]);
  raw[6] = 31;
  raw.fill(3, 7, 17);
  raw[18] = 3;
  raw[39] = 111;
  assert.equal(c.roccat.decodeRoccatSettings(raw).stages[0].x, 400);
  assert.throws(() => c.roccat.patchRoccatSettings(raw, { field: 'unknown', stage: 1, value: 800 }));
  assert.deepEqual(
    [...c.roccat.patchRoccatSettings(raw, { field: 'dpi', stage: 1, value: 800 }).slice(7, 9)],
    [7, 3]
  );
});
