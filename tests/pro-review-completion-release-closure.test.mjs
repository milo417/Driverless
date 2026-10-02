import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyDependencyClosure } from '../scripts/lib/runtime-dependency-closure.mjs';

const node = process.execPath;
const env = { PATH: '/usr/local/bin:/usr/bin:/bin', NODE_ENV: 'production' };
const probe = `
  const {createRequire}=require('node:module');
  const {realpathSync}=require('node:fs');
  const {join,relative,isAbsolute,sep}=require('node:path');
  const root=process.argv[1], modules=realpathSync(join(root,'node_modules'));
  const rows=JSON.parse(process.argv[2]).map(([caller,name])=>{
    const request=createRequire(join(root,caller,'package.json'));
    const path=relative(modules,realpathSync(request.resolve(name)));
    if(isAbsolute(path)||path==='..'||path.startsWith('..'+sep))throw Error('Resolution escaped fixture');
    const value=request(name);
    return {caller,name,path,value};
  });
  process.stdout.write(JSON.stringify(rows));
`;
function execute(args, cwd) {
  const result = spawnSync(node, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 20000,
    killSignal: 'SIGKILL',
    maxBuffer: 1024 * 1024
  });
  console.log(
    JSON.stringify({
      argv: [node, ...args],
      cwd,
      timeoutSeconds: 20,
      exitCode: result.status,
      signal: result.signal
    })
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}
function inspect(root, callers) {
  const result = execute(['-e', probe, root, JSON.stringify(callers)], root);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'driverless-release-closure-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'),
    release = join(root, 'release');
  await mkdir(join(source, 'node_modules'), { recursive: true });
  await mkdir(release);
  await writeFile(join(source, 'package.json'), '{}\n');
  return { root, source, release };
}
async function pkg(source, slot, name, version, dependencies = {}, body) {
  const directory = join(source, 'node_modules', slot);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({ name, version, main: 'index.cjs', dependencies })
  );
  await writeFile(join(directory, 'index.cjs'), body ?? `module.exports=${JSON.stringify(version)};\n`);
  return directory;
}

test(
  'closure: nested-only dependencies retain their slot, run independently and keep runtime filters',
  { timeout: 60000 },
  async t => {
    const { root, source, release } = await fixture(t);
    await pkg(source, 'bar', 'bar', '1.0.0', { foo: '2.0.0' }, "module.exports=require('foo');");
    const nested = await pkg(
      source,
      'bar/node_modules/foo',
      'foo',
      '2.0.0',
      { leaf: '1.0.0' },
      "module.exports={version:'2.0.0',leaf:require('leaf')};"
    );
    await pkg(source, 'bar/node_modules/leaf', 'leaf', '1.0.0');
    for (const name of ['README.md', 'index.cjs.map', 'NOTICE', 'runtime.json'])
      await writeFile(join(nested, name), '{}');
    const callers = [
      ['', 'bar'],
      ['node_modules/bar', 'foo'],
      ['node_modules/bar/node_modules/foo', 'leaf']
    ];
    const expected = inspect(source, callers);
    assert.deepEqual(
      expected.map(row => row.value),
      [{ version: '2.0.0', leaf: '1.0.0' }, { version: '2.0.0', leaf: '1.0.0' }, '1.0.0']
    );
    await copyDependencyClosure(['bar'], release, source);
    await rename(source, join(root, 'unavailable-source'));
    assert.deepEqual(inspect(release, callers), expected);
    await assert.rejects(access(join(release, 'node_modules/foo')), { code: 'ENOENT' });
    const files = await readdir(release, { recursive: true });
    assert.ok(!files.some(file => /\.(map|md)$/.test(file)));
    for (const name of ['NOTICE', 'runtime.json'])
      assert.equal(await readFile(join(release, 'node_modules/bar/node_modules/foo', name), 'utf8'), '{}');
  }
);

