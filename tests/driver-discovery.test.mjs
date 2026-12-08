// Selected mouse-driver loading: source generation/parity, pure discovery,
// real loadMouseSessionFactory caching and the browser value-import boundary.
// HID methods throw if touched. Nothing connects to hardware.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import ts from 'typescript';
import { discoveryArtifacts, generateDiscovery } from '../scripts/driver-discovery.mjs';
import { parseDriverRegistry } from '../scripts/runtime-surface.mjs';
import { descriptor as roccatDescriptor } from './helpers/roccat-native-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const registryText = await readFile(path.join(root, 'lib/protocols/registry.ts'), 'utf8');
const inventory = parseDriverRegistry(registryText).drivers;
const buildModule = async (contents, plugins = []) => (await build({ absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'cjs',
  stdin: { sourcefile: 'driver-discovery-test.ts', resolveDir: root, loader: 'ts', contents }, plugins })).outputFiles[0].text;
function evaluate(script, fixture = {}) {
  const loaded = { exports: {} }; new Function('module', 'exports', 'require', 'fixture', script)(loaded, loaded.exports, require, fixture); return loaded.exports;
}
// One module evaluation keeps eager and generated matcher identities comparable.
const actual = evaluate(await buildModule(`
  export * as eager from './lib/protocols/registry';
  export * as discovery from './lib/protocols/driver-discovery';
  export {MOUSE_DRIVER_LOADERS} from './lib/protocols/driver-loaders';
  export {ADAPTER_CANDIDATES} from './lib/protocols/adapter-metadata';
  export {hidDeviceMembers} from './lib/protocols/hid-feature-group';
`));
// Replace only the import table. The loader under test and the destination
// descriptor resolver are real; a fresh evaluation owns a fresh private cache.
const isolatedScript = await buildModule(`export {loadMouseSessionFactory} from './lib/protocols/load-mouse-driver';`, [{
  name: 'controlled-import-table', setup(builder) {
    builder.onResolve({ filter: /^\.\/driver-loaders$/ }, args => args.importer.endsWith('/load-mouse-driver.ts') ? { path: 'table', namespace: 'controlled' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'controlled' }, () => ({ loader: 'js', contents: 'export const MOUSE_DRIVER_LOADERS=fixture.loaders;' }));
  },
}]);
const isolated = loaders => evaluate(isolatedScript, { loaders }).loadMouseSessionFactory;
function deferred() { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const report = (reportId, reportCount) => ({ reportId, items: [{ reportSize: 8, reportCount }] });
// Same source-derived descriptor forms as catalog-support.test.mjs. These test
// discovery parity and admission boundaries, not protocol or firmware behavior.
function descriptor(adapter) {
  const collection = {usagePage:0xffff, usage:0, inputReports:[], outputReports:[], featureReports:[], children:[]};
  if (adapter.adapterId.startsWith('logitech-hidpp20-')) Object.assign(collection, {usagePage:0xff00, usage:2, inputReports:[report(17,19)], outputReports:[report(17,19)]});
  if (adapter.adapterId === 'corsair-nxp-config') Object.assign(collection,{usagePage:0xffc2,usage:4,featureReports:[report(0,64)]});
  if (adapter.adapterId === 'glorious-v2pro-info') collection.featureReports=[report(0,64)];
  if (adapter.adapterId === 'dell-ms3220-info') Object.assign(collection,{usagePage:0xff01,usage:1,featureReports:[report(8,31)]});
  if (adapter.adapterId === 'moddomouse-config') Object.assign(collection,{usagePage:0xff,usage:1,featureReports:[report(2,11),report(3,23),report(10,128),report(13,15)]});
  if (['sony-inzone-info','bequiet-info'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xff00,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if(adapter.adapterId==='steelseries-rival600')Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,32)],outputReports:[report(0,32)],featureReports:[report(0,578)]});
  if(['steelseries-prime-wireless','steelseries-aerox9-wireless','steelseries-aerox3-wireless-gen2','steelseries-aerox5-wireless','steelseries-aerox3-wireless','steelseries-prime-mini-wireless','steelseries-aerox3-wireless-dle','steelseries-aerox9-wireless-we','steelseries-aerox5-wireless-destiny2','steelseries-aerox5-wireless-diablo4','steelseries-rival5-destiny2'].includes(adapter.adapterId))Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,512)]});
  if (adapter.adapterId === 'wallhack-info') Object.assign(collection,{usagePage:0xff1c,usage:0x92,inputReports:[report(4,63)],outputReports:[report(4,63)]});
  if (adapter.adapterId === 'rapoo-vt-config') Object.assign(collection,{usagePage:0xff00,usage:0x0e,outputReports:[report(6,64)],featureReports:[report(8,64)]});
  if (adapter.adapterId === 'asus-wired-config') Object.assign(collection,{usagePage:0xff01,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if (adapter.adapterId === 'roccat-kone-emp-config') Object.assign(collection,roccatDescriptor());
  if (adapter.adapterId === 'valkyrie-m5-config') Object.assign(collection,{usagePage:0xffff,usage:2,featureReports:[report(0,64)]});
  if (adapter.adapterId === 'scyrox-config') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId === 'darmoshark-config') Object.assign(collection,{usagePage:0xff0a,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if (adapter.adapterId === 'incott-gseries-config') Object.assign(collection,{usagePage:0xff05,usage:1,featureReports:[report(9,8)]});
  if (adapter.adapterId === 'pwnage-stormbreaker-v2') collection.featureReports=[report(0,64)];
  if (adapter.adapterId === 'aula-native-eeprom') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId === 'mchose-mhub-config') Object.assign(collection,{usagePage:0xff01,usage:1,featureReports:[report(0x11,20),report(0x12,64)]});
  if (adapter.adapterId === 'pulsar-cmouse-config') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (['compx-page-config','koone-wired-config','koone-receiver-config'].includes(adapter.adapterId)) collection.featureReports = [report(0,64)];
  if (adapter.adapterId === 'finalmouse-xpanel-config') Object.assign(collection, {usagePage:0xff00, inputReports:[report(adapter.productId === 0x100 ? 5 : 2,63)], outputReports:[report(adapter.productId === 0x100 ? 4 : 1,63)]});
  if (['razer-viper-v4-config','razer-mouse-config'].includes(adapter.adapterId)) Object.assign(collection, {usagePage:0xc, usage:1, featureReports:[{reportId:0,items:[{reportSize:8,reportCount:90,usages:[0xff000002]}]}]});
  if (adapter.adapterId === 'pulsar-vmouse-config') Object.assign(collection, {usagePage:0xff05, usage:1, featureReports:[report(14,63)]});
  if (['atk-eeprom-config','vgn-eeprom-config'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId==='ninjutso-sora-v2') collection.featureReports=[report(5,31),report(4,73)];
  if (adapter.adapterId==='endgame-op1-config') Object.assign(collection,{usagePage:0xff01,usage:2,featureReports:[report(0xa0,1040),report(0xa1,63)]});
  if (adapter.adapterId==='endgame-profile-config') Object.assign(collection,{usagePage:0xffa1,usage:0xa5,featureReports:[report(0,64)]});
  if (adapter.adapterId==='keychron-m6-config') Object.assign(collection,{usagePage:0xffc1,usage:1,inputReports:[report(0xb4,63),report(0xb6,20)],outputReports:[report(0xb3,63),report(0xb5,20)]});
  if (adapter.adapterId==='gwolves-htx-config') Object.assign(collection,{usagePage:0xff02,usage:2,inputReports:[report(8,16)],outputReports:[report(8,16)]});
  if (adapter.adapterId==='steelseries-rival3') Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,32)],outputReports:[report(0,32)],featureReports:[report(0,514)]});
  if (['steelseries-aerox3','steelseries-prime-mini','steelseries-rival3-gen2','steelseries-aerox5'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,514)]});
  if (['steelseries-rival5','steelseries-prime-wired'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,adapter.adapterId==='steelseries-rival5'?512:642)]});
  if (['steelseries-prime-plus','steelseries-rival310','steelseries-sensei310','steelseries-sensei-ten'].includes(adapter.adapterId)) Object.assign(collection,{usagePage:0xffc0,usage:1,inputReports:[report(0,64)],outputReports:[report(0,64)],featureReports:[report(0,adapter.adapterId==='steelseries-prime-plus'?642:262)]});
  if (adapter.adapterId==='gwolves-htm-readback') return {vendorId:adapter.vendorId,productId:adapter.productId,collections:[
    {...collection,usagePage:0xff00,usage:1,featureReports:[report(5,5)]},
    {...collection,usagePage:0xff00,usage:1,featureReports:[report(6,519)]},
  ]};
  if (adapter.adapterId==='keychron-nape-pro') Object.assign(collection,{usagePage:0xff60,usage:0x61,inputReports:[report(0,32)],outputReports:[report(0,32)]});
  if (adapter.adapterId==='zaunkoenig-m2k-m3k-config') Object.assign(collection,{usagePage:0xff00,usage:1,featureReports:[report(2,48),report(3,4)]});
  if (adapter.adapterId==='ksnake-x11-config') Object.assign(collection,{usagePage:0xff01,usage:0x10,inputReports:[report(0,64)],outputReports:[report(0,64)]});
  if (adapter.adapterId==='glorious-eternal-config') return {vendorId:adapter.vendorId,productId:adapter.productId,collections:[
    {...collection,usagePage:0xff01,usage:1,featureReports:[report(4,519)]},
    {...collection,usagePage:0xff00,usage:1,featureReports:[report(5,5)]},
  ]};
  return {vendorId:adapter.vendorId, productId:adapter.productId, collections:[collection]};
}
const candidate = adapterId => { const value = actual.ADAPTER_CANDIDATES.find(item => item.adapterId === adapterId); assert.ok(value, adapterId); return value; };
function noIoDevice(shape, calls = []) {
  const device = Object.assign(new EventTarget(), structuredClone(shape), { productName: 'A label cannot select a driver', opened: false });
  for (const method of ['open', 'close', 'sendReport', 'sendFeatureReport', 'receiveFeatureReport', 'forget']) device[method] = () => { calls.push(method); throw new Error(`Unexpected HID ${method}`); };
  return device;
}
const koone = calls => noIoDevice(descriptor(candidate('koone-wired-config')), calls);
const resolution = (api, device) => { const result = api.resolveMouseDriver(device); return result ? { id: result.driver.id, match: result.match } : null; };
const outcome = action => { try { return { result: action() }; } catch (error) { return { error: { name: error.name, message: error.message } }; } };

