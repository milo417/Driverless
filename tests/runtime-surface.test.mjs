import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildRuntimeSurface, inspectFactorySource, parseDriverRegistry, parseMouseSessionContract, runRuntimeSurface, runtimeSurfaceCli, runtimeSurfaceMarkdown, SURFACE_JSON, SURFACE_MARKDOWN } from '../scripts/runtime-surface.mjs';

const contract = `export interface MouseSession extends EventTarget {
  connect(): Promise<State>;
  read(): Promise<State>;
  setDpi(value: number): Promise<State>;
  setPollingRate(value: number): Promise<State>;
  deleteMacro?(slot: number): Promise<State>;
  cancel(): void;
  disconnect(): Promise<void>;
}`;
const registry = `import { make as createAlpha, match as matchAlpha } from './alpha-session';
// driver('ghost', ['ghost'], matchAlpha, createAlpha) is commentary only.
const unrelated = "driver('also-ghost', ['ghost'], matchAlpha, createAlpha)";
export const MOUSE_DRIVERS = Object.freeze([
  driver('alpha', ['alpha-wired', 'alpha-receiver'], matchAlpha, createAlpha),
]);`;
const alpha = `class Base extends EventTarget {
  setDpi(value: number) { if (value < 0) return Promise.reject(new Error('bad')); return this.write(value); }
}
class Actual extends Base {
  setPollingRate() { return Promise.reject(new Error('Rate write intentionally unavailable')); }
  private deleteMacro() { return this.write(); }
}
class NotReturned extends EventTarget { deleteMacro() { return this.write(); } }
export function match() { return null; }
export function make() { return new Actual(); }`;
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'driverless-runtime-surface-'));
  await mkdir(path.join(root, 'lib/protocols'), { recursive: true });
  await mkdir(path.join(root, 'tests/helpers'), { recursive: true });
  await writeFile(path.join(root, 'lib/protocols/runtime.ts'), contract);
  await writeFile(path.join(root, 'lib/protocols/registry.ts'), registry);
  await writeFile(path.join(root, 'lib/protocols/alpha-session.ts'), alpha);
  await writeFile(path.join(root, 'lib/protocols/research-session.ts'), `export class Experiment { setDpi() { throw new Error('Offline only'); } }`);
  await writeFile(path.join(root, 'tests/alpha.test.mjs'), `const module = await vite.ssrLoadModule('/lib/protocols/alpha-session.ts');\nmodule.make();`);
  await writeFile(path.join(root, 'tests/research.test.mjs'), `import { Experiment } from '../lib/protocols/research-session.ts';`);
  return root;
}

test('contract methods come from MouseSession AST, including writes without a set prefix', () => {
  const result = parseMouseSessionContract(contract);
  assert.deepEqual(result.methods.map(row => [row.name, row.optional]), [['setDpi', false], ['setPollingRate', false], ['deleteMacro', true]]);
  assert.equal(result.methods[0].line, 4);
  assert.equal(result.sha256.length, 64);
  assert.throws(() => parseMouseSessionContract('interface Other {}'), /MouseSession/);
});

test('registry AST resolves import aliases and ignores comments, strings and unrelated calls', () => {
  const parsed = parseDriverRegistry(registry);
  assert.equal(parsed.drivers.length, 1);
  assert.deepEqual(parsed.drivers[0].adapterIds, ['alpha-wired', 'alpha-receiver']);
  assert.deepEqual(parsed.drivers[0].factory, { localName: 'createAlpha', exportName: 'make', path: 'lib/protocols/alpha-session.ts' });
  assert.equal(parsed.drivers[0].line, 5);
});

test('duplicate IDs, adapter collisions, unknown imports and indirect entries fail loudly', () => {
  assert.throws(() => parseDriverRegistry(registry.replace("driver('alpha'", "driver('',")), /parse|Nonliteral|Duplicate|empty/);
  const call = "driver('alpha', ['alpha-wired', 'alpha-receiver'], matchAlpha, createAlpha),";
  assert.throws(() => parseDriverRegistry(registry.replace(call, `${call}\n${call}`)), /Duplicate.*driver ID/);
  assert.throws(() => parseDriverRegistry(registry.replace(call, `${call}\ndriver('beta', ['alpha-wired'], matchAlpha, createAlpha),`)), /Duplicate.*adapter ID/);
  assert.throws(() => parseDriverRegistry(registry.replace('matchAlpha, createAlpha),', 'matchAlpha, missingFactory),')), /Missing local registry import/);
  assert.throws(() => parseDriverRegistry(registry.replace(call, '...externalDrivers,')), /explicit driver/);
});