test(
  'closure: root v1 and nested v2 keep distinct transitive dependencies in either queue order',
  { timeout: 60000 },
  async t => {
    const { root, source } = await fixture(t);
    await pkg(
      source,
      'foo',
      'foo',
      '1.0.0',
      { 'leaf-one': '1.0.0' },
      "module.exports={version:'1.0.0',leaf:require('leaf-one')};"
    );
    await pkg(source, 'bar', 'bar', '1.0.0', { foo: '2.0.0' }, "module.exports=require('foo');");
    await pkg(
      source,
      'bar/node_modules/foo',
      'foo',
      '2.0.0',
      { 'leaf-two': '2.0.0' },
      "module.exports={version:'2.0.0',leaf:require('leaf-two')};"
    );
    await pkg(source, 'leaf-one', 'leaf-one', '1.0.0');
    await pkg(source, 'leaf-two', 'leaf-two', '2.0.0');
    const callers = [
      ['', 'foo'],
      ['', 'bar'],
      ['node_modules/bar', 'foo'],
      ['node_modules/foo', 'leaf-one'],
      ['node_modules/bar/node_modules/foo', 'leaf-two']
    ];
    const expected = inspect(source, callers);
    assert.equal(expected[0].value.version, '1.0.0');
    assert.equal(expected[2].value.version, '2.0.0');
    for (const [index, initial] of [
      ['foo', 'bar', 'foo'],
      ['bar', 'foo']
    ].entries()) {
      const destination = join(root, `release-${index}`);
      await mkdir(destination);
      await copyDependencyClosure(initial, destination, source);
      assert.deepEqual(inspect(destination, callers), expected);
    }
  }
);

test(
  'closure: missing required root or nested dependencies fail with a nonzero process exit',
  { timeout: 60000 },
  async t => {
    const { root, source } = await fixture(t);
    await pkg(source, 'foo', 'foo', '1.0.0');
    await pkg(source, 'bar', 'bar', '1.0.0', { foo: '2.0.0' }, "module.exports=require('foo');");
    await pkg(
      source,
      'bar/node_modules/foo',
      'foo',
      '2.0.0',
      { 'missing-d05-008': '1.0.0' },
      "module.exports=require('missing-d05-008');"
    );
    const helper = new URL('../scripts/lib/runtime-dependency-closure.mjs', import.meta.url).href;
    for (const [index, initial] of [['missing-d05-008'], ['foo', 'bar']].entries()) {
      const destination = join(root, `missing-release-${index}`);
      const script = `import {copyDependencyClosure} from ${JSON.stringify(helper)};await copyDependencyClosure(${JSON.stringify(initial)},${JSON.stringify(destination)},${JSON.stringify(source)});`;
      const result = execute(['--input-type=module', '-e', script], root);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /MODULE_NOT_FOUND/);
      assert.match(result.stderr, /missing-d05-008/);
      await assert.rejects(copyDependencyClosure(initial, destination, source), { code: 'MODULE_NOT_FOUND' });
    }
  }
);

test(
  'closure: a linked node_modules installation keeps native caller resolution',
  { timeout: 60000 },
  async t => {
    const { root, source, release } = await fixture(t);
    await pkg(source, 'bar', 'bar', '1.0.0', { foo: '2.0.0' }, "module.exports=require('foo');");
    await pkg(
      source,
      'bar/node_modules/foo',
      'foo',
      '2.0.0',
      { leaf: '3.0.0' },
      "module.exports={version:'2.0.0',leaf:require('leaf')};"
    );
    await pkg(source, 'leaf', 'leaf', '3.0.0');
    const linked = join(root, 'worktree');
    await mkdir(linked);
    await writeFile(join(linked, 'package.json'), '{}');
    await symlink(
      join(source, 'node_modules'),
      join(linked, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    const callers = [
      ['', 'bar'],
      ['node_modules/bar', 'foo'],
      ['node_modules/bar/node_modules/foo', 'leaf']
    ];
    const expected = inspect(linked, callers);
    await copyDependencyClosure(['bar'], release, linked);
    await rename(source, join(root, 'unavailable-installation'));
    assert.deepEqual(inspect(release, callers), expected);
  }
);