test('generated discovery and literal loader artifacts are deterministic and current', async () => {
  const first = discoveryArtifacts(registryText), second = discoveryArtifacts(registryText);
  assert.deepEqual([...first], [...second]);
  assert.deepEqual([...first.keys()], ['lib/protocols/driver-discovery.ts', 'lib/protocols/driver-loaders.ts']);
  for (const [file, expected] of first) assert.equal(await readFile(path.join(root, file), 'utf8'), expected, `${file} generated from current registry`);
  assert.deepEqual(await generateDiscovery({ root, check: true }), { check: true, outputs: [...first.keys()] });
});

test('all 58 frozen discovery definitions retain eager order, adapter IDs and exact matcher function identities', () => {
  const definitions = actual.discovery.MOUSE_DRIVER_DEFINITIONS, drivers = actual.eager.MOUSE_DRIVERS;
  assert.equal(drivers.length, 58); assert.equal(definitions.length, 58); assert.ok(Object.isFrozen(definitions));
  assert.deepEqual(definitions.map(item => item.id), drivers.map(item => item.id));
  for (let i = 0; i < drivers.length; i++) {
    assert.deepEqual(definitions[i].adapterIds, drivers[i].adapterIds, drivers[i].id);
    assert.equal(definitions[i].match, drivers[i].match, `${drivers[i].id} shares the actual matcher`);
    assert.ok(Object.isFrozen(definitions[i])); assert.ok(Object.isFrozen(definitions[i].adapterIds));
    assert.equal(definitions[i].groupSelection, drivers[i].groupSelection);
    assert.equal('create' in definitions[i], false, 'discovery carries no constructor');
  }
});

