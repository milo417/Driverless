import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {buildHarnessInventory, HARNESS_INVENTORY_INPUT_PATHS, loadHarnessInventory} from '../scripts/research/harness-inventory.mjs';
import {FAMILIES, familyForAdapter} from '../scripts/research/harness-families.mjs';
import {buildAllResearchReport} from '../scripts/research/harness-report.mjs';
import {digest, runCodecChecks} from '../scripts/research/harness-components.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const bundle = await build({absWorkingDir:projectRoot, entryPoints:['lib/catalog-view.ts'], bundle:true, write:false, platform:'node', format:'esm'});
const localCatalogView = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const registryBundle = await build({absWorkingDir:projectRoot, entryPoints:['lib/protocols/registry.ts'], bundle:true, write:false, platform:'node', format:'esm'});
const {MOUSE_DRIVERS} = await import(`data:text/javascript;base64,${Buffer.from(registryBundle.outputFiles[0].text).toString('base64')}`);
const fixtureCatalogView = {...localCatalogView, buildCatalogView:records => localCatalogView.buildCatalogView(records, false)};
function record(id, model, overrides = {}) {
  return {id, brand:'Fixture', model, protocol:'fixture-protocol', identityKind:'usb-product', identifiers:[{vendorId:0x1234, productId:0x5678}], sourceUrl:'https://example.invalid/zh-cn/device', upstreamStatus:'not-stated', upstreamVerified:null, mouseLabStatus:'catalog-only', ...overrides};
}
function fixture() {
  const discoveryRecords = [{sourceId:7, slug:'unknown-seven', brand:'Unknown Brand', model:'Unmapped Model', sourceUrl:'https://example.invalid/discovery'}];
  return {
    catalogs:[{schemaVersion:1, id:'fixture-a', records:[record('a', 'Model A')]}, {schemaVersion:1, id:'fixture-b', records:[record('b', 'Model B'), record('keyboard', 'Keyboard', {identityKind:'keyboard'})]}],
    live:{schemaVersion:1, observedAt:'2026-09-08T00:00:00Z', rows:[{brand:'Unknown', model:'Browser please support', upstreamStatus:'Requested'}]},
    supported:{schemaVersion:1, id:'static-fixture', commit:'fixture-commit', records:[{brand:'Fixture', model:'Model A', pids:[0x5678], line:3}]},
    discovery:{schemaVersion:1, recordCount:1, coverage:{complete:true, expectedCount:1, receivedCount:1, uniqueIds:1, uniqueSlugs:1}, records:discoveryRecords},
    catalogView:fixtureCatalogView,
  };
}

test('inventory retains every source row once, including unknown and non-mouse entries', () => {
  const input = fixture(), before = structuredClone({...input, catalogView:null});
  const inventory = buildHarnessInventory(input);
  assert.equal(inventory.rows.length, 6);
  assert.equal(new Set(inventory.rows.map(row => row.sourceKey)).size, 6);
  assert.equal(inventory.counts.sourceRows, 6);
  assert.equal(inventory.counts.mappedSourceRows, 6);
  assert.equal(inventory.counts.omittedSourceRows, 0);
  assert.equal(inventory.rows.find(row => row.recordId === 'keyboard').classification, 'non-mouse');
  assert.equal(inventory.rows.find(row => row.model === 'Browser please support').classification, 'unknown');
  assert.equal(inventory.rows.find(row => row.recordId === 'a').source.url, 'https://example.invalid/zh-cn/device');
  assert.deepEqual({...input, catalogView:null}, before);
  assert.deepEqual(inventory.safety, {vendorCodeExecuted:false, hardwareAccessed:false, runtimePromotion:false});
});

test('shared USB declarations keep different model groups and exact source links', () => {
  const inventory = buildHarnessInventory(fixture());
  const groupA = inventory.groups.find(group => group.name === 'Model A');
  const groupB = inventory.groups.find(group => group.name === 'Model B');
  assert.notEqual(groupA.key, groupB.key);
  assert.deepEqual(groupA.options[0].identifier, groupB.options[0].identifier);
  assert.deepEqual(groupA.sourceKeys, [JSON.stringify(['fixture-a', 'a'])]);
  assert.deepEqual(groupB.options[0].sourceKeys, [JSON.stringify(['fixture-b', 'b'])]);
  assert.equal(inventory.groups.flatMap(group => group.sourceKeys).length, inventory.currentCatalogCounts.entries);
  assert.equal(inventory.groups.find(group => group.name === 'Keyboard').options[0].identifier, null);
});