test('only the returned session class and local bases contribute public methods', () => {
  const inspected = inspectFactorySource(alpha, 'make', ['setDpi', 'setPollingRate', 'deleteMacro'], 'lib/protocols/alpha-session.ts');
  assert.deepEqual(inspected.classes.map(row => row.name), ['Actual']);
  const methods = inspected.classes[0].methods;
  assert.equal(methods[0].status, 'conditional-implementation');
  assert.equal(methods[0].declaredIn, 'Base');
  assert.equal(methods[0].hasLocalBranch, true);
  assert.equal(methods[1].status, 'unconditional-rejection');
  assert.equal(methods[1].reason, 'Rate write intentionally unavailable');
  assert.deepEqual(methods[2], { name: 'deleteMacro', status: 'absent' });
  assert.equal(inspected.factory.line, 10);
});

test('direct throw/reject stubs differ from conditional rejection and delegating wrappers', () => {
  const text = `class Session extends EventTarget {
    setDpi() { throw new Error('read-only'); }
    setPollingRate = () => Promise.reject(new Error('no rate'));
    deleteMacro(slot) { return slot ? Promise.reject(new Error('blocked')) : this.remove(slot); }
    setDpiStage(stage, value) { return this.edit(stage, value); }
    static setMotionSync() { throw new Error('not an instance method'); }
  }
  export const create = () => new Session();`;
  const result = inspectFactorySource(text, 'create', ['setDpi', 'setPollingRate', 'deleteMacro', 'setDpiStage', 'setMotionSync'], 'fixture.ts').classes[0].methods;
  assert.deepEqual(result.map(row => row.status), ['unconditional-rejection', 'unconditional-rejection', 'conditional-implementation', 'conditional-implementation', 'absent']);
  assert.equal(result[2].hasLocalBranch, true);
  assert.equal(result[3].hasLocalBranch, false);
});

test('unresolved factories, inherited classes and parse errors cannot silently omit methods', () => {
  assert.throws(() => inspectFactorySource(alpha, 'missing', ['setDpi'], 'fixture.ts'), /Missing concrete factory/);
  assert.throws(() => inspectFactorySource(alpha.replace('return new Actual()', 'return existing'), 'make', ['setDpi'], 'fixture.ts'), /Unresolved factory return/);
  assert.throws(() => inspectFactorySource(alpha.replace('extends Base', 'extends ImportedBase'), 'make', ['setDpi'], 'fixture.ts'), /Unresolved inherited/);
  assert.throws(() => parseDriverRegistry('const MOUSE_DRIVERS = ['), /Cannot parse/);
  assert.throws(() => inspectFactorySource('class S { setDpi = external; } export const create = () => new S();', 'create', ['setDpi'], 'fixture.ts'), /Unresolved public session method binding/);
});

test('conditional factory returns retain both classes and declaration-only methods', () => {
  const source = `class Writable { setDpi(value) { return this.write(value); } }
  class ReadOnly { setDpi() { return Promise.reject(new Error('read only')); } declare setPollingRate: () => Promise<State>; }
  export function create(readonly) { return readonly ? new ReadOnly() : new Writable(); }`;
  const result = inspectFactorySource(source, 'create', ['setDpi', 'setPollingRate'], 'fixture.ts');
  assert.deepEqual(result.classes.map(row => row.name), ['ReadOnly', 'Writable']);
  assert.deepEqual(result.classes.map(row => row.methods.map(method => method.status)), [['unconditional-rejection', 'declaration-only'], ['conditional-implementation', 'absent']]);
});