test('positive, narrowed and invalid descriptor discovery stays identical to the eager registry without I/O', () => {
  const covered = new Set(), calls = [];
  for (const adapter of actual.ADAPTER_CANDIDATES) {
    const device = noIoDevice(descriptor(adapter), calls);
    const expected = resolution(actual.eager, device), result = resolution(actual.discovery, device);
    assert.ok(expected, `${adapter.adapterId} has a positive fixture`); assert.deepEqual(result, expected);
    assert.equal(result.match.adapterId, adapter.adapterId); covered.add(result.id);
    assert.deepEqual(actual.discovery.matchRuntimeAdapter(device), actual.eager.matchRuntimeAdapter(device));
    for (const mutation of [
      { collections: [] }, { vendorId: String(device.vendorId) }, { productId: String(device.productId) },
      { vendorId: -1 }, { productId: 65536 }, { vendorId: NaN }, { productId: 1.5 },
      { vendorId: 0xabcd, productId: 0xffff, productName: 'Logitech G203' },
    ]) {
      const rejected = { ...device, ...mutation };
      assert.equal(actual.eager.resolveMouseDriver(rejected), null, `${adapter.adapterId} rejects ${JSON.stringify(mutation)}`);
      assert.equal(actual.discovery.resolveMouseDriver(rejected), null);
    }
    // Descriptor-specific matchers intentionally differ in how malformed trees
    // are rejected. Preserve that outcome exactly instead of widening admission.
    for (const collections of [null, [{}], [{ ...device.collections[0], children: null }]]) {
      const malformed = { ...device, collections };
      assert.deepEqual(outcome(() => resolution(actual.discovery, malformed)), outcome(() => resolution(actual.eager, malformed)));
    }
  }
  assert.deepEqual([...covered].sort(), inventory.map(item => item.id).sort(), 'every registered driver has positive admission coverage');
  for (const device of [null, undefined, {}, { vendorId: 0, productId: 0, collections: [] }]) assert.equal(actual.discovery.resolveMouseDriver(device), null);
  const narrow = koone(calls);
  assert.equal(resolution(actual.discovery, narrow).id, 'koone', 'KO-ONE keeps precedence over broader CompX');
  for (const mutation of [{ usage: 1 }, { usage: 2 }, { usagePage: 0xff00 }]) {
    const device = { ...narrow, collections: [{ ...narrow.collections[0], ...mutation }] };
    assert.equal(actual.discovery.resolveMouseDriver(device), null, 'narrow firmware-specific descriptor is mandatory');
  }
  assert.deepEqual(calls, []);
});

