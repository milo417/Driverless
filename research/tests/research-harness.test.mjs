import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { orderComponents, runComponents, summarizeChecks } from '../../scripts/research/harness-core.mjs';
import { digest, readProjectFile, verifySources, verifySpans, runCodecChecks } from '../../scripts/research/harness-components.mjs';

test('components compose by dependency and record immutable inputs and ordered results', async () => {
  const events = [];
  const results = await runComponents([
    { id: 'decode', requires: ['source'], run: ({ source }) => { source.bytes[0] = 9; return { first: source.bytes[0] }; } },
    { id: 'source', run: () => ({ bytes: [1, 2] }) },
  ], { onEvent: event => events.push(event) });
  assert.deepEqual(results.source.value.bytes, [1, 2]);
  assert.equal(results.decode.value.first, 9);
  assert.deepEqual(events.map(event => `${event.sequence}:${event.component}:${event.type}`), ['1:source:component/start', '2:source:component/result', '3:decode:component/start', '4:decode:component/result']);
});

test('missing and cyclic dependencies reject the recipe before executing a capability', async () => {
  let executed = false;
  const run = () => { executed = true; };
  assert.throws(() => orderComponents([{ id: 'a', requires: ['b'], run }]), /Missing/);
  await assert.rejects(() => runComponents([{ id: 'a', requires: ['b'], run }, { id: 'b', requires: ['a'], run }]), /cycle/);
  assert.throws(() => orderComponents([{ id: 'a', run }, { id: 'a', run }]), /duplicate/);
  assert.equal(executed, false);
});

test('failed evidence blocks dependent checks while independent components still complete', async () => {
  let downstream = false;
  const results = await runComponents([
    { id: 'sources', run: () => { throw new Error('Hash mismatch'); } },
    { id: 'codec', requires: ['sources'], run: () => { downstream = true; } },
    { id: 'inventory', run: () => ['next candidate'] },
  ]);
  assert.equal(results.sources.status, 'failed');
  assert.deepEqual(results.codec, { status: 'blocked', blockedBy: ['sources'] });
  assert.equal(results.inventory.status, 'passed');
  assert.equal(downstream, false);
});

test('source and UTF-8 byte-span verification reject stale data and out-of-file spans', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'driverless-harness-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = Buffer.from('型号\nverified source');
  await writeFile(path.join(root, 'source.js'), data);
  const source = { path: 'source.js', bytes: data.length, sha256: digest(data) };
  const span = { id: 'literal', path: 'source.js', start: 7, end: data.length, sha256: digest(Buffer.from('verified source')) };
  assert.deepEqual(await verifySources(root, [source]), [source]);
  await assert.rejects(() => verifySpans(root, [source], []), /No reviewed evidence spans/);
  assert.equal((await verifySpans(root, [source], [span])).count, 1);
  await assert.rejects(() => verifySpans(root, [source], [{ ...span, start: 3 }]), /span changed/);
  await assert.rejects(() => verifySpans(root, [source], [{ ...span, end: data.length + 1 }]), /Invalid evidence span/);
  await writeFile(path.join(root, 'source.js'), Buffer.alloc(data.length));
  await assert.rejects(() => verifySources(root, [source]), /source changed/);
  await assert.rejects(() => verifySpans(root, [source], [span]), /Source changed during run/);
});

test('case file references cannot escape the project through traversal or symlinks', async t => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'driverless-harness-paths-'));
  const root = await mkdtemp(path.join(base, 'project-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  await writeFile(path.join(base, 'outside.js'), 'outside');
  await symlink(path.join(base, 'outside.js'), path.join(root, 'alias.js'));
  await assert.rejects(() => readProjectFile(root, '../outside.js'), /leaves project/);
  await assert.rejects(() => readProjectFile(root, 'alias.js'), /leaves project/);
});

test('an unimplemented codec stays explicitly unimplemented', async () => {
  const result = await runCodecChecks('.', { files: [], tests: [] });
  assert.equal(result.status, 'not-implemented');
  assert.equal(Object.hasOwn(result, 'counts'), false);
  const events = [];
  const results = await runComponents([{ id: 'codec', unavailable: 'No decoder yet', run: () => { throw new Error('Must not run'); } }], { onEvent: event => events.push(event) });
  assert.equal(results.codec.status, 'not-implemented');
  assert.deepEqual(summarizeChecks(results), { checksPassed: false, hasFailures: false, incomplete: ['codec'] });
  assert.equal(events[0].status, 'not-implemented');
  await assert.rejects(() => runCodecChecks('.', { files: [], tests: ['tests/hid-mchose.test.mjs'] }), /declared implementation files/);
});

test('a codec process deadline reports its configured limit', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'driverless-harness-deadline-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, 'codec.mjs'), 'export const fixture = true;\n');
  await writeFile(path.join(root, 'tests/hid-deadline.test.mjs'), "import test from 'node:test';\ntest('deadline fixture', () => {});\n");
  const stalledNode = path.join(root, 'stalled-node');
  await writeFile(stalledNode, '#!/bin/sh\nexec /bin/sleep 60\n', {mode:0o755});
  const actualNode = process.execPath;
  process.execPath = stalledNode;
  try {
    await assert.rejects(() => runCodecChecks(root, { files: ['codec.mjs'], tests: ['tests/hid-deadline.test.mjs'], timeoutMs: 50 }), /50 ms limit/);
  } finally { process.execPath = actualNode; }
});

test('a failed codec suite keeps its assertion diagnostic in the component error', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'driverless-harness-failure-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const context = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (context === undefined) delete process.env.NODE_TEST_CONTEXT; else process.env.NODE_TEST_CONTEXT = context; });
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, 'codec.mjs'), 'export const fixture = true;\n');
  await writeFile(path.join(root, 'tests/hid-failure.test.mjs'), "import test from 'node:test';\ntest('broken fixture', () => { throw new Error('intentional virtual fixture failure'); });\n");
  await assert.rejects(() => runCodecChecks(root, {files:['codec.mjs'], tests:['tests/hid-failure.test.mjs']}), error => {
    assert.match(error.message, /exit 1/);
    assert.match(error.message, /intentional virtual fixture failure/);
    assert.match(error.message, /not ok/);
    return true;
  });
});