test('complete inventory keeps registration, source-only research and test mentions separate', async () => {
  const root = await fixture();
  try {
    const report = await buildRuntimeSurface({ root });
    assert.deepEqual(report.counts, { registeredDrivers: 1, adapterIds: 2, contractWriteMethods: 3, unregisteredSessionSources: 1, scannedTestFiles: 2 });
    assert.equal(report.drivers[0].source.sha256.length, 64);
    assert.equal(report.drivers[0].tests[0].path, 'tests/alpha.test.mjs');
    assert.equal(report.drivers[0].tests[0].references[0].kind, 'source-literal');
    assert.equal(report.unregisteredSessions[0].status, 'unregistered-source-only');
    assert.equal(report.unregisteredSessions[0].declaredClasses[0].declaredContractMethods[0].status, 'unconditional-rejection');
    assert.equal(report.unregisteredSessions[0].tests[0].path, 'tests/research.test.mjs');
    assert.match(report.interpretation, /not per-model coverage/);
    assert.match(report.interpretation, /do not establish that behavior is tested/);
    assert.equal(report.methodCounts[1].drivers['unconditional-rejection'], 1);
    const markdown = runtimeSurfaceMarkdown(report);
    assert.match(markdown, /Rate write intentionally unavailable/);
    assert.match(markdown, /alpha-session.ts#L10/);
    assert.doesNotMatch(markdown, /hardware supported/i);
    assert.deepEqual(await buildRuntimeSurface({ root }), report);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('missing registered implementation and matcher exports are hard failures', async () => {
  const root = await fixture();
  try {
    await writeFile(path.join(root, 'lib/protocols/alpha-session.ts'), alpha.replace('export function match()', 'export function other()'));
    await assert.rejects(buildRuntimeSurface({ root }), /Missing concrete factory match/);
    await rm(path.join(root, 'lib/protocols/alpha-session.ts'));
    await assert.rejects(buildRuntimeSurface({ root }), /Missing inventory source.*alpha-session/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('generation and --check logic reject missing, changed and stale outputs deterministically', async () => {
  const root = await fixture();
  try {
    await assert.rejects(runRuntimeSurface({ root, check: true }), /inventory is stale/);
    await runRuntimeSurface({ root });
    const first = await readFile(path.join(root, SURFACE_JSON), 'utf8');
    await runRuntimeSurface({ root, check: true });
    await runRuntimeSurface({ root });
    assert.equal(await readFile(path.join(root, SURFACE_JSON), 'utf8'), first);
    await writeFile(path.join(root, SURFACE_MARKDOWN), 'stale');
    await assert.rejects(runRuntimeSurface({ root, check: true }), /RUNTIME-SURFACE.md/);
    await runRuntimeSurface({ root });
    await writeFile(path.join(root, 'lib/protocols/alpha-session.ts'), `${alpha}\n// source changed\n`);
    await assert.rejects(runRuntimeSurface({ root, check: true }), /runtime-surface.json/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('CLI returns nonzero for stale reports and errors, and zero only after successful checks', async () => {
  const root = await fixture(), output = [], errors = [];
  const stdout = { write: value => output.push(value) }, stderr = { write: value => errors.push(value) };
  try {
    assert.equal(await runtimeSurfaceCli({ root, args: ['--check'], stdout, stderr }), 1);
    assert.match(errors.pop(), /inventory is stale/);
    assert.equal(await runtimeSurfaceCli({ root, args: [], stdout, stderr }), 0);
    assert.equal(await runtimeSurfaceCli({ root, args: ['--check'], stdout, stderr }), 0);
    assert.match(output.pop(), /current: 1 drivers/);
    assert.equal(await runtimeSurfaceCli({ root, args: ['--unknown'], stdout, stderr }), 1);
    await writeFile(path.join(root, SURFACE_JSON), '{}');
    assert.equal(await runtimeSurfaceCli({ root, args: ['--check'], stdout, stderr }), 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a named imported constructor contributes its actual methods, source hash and line links', async () => {
  const root = await fixture();
  const sharedPath = 'lib/protocols/shared-session.ts';
  const shared = `class LocalBase { setDpi(value) { return this.write(value); } }
export class Reader extends LocalBase {
  setPollingRate() { throw new Error('read-only'); }
}`;
  const factory = `import { Reader as Shared } from './shared-session';
export function match() { return null; }
export function make() { return new Shared(); }`;
  try {
    await writeFile(path.join(root, sharedPath), shared);
    await writeFile(path.join(root, 'lib/protocols/alpha-session.ts'), factory);
    const report = await buildRuntimeSurface({ root });
    const [cls] = report.drivers[0].source.classes;
    assert.equal(cls.name, 'Reader');
    assert.equal(cls.path, sharedPath);
    assert.equal(cls.sha256, report.inputs.find(input => input.path === sharedPath).sha256);
    assert.equal(cls.methods[0].declaredIn, 'LocalBase');
    assert.equal(cls.methods[1].status, 'unconditional-rejection');
    assert.match(runtimeSurfaceMarkdown(report), /shared-session\.ts#L3/);
    assert.ok(!report.unregisteredSessions.some(row => row.path === sharedPath));
    for (const replacement of ['class Reader', 'export default class Reader']) {
      await writeFile(path.join(root, sharedPath), shared.replace('export class Reader', replacement));
      await assert.rejects(buildRuntimeSurface({ root }), /Unresolved exported session class Reader/);
    }
    await rm(path.join(root, sharedPath));
    await assert.rejects(buildRuntimeSurface({ root }), /Missing inventory source/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