test('Glorious and HTM chooser grouping preserve wrapper identity, original interfaces and rejection boundaries', () => {
  const calls = [];
  for (const adapterId of ['glorious-eternal-config', 'gwolves-htm-readback']) {
    const shape = descriptor(candidate(adapterId));
    const selected = shape.collections.map(collection => noIoDevice({ ...shape, collections: [collection] }, calls));
    for (const device of selected) assert.equal(actual.discovery.resolveMouseDriver(device), null, 'one raw interface cannot impersonate the combined endpoint');
    const eager = actual.eager.prepareMouseChooserSelection(selected), generated = actual.discovery.prepareMouseChooserSelection(selected);
    assert.equal(generated.length, selected.length + 1); assert.equal(generated[0], eager[0], 'shared grouping cache keeps exactly the same wrapper');
    assert.deepEqual(generated.slice(1), selected); assert.deepEqual(actual.hidDeviceMembers(generated[0]), selected);
    assert.deepEqual(resolution(actual.discovery, generated[0]), resolution(actual.eager, eager[0]));
    assert.equal(actual.discovery.prepareMouseChooserSelection([...selected].reverse())[0], generated[0]);
    for (const invalid of [[selected[0]], [...selected, noIoDevice({ ...shape, collections: [shape.collections[0]] }, calls)], [selected[0], { ...selected[1], productId: shape.productId + 1 }]]) {
      assert.deepEqual(actual.discovery.prepareMouseChooserSelection(invalid), actual.eager.prepareMouseChooserSelection(invalid));
      assert.equal(actual.discovery.prepareMouseChooserSelection(invalid).length, invalid.length);
    }
  }
  assert.deepEqual(actual.discovery.prepareMouseChooserSelection([]), []); assert.deepEqual(calls, []);
});