test('historical labels and PIDs and discovery metadata never become USB identities or family matches', () => {
  const input = fixture();
  input.supported.records[0].identifiers = [{vendorId:0x1234, productId:0x5678}];
  input.supported.records[0].protocol = 'not-an-established-family';
  input.supported.records[0].identityKind = 'keyboard';
  input.catalogs[0].records[0].identityKind = 'unknown-future-identity-kind';
  input.discovery.records[0].identifiers = [{vendorId:0x1234, productId:0x5678}];
  input.discovery.records[0].protocol = 'not-an-established-family';
  const inventory = buildHarnessInventory(input);
  for (const row of inventory.rows.filter(row => row.scope !== 'current')) {
    assert.deepEqual(row.identifiers, []);
    assert.deepEqual(row.protocolClues, []);
    assert.deepEqual(row.runtimeCandidates, []);
    assert.equal(row.hardwareVerified, false);
  }
  assert.deepEqual(inventory.rows.find(row => row.sourceKind === 'static-list').knownProductIds, [0x5678]);
  assert.equal(inventory.rows.find(row => row.sourceKind === 'static-list').classification, 'non-mouse');
  assert.equal(inventory.rows.find(row => row.recordId === 'a').classification, 'unknown');
  assert.equal(inventory.currentCatalogCounts.sourceRows, 3);
  assert.equal(inventory.currentCatalogCounts.groups, 3);
  assert.equal(inventory.counts.historicalRows, 2);
  assert.equal(inventory.counts.discoveryRows, 1);
  assert.equal(inventory.counts.rows, inventory.counts.currentRows + inventory.counts.historicalRows + inventory.counts.discoveryRows);
});

test('local candidate additions have their own source keys and do not inflate original source counts', () => {
  const input = fixture(); input.catalogView = localCatalogView;
  const inventory = buildHarnessInventory(input), localRows = inventory.rows.filter(row => row.sourceKind === 'local-adapter');
  assert.ok(localRows.length > 0);
  assert.equal(inventory.counts.sourceRows, 6);
  assert.equal(inventory.counts.rows, 6 + localRows.length);
  assert.equal(inventory.currentCatalogCounts.entries, 3 + localRows.length);
  assert.equal(inventory.currentCatalogCounts.localAdapterRows, localRows.length);
  for (const row of localRows) assert.equal(row.sourceId, 'driverless-adapters');
});

test('every actual runtime candidate reaches a harness component and a full report', () => {
  const input = fixture(); input.catalogView = localCatalogView;
  const inventory = buildHarnessInventory(input);
  const adapters = new Set(MOUSE_DRIVERS.flatMap(driver=>driver.adapterIds));
  assert.ok(adapters.has('razer-mouse-config'));
  for (const adapterId of adapters) {
    const family = familyForAdapter(adapterId);
    assert.ok(family, `Missing harness component for ${adapterId}`);
    assert.equal(FAMILIES.filter(item=>item.adapterIds.includes(adapterId)).length,1);
    assert.ok(family.files.includes('lib/protocols/hid-close.ts'));
  }
  const report = buildAllResearchReport(inventory,[],[]);
  assert.equal(report.counts.plannedRows,inventory.rows.length);
  assert.equal(report.counts.runtimePromotions,0);
  for (const item of report.workItems.filter(item=>item.hasRuntimeCandidate)) assert.ok(item.components.length);
});

test('HID++ extended DPI and KOONE button codecs remain fingerprinted family inputs', async t => {
  // Child protocol checks need their normal TAP reporter, not the parent test IPC context.
  const testContext = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (testContext === undefined) delete process.env.NODE_TEST_CONTEXT; else process.env.NODE_TEST_CONTEXT = testContext; });
  const root = await mkdtemp(path.join(tmpdir(), 'driverless-family-lineage-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const fixtureTest = 'tests/hid-lineage.test.mjs';
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, fixtureTest), "import test from 'node:test';\ntest('offline lineage fixture', () => {});\n");
  for (const [id, codecPath] of [
    ['hidpp', 'lib/protocols/hidpp-extended-codec.ts'],
    ['koone', 'lib/protocols/koone-button-codec.ts'],
    ['koone', 'lib/protocols/compx-classic-buttons.ts'],
    ['compx', 'lib/protocols/compx-classic-buttons.ts'],
  ]) {
    const family = FAMILIES.find(item => item.id === id);
    assert.ok(family?.files.includes(codecPath), `${id} must fingerprint ${codecPath}`);
    for (const file of family.files) {
      await mkdir(path.dirname(path.join(root, file)), {recursive:true});
      await writeFile(path.join(root, file), await readFile(path.join(projectRoot, file)));
    }
    // Exercise the real lineage collector without rerunning device session suites.
    const recipe = {...family, tests:[fixtureTest]};
    const original = await runCodecChecks(root, recipe);
    const bytes = await readFile(path.join(root, codecPath));
    assert.equal(original.lineage.find(item => item.path === codecPath)?.sha256, digest(bytes));
    const changed = Buffer.concat([bytes, Buffer.from('\n// lineage mutation fixture\n')]);
    await writeFile(path.join(root, codecPath), changed);
    const updated = await runCodecChecks(root, recipe);
    assert.equal(updated.lineage.find(item => item.path === codecPath)?.sha256, digest(changed));
    assert.notDeepEqual(updated.lineage, original.lineage, `${id} codec changes must invalidate prior lineage`);
    assert.deepEqual(updated.lineage.filter(item => item.path !== codecPath), original.lineage.filter(item => item.path !== codecPath));
  }
});

