import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const capture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/vendor-virtual-hid-lamzu-20260909.json', import.meta.url),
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
const codec = await vite.ssrLoadModule('/lib/protocols/compx-codec.ts');
const buttons = await vite.ssrLoadModule('/lib/protocols/compx-classic-buttons.ts');

test('Driverless reproduces all ten SET frames emitted by the actual official LAMZU UI', () => {
  // These are frozen outbound bytes from www.lamzu.net, not encoder-generated fixtures.
  const dpi = {
    operation: 'dpi-stages',
    stages: [
      { x: 850, y: 850 },
      { x: 2000, y: 2000 },
      { x: 6400, y: 6400 }
    ]
  };
  const stage = { operation: 'active-stage', stage: 1 };
  const expected = [
    ['official-ui-stage1-x-850', [stage, stage, dpi, dpi]],
    ['official-ui-enable-hyper', [{ operation: 'hyper-mode', value: true }]],
    ['official-ui-enable-20k', [{ operation: 'tracking-mode', value: true }]],
    [
      'official-ui-disable-hyper-and-20k',
      [
        { operation: 'hyper-mode', value: false },
        { operation: 'tracking-mode', value: false }
      ]
    ],
    [
      'official-ui-dpi-lock-850',
      [
        {
          operation: 'button-parameters',
          button: 4,
          actionId: 'dpi.lock',
          values: { dpi: 850 },
          dpiMax: 30000
        }
      ]
    ],
    [
      'official-ui-repeat-click-3-50',
      [
        {
          operation: 'button-parameters',
          button: 4,
          actionId: 'mouse.repeat-click',
          values: { count: 3, interval: 50 },
          dpiMax: 30000
        }
      ]
    ]
  ];
  assert.equal(capture.hardwareVerified, false);
  assert.equal(capture.actions.length, expected.length);
  let frames = 0;
  for (const [name, writes] of expected) {
    const action = capture.actions.find(item => item.name === name);
    assert.ok(action, name);
    assert.deepEqual(
      action.writes,
      writes.map(write =>
        Array.from(codec.encodeCompxWrite({ target: 2, profile: 1, dialect: 'lamzu', ...write }))
      ),
      name
    );
    frames += writes.length;
  }
  assert.equal(frames, 10);
});

test('modeled GET responses agree with the values freshly decoded by the official UI', () => {
  // Replies originate in the virtual device. This checks two clients agree,
  // and deliberately makes no claim about physical firmware behavior.
  assert.equal(capture.reentry.receiveErrors, 0);
  assert.equal(capture.reentry.writeCountUnchanged, true);
  assert.deepEqual(capture.reentry.parameterInputs, ['3', '50']);
  function payload(page, command, query, button) {
    const frames = capture.reentry.rawReplies.filter(
      item =>
        item.bytes[4] === page &&
        item.bytes[5] === command &&
        (button === undefined || item.bytes[7] === button)
    );
    assert.equal(frames.length, 1);
    const bytes = Uint8Array.from(frames[0].bytes);
    return codec.decodeCompxReply(new DataView(bytes.buffer), {
      target: 2,
      profile: 1,
      dialect: 'lamzu',
      ...query
    }).payload;
  }
  const stages = codec.decodeCompxDpiStages(payload(1, 129, { operation: 'dpi-stages' }), 1);
  assert.deepEqual(
    stages.flatMap(stage => [String(stage.x), String(stage.y)]),
    capture.reentry.dpiInputs
  );
  assert.equal(codec.decodeCompxActiveStage(payload(1, 130, { operation: 'dpi-stage' }), 1, 3), 1);
  const bytes = payload(3, 128, { operation: 'button-mapping', button: 4 }, 4);
  const row = { id: bytes[1], type: bytes[3], data: Array.from(bytes.slice(5, 5 + bytes[4])) };
  assert.deepEqual(buttons.compxClassicParameters(row, 'lamzu', 30000), {
    current: 'mouse.repeat-click',
    parameters: { count: 3, interval: 50 }
  });
});