test('literal dynamic loader table covers every driver and resolves the exact eager factory without constructing it', async () => {
  assert.ok(Object.isFrozen(actual.MOUSE_DRIVER_LOADERS));
  assert.deepEqual(Object.keys(actual.MOUSE_DRIVER_LOADERS), inventory.map(item => item.id));
  for (const driver of actual.eager.MOUSE_DRIVERS) assert.equal(await actual.MOUSE_DRIVER_LOADERS[driver.id](), driver.create, driver.id);
  const text = await readFile(path.join(root, 'lib/protocols/driver-loaders.ts'), 'utf8');
  const source = ts.createSourceFile('driver-loaders.ts', text, ts.ScriptTarget.Latest, true), paths = [];
  const walk = node => { if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) { assert.equal(node.arguments.length, 1); assert.ok(ts.isStringLiteral(node.arguments[0]), 'imports must have literal paths for chunking'); paths.push(`lib/protocols/${node.arguments[0].text.slice(2)}.ts`); } ts.forEachChild(node, walk); };
  walk(source); assert.deepEqual(paths, inventory.map(driver => driver.factory.path));
});

test('pending and successful implementation loads are cached by driver while selected objects/options stay per caller', async () => {
  const gate = deferred(), constructed = [], loads = [], optionsA = { confirmRead: true, timeoutMs: 50 }, optionsB = { confirmRead: false };
  const factory = (device, options) => { constructed.push({ device, options }); return new EventTarget(); };
  const load = isolated({ koone: () => { loads.push('koone'); return gate.promise; }, compx: () => { loads.push('compx'); throw Error('Unselected family loaded'); } });
  const a = koone(), b = koone();
  const first = load(a, optionsA), second = load(b, optionsB); await Promise.resolve();
  assert.deepEqual(loads, ['koone']); assert.equal(constructed.length, 0);
  gate.resolve(factory); const [createA, createB] = await Promise.all([first, second]);
  assert.equal(constructed.length, 0, 'resolving a loader never constructs a session');
  createA(a); createB(b); assert.equal(constructed.length, 2);
  assert.equal(constructed[0].device, a); assert.equal(constructed[0].options, optionsA); assert.equal(constructed[1].device, b); assert.equal(constructed[1].options, optionsB);
  const createAgain = await load(a, {}); assert.deepEqual(loads, ['koone']); assert.equal(constructed.length, 2); createAgain(a);
  assert.equal(constructed.length, 3, 'each explicit constructor invocation creates its own session');
  // Evaluating the actual module again owns a new cache, without product-only test exports.
  let independent = 0; const otherLoad = isolated({ koone: async () => { independent++; return factory; } });
  await otherLoad(koone()); assert.equal(independent, 1);
});