test('new SteelSeries runtime families fingerprint their independent fixtures, contracts and executable suites', async t => {
  const testContext = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (testContext === undefined) delete process.env.NODE_TEST_CONTEXT; else process.env.NODE_TEST_CONTEXT = testContext; });
  const root = await mkdtemp(path.join(tmpdir(), 'driverless-steelseries-lineage-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const fixtureTest = 'tests/hid-steelseries-lineage.test.mjs';
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, fixtureTest), "import test from 'node:test';\ntest('offline lineage fixture', () => {});\n");
  for (const slug of ['prime-mini', 'rival5', 'rival3-gen2', 'prime-wired']) {
    const adapterId = `steelseries-${slug}`, family = familyForAdapter(adapterId);
    assert.equal(family.id, adapterId); assert.equal(family.kind, 'runtime-implementation');
    assert.deepEqual(family.adapterIds, [adapterId]);
    const codec = `lib/protocols/steelseries-${slug}-codec.ts`, session = `lib/protocols/steelseries-${slug}-session.ts`;
    const helper = `tests/helpers/steelseries-${slug}-device.mjs`;
    const contract = `research/artifacts/steelseries-${slug}-${slug === 'prime-mini' ? 'contract-20261020' : '20261021'}.json`;
    for (const file of [codec, session, helper, contract, 'lib/protocols/hid-close.ts']) assert.ok(family.files.includes(file), `${adapterId} must fingerprint ${file}`);
    const extra = slug === 'prime-mini' ? [`tests/hid-steelseries-${slug}-controls.test.mjs`, 'tests/hid-steelseries-linked-tables.test.mjs']
      : slug === 'rival3-gen2' ? [`tests/hid-steelseries-${slug}-table.test.mjs`, `tests/hid-steelseries-${slug}-buttons.test.mjs`] : ['tests/hid-steelseries-linked-tables.test.mjs', ...(slug === 'rival5' ? ['tests/hid-steelseries-rival5-buttons.test.mjs'] : [])];
    assert.deepEqual(family.tests, [`tests/hid-steelseries-${slug}-codec.test.mjs`, `tests/hid-steelseries-${slug}.test.mjs`, ...extra, 'tests/hid-steelseries-firmware-refresh.test.mjs']);
    for (const file of family.files) {
      await mkdir(path.dirname(path.join(root, file)), {recursive:true});
      await writeFile(path.join(root, file), await readFile(path.join(projectRoot, file)));
    }
    // Test the real lineage collector without repeating the long mocked-HID suites.
    const recipe = {...family, tests:[fixtureTest]};
    const original = await runCodecChecks(root, recipe);
    for (const file of [codec, session, helper, contract]) {
      const bytes = await readFile(path.join(root, file));
      assert.equal(original.lineage.find(item => item.path === file)?.sha256, digest(bytes));
      const changed = Buffer.concat([bytes, Buffer.from('\n')]);
      await writeFile(path.join(root, file), changed);
      const updated = await runCodecChecks(root, recipe);
      assert.equal(updated.lineage.find(item => item.path === file)?.sha256, digest(changed));
      assert.notDeepEqual(updated.lineage, original.lineage, `${adapterId} ${file} changes must invalidate lineage`);
      assert.deepEqual(updated.lineage.filter(item => item.path !== file), original.lineage.filter(item => item.path !== file));
      await writeFile(path.join(root, file), bytes);
    }
  }
});

test('duplicate origins and incomplete discovery coverage fail explicitly', () => {
  const duplicate = fixture(); duplicate.catalogs[0].records.push({...duplicate.catalogs[0].records[0]});
  assert.throws(() => buildHarnessInventory(duplicate), /Duplicate inventory source key/);
  const incomplete = fixture(); incomplete.discovery.coverage.complete = false;
  assert.throws(() => buildHarnessInventory(incomplete), /EloShapes discovery coverage/);
  const missing = fixture(); delete missing.discovery;
  assert.throws(() => buildHarnessInventory(missing), /fixed EloShapes discovery/);
});

test('loader reports the fixed discovery file when it is missing instead of returning a partial inventory', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'driverless-inventory-'));
  try {
    const input = fixture();
    const files = [...HARNESS_INVENTORY_INPUT_PATHS.catalogs.map((filename, index) => [filename, input.catalogs[index]]), [HARNESS_INVENTORY_INPUT_PATHS.live, input.live], [HARNESS_INVENTORY_INPUT_PATHS.supported, input.supported]];
    for (const [filename, document] of files) {
      await mkdir(path.dirname(path.join(root, filename)), {recursive:true});
      await writeFile(path.join(root, filename), JSON.stringify(document));
    }
    await assert.rejects(loadHarnessInventory(root), error => error.message.includes(HARNESS_INVENTORY_INPUT_PATHS.discovery) && error.message.includes('unavailable'));
  } finally { await rm(root, {recursive:true, force:true}); }
});