test('Driverless reproduces all five SET frames emitted by the actual official WLMOUSE UI', async () => {
  const wl = JSON.parse(
    await readFile(
      new URL('../research/artifacts/vendor-virtual-hid-wlmouse-20260909.json', import.meta.url),
      'utf8'
    )
  );
  const expected = [
    ['official-wl-enable-hyper', [{ operation: 'hyper-mode', value: true }]],
    ['official-wl-enable-20k', [{ operation: 'tracking-mode', value: true }]],
    [
      'official-wl-disable-hyper-and-20k',
      [
        { operation: 'hyper-mode', value: false },
        { operation: 'tracking-mode', value: false }
      ]
    ],
    [
      'official-wl-dpi-lock-850',
      [
        {
          operation: 'button-parameters',
          button: 4,
          actionId: 'dpi.lock',
          values: { dpi: 850 },
          dpiMax: 26000
        }
      ]
    ]
  ];
  assert.equal(wl.hardwareVerified, false);
  assert.equal(wl.actions.length, expected.length);
  assert.equal(wl.initialRead.settingsWrites, 0);
  assert.equal(wl.initialRead.receiveErrors, 0);
  for (const [name, writes] of expected) {
    const action = wl.actions.find(item => item.name === name);
    assert.ok(action, name);
    assert.deepEqual(
      action.writes,
      writes.map(write =>
        Array.from(codec.encodeCompxWrite({ target: 2, profile: 1, dialect: 'wlmouse', ...write }))
      ),
      name
    );
  }
  assert.equal(
    wl.actions.reduce((sum, action) => sum + action.writes.length, 0),
    5
  );
  assert.equal(wl.final.uiLabel, 'DPI锁定 850');
  assert.equal(wl.final.receiveErrors, 0);
});

test('official identity batch covers every admitted classic endpoint using exact catalog card names', async () => {
  const evidence = JSON.parse(
    await readFile(
      new URL('../research/artifacts/direct-batch-final-verification-20260909.json', import.meta.url),
      'utf8'
    )
  );
  const path = 'output/browser/vendor-virtual-hid-20260909/classic-official-identity-results.json';
  const original = evidence.artifacts.find(row => row.path === path);
  const retained = evidence.retainedBrowserEvidence?.artifacts.find(row => row.path === path);
  assert.ok(original && retained, 'The SHA-pinned original browser capture must be retained');
  assert.equal(retained.encoding, 'utf8');
  assert.equal(typeof retained.content, 'string');
  const bytes = Buffer.from(retained.content, 'utf8');
  assert.equal(bytes.length, original.bytes);
  assert.equal(original.sha256, '0e8fe25292b3ff83e98b9a732b63ffded292a9eee29e7cc2b56d845efc9053cd');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), original.sha256);
  const batch = JSON.parse(bytes);
  const facts = JSON.parse(
    await readFile(
      new URL(
        '../research/protocol-extraction/compx/classic-performance-buttons-source-facts.json',
        import.meta.url
      ),
      'utf8'
    )
  );
  const { COMPX_CONFIG_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/compx-candidates.ts');
  const candidates = COMPX_CONFIG_CANDIDATES.filter(candidate => candidate.dialect !== 'gwolves');
  const key = row => `${row.vendorId}:${row.productId}:${row.connection}`;
  assert.equal(batch.hardwareVerified, false);
  assert.equal(batch.cases.length, candidates.length);
  assert.equal(new Set(batch.cases.map(key)).size, batch.cases.length);
  assert.deepEqual(batch.cases.map(key).sort(), candidates.map(key).sort());
  const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const row of batch.cases) {
    const source = facts.models.find(
      model => model.sourceSha256 === row.catalogSourceSha256 && model.rowIndex === row.catalogRowIndex
    );
    assert.ok(source, key(row));
    const connection = ['Wired', 'Wireless', 'Wireless4K8K'].find(
      suffix =>
        parseInt(source[`VID${suffix}`], 16) === row.vendorId &&
        parseInt(source[`PID${suffix}`], 16) === row.productId
    );
    assert.ok(connection, key(row));
    const suffix =
      row.dialect === 'lamzu' && connection !== 'Wired' ? (connection === 'Wireless' ? ' 1K' : ' 8K') : '';
    assert.deepEqual(row.cardAlts.map(normalize), [normalize(source.ModelEN + suffix)], key(row));
    assert.equal(row.opened, true, key(row));
    assert.ok(row.reads >= 5, key(row));
    assert.equal(row.writes, 0, key(row));
    assert.deepEqual(row.errors, [], key(row));
  }
});