test('a shared rejected implementation load is evicted so an explicit retry can succeed once', async () => {
  const gate = deferred(), failure = new Error('Fixture chunk failed'), device = koone(); let attempts = 0, constructions = 0;
  const factory = () => { constructions++; return new EventTarget(); };
  const load = isolated({ koone: () => { attempts++; return attempts === 1 ? gate.promise : Promise.resolve(factory); } });
  const first = load(device), second = load(device); await Promise.resolve(); assert.equal(attempts, 1);
  gate.reject(failure); const results = await Promise.allSettled([first, second]);
  assert.deepEqual(results.map(result => result.status), ['rejected', 'rejected']); assert.equal(results[0].reason.code, 'MOUSE_DRIVER_LOAD_FAILED'); assert.equal(results[0].reason.cause, failure); assert.equal(results[1].reason, results[0].reason);
  assert.equal(attempts, 1); assert.equal(constructions, 0, 'rejection does not silently retry or construct');
  const create = await load(device, { confirmRead: true }); assert.equal(attempts, 2); assert.equal(constructions, 0); create(device); assert.equal(constructions, 1);
  await load(device); assert.equal(attempts, 2, 'successful retry stays cached');
});

test('loading defers the real factory constructor and forwards read consent without any HID I/O', async () => {
  const calls = [], device = koone(calls), realFactory = actual.eager.MOUSE_DRIVERS.find(driver => driver.id === 'koone').create;
  let constructions = 0; const forwarded = [];
  const load = isolated({ koone: async () => (selected, options) => { constructions++; forwarded.push(options); return realFactory(selected, options); } });
  const create = await load(device, { confirmRead: true, timeoutMs: 50 }); assert.equal(constructions, 0); assert.deepEqual(calls, []);
  const session = create(device); assert.equal(constructions, 1);
  for (const method of ['connect', 'read', 'setDpi', 'setPollingRate', 'cancel', 'disconnect']) assert.equal(typeof session[method], 'function');
  assert.deepEqual(calls, [], 'actual construction defers opening, reads and writes');
  const noConsent = await load(device); noConsent(device);
  assert.deepEqual(forwarded[1], {}, 'loader never infers confirmRead from a matched descriptor'); assert.deepEqual(calls, []);
});

test('changed selected objects, invalidated descriptors or a different family cannot reach the loaded constructor', async () => {
  const gate = deferred(), device = koone(); let constructions = 0, loads = 0;
  const load = isolated({ koone: () => { loads++; return gate.promise; } });
  const pending = load(device); await Promise.resolve();
  gate.resolve(() => { constructions++; return new EventTarget(); }); const create = await pending;
  assert.throws(() => create(koone()), /selected mouse changed/, 'even an identical VID/PID and descriptor object is another selection');
  const original = { vendorId: device.vendorId, productId: device.productId, collections: device.collections };
  device.collections = []; assert.throws(() => create(device), /selected mouse changed/);
  const other = descriptor(candidate('razer-mouse-config')); Object.assign(device, other);
  assert.equal(actual.discovery.resolveMouseDriver(device).driver.id, 'razer'); assert.throws(() => create(device), /selected mouse changed/);
  Object.assign(device, original); create(device); assert.equal(constructions, 1); assert.equal(loads, 1);
  const unavailable = isolated({}); await assert.rejects(unavailable(koone()), /No implementation is registered/);
  await assert.rejects(unavailable(noIoDevice({ vendorId: 0xabcd, productId: 0xffff, collections: [] })), /未匹配/);
});

async function staticValueGraph(entry) {
  const visited = new Set(), parents = new Map(), queue = [entry];
  while (queue.length) {
    const file = queue.shift(); if (visited.has(file)) continue; visited.add(file);
    const text = await readFile(path.join(root, file), 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      let specifier;
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause, bindings = clause?.namedBindings;
        if (clause?.isTypeOnly || clause && !clause.name && bindings && ts.isNamedImports(bindings) && bindings.elements.every(binding => binding.isTypeOnly)) continue;
        specifier = statement.moduleSpecifier;
      } else if (ts.isExportDeclaration(statement)) {
        if (statement.isTypeOnly || statement.exportClause && ts.isNamedExports(statement.exportClause) && statement.exportClause.elements.every(binding => binding.isTypeOnly)) continue;
        specifier = statement.moduleSpecifier;
      }
      if (!specifier || !ts.isStringLiteralLike(specifier)) continue;
      const name = specifier.text;
      if (!name.startsWith('.') && !name.startsWith('@/')) continue;
      if (/\.(css|svg|png|jpg|json)$/.test(name)) continue;
      const base = name.startsWith('@/') ? name.slice(2) : path.posix.normalize(path.posix.join(path.posix.dirname(file), name));
      let resolved;
      for (const candidate of [base, ...['.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'].map(extension => base + extension)]) {
        try { await access(path.join(root, candidate)); const stats = await import('node:fs/promises').then(module => module.stat(path.join(root, candidate))); if (stats.isFile()) { resolved = candidate; break; } } catch { /* Try the next source extension. */ }
      }
      assert.ok(resolved, `${file} resolves ${name}`);
      if (!parents.has(resolved)) parents.set(resolved, file); queue.push(resolved);
    }
  }
  return { visited, parents };
}

test('browser mouse entry static value graphs exclude the eager registry, runtime session and all registered constructors', async () => {
  const forbidden = new Set(['lib/hid.ts', 'lib/protocols/registry.ts', ...inventory.map(driver => driver.factory.path), 'scripts/runtime-surface.mjs']);
  for (const entry of ['lib/hid-client.ts', 'components/workbench.tsx', 'app/app/page.tsx', 'vps/entry.tsx']) {
    const { visited, parents } = await staticValueGraph(entry);
    for (const file of visited) {
      const trace = [file]; let previous = parents.get(file); while (previous && !trace.includes(previous)) { trace.unshift(previous); previous = parents.get(previous); }
      assert.equal(forbidden.has(file), false, `implementation reached by static value imports: ${trace.join(' -> ')}`);
    }
    if (entry === 'app/app/page.tsx') {
      assert.ok(visited.has('components/mouse-home.tsx'));
      assert.equal(visited.has('lib/protocols/driver-discovery.ts'), false);
      assert.equal(visited.has('lib/protocols/driver-loaders.ts'), false);
    } else if (entry !== 'vps/entry.tsx') {
      assert.ok(visited.has('lib/protocols/driver-discovery.ts')); assert.ok(visited.has('lib/protocols/driver-loaders.ts'));
    }
    if (entry !== 'vps/entry.tsx') {
      assert.equal([...visited].some(file => file.startsWith('scripts/')), false, 'AST generation is tooling-only');
    }
  }
});

test('browser discovery resolves devices without importing catalog metadata', async () => {
  const source = await buildModule(`export {resolveMouseDriver} from './lib/protocols/driver-discovery';`, [{
    name: 'forbid-catalog-metadata',
    setup(builder) {
      builder.onLoad({ filter: /\/adapter-metadata\.ts$/ }, ({ path }) => {
        throw new Error(`Browser discovery imports catalog metadata: ${path}`);
      });
    },
  }]);
  const { resolveMouseDriver } = evaluate(source);
  const calls = [];
  for (const adapterId of ['logitech-hidpp20-wired', 'compx-page-config', 'finalmouse-xpanel-config', 'pulsar-vmouse-config']) {
    const device = noIoDevice(descriptor(candidate(adapterId)), calls);
    assert.equal(resolveMouseDriver(device)?.match.adapterId, adapterId);
  }
  assert.deepEqual(calls, []);
});
