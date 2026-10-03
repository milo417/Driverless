import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { buildBridgePackage, inspectMachO } from '../native/package.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inputs = process.env.DRIVERLESS_PACKAGE_INPUTS_DIR;
const available =
  process.platform === 'darwin' &&
  process.arch === 'arm64' &&
  Boolean(inputs) &&
  existsSync(join(inputs, 'NODE-PROVENANCE.json'));
const skip = available ? false : 'Requires arm64 macOS and explicit verified local Node package inputs';
const origin = 'http://localhost:3000';
const temporary = await mkdtemp(join(tmpdir(), 'driverless-package-'));
const options = {
  nodeBinary: join(inputs ?? '', 'node-extracted/bin/node'),
  nodeLicense: join(inputs ?? '', 'node-extracted/LICENSE'),
  nodeProvenance: join(inputs ?? '', 'NODE-PROVENANCE.json'),
  hidapiLicense: join(root, 'vendor/hidapi/LICENSE.txt'),
  hidapiBsdLicense: join(root, 'vendor/hidapi/LICENSE-bsd.txt'),
  mock: true
};
let packaged;
let sequence = 0;
after(() => rm(temporary, { recursive: true, force: true }));

async function packageOnce() {
  if (packaged) return packaged;
  const built = buildBridgePackage({ ...options, outputDir: join(temporary, 'build') });
  const moved = join(temporary, 'relocated with spaces');
  await rename(dirname(built.directory), moved);
  packaged = { ...built, directory: join(moved, 'Driverless Bridge') };
  return packaged;
}
async function eventually(predicate, message, milliseconds = 5000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(15);
  }
  assert.fail(message);
}
async function calls(path) {
  try {
    return (await readFile(path, 'utf8')).trim().split('\n');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}
function workerPid(parent) {
  const result = spawnSync('/bin/ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  const row = result.stdout
    .split('\n')
    .map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
    .find(match => match && Number(match[2]) === parent && match[3].endsWith('/inspector-mock'));
  return row ? Number(row[1]) : null;
}
async function launch(t, { scenario, transcript, args = [] } = {}) {
  const built = await packageOnce();
  const cwd = join(temporary, `unrelated cwd ${++sequence}`);
  await mkdir(cwd);
  const log = join(cwd, 'fake.log');
  const env = {
    ...process.env,
    PATH: '/nonexistent-node-path',
    NODE_OPTIONS: '--invalid-poison-option',
    NODE_PATH: '/nonexistent-poison-module-path',
    INSPECTOR_FAKE_LOG: log
  };
  delete env.INSPECTOR_FAKE_TRANSCRIPT;
  delete env.INSPECTOR_FAKE_SCENARIO;
  if (scenario) env.INSPECTOR_FAKE_SCENARIO = scenario;
  if (transcript) {
    env.INSPECTOR_FAKE_TRANSCRIPT = join(cwd, 'strict transcript.txt');
    await writeFile(env.INSPECTOR_FAKE_TRANSCRIPT, transcript);
  }
  const child = spawn(join(built.directory, 'Start Driverless Bridge.command'), ['--port', '0', ...args], {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let output = '',
    stderr = '';
  child.stdout.on('data', data => {
    output += data;
  });
  child.stderr.on('data', data => {
    stderr += data;
  });
  const exited = new Promise((resolveExit, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolveExit({ code, signal }));
  });
  const server = { child, exited, log, worker: null };
  t.after(async () => {
    const pid = server.worker ?? workerPid(child.pid);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGINT');
    let failure;
    try {
      await exitedWithin(server);
    } catch (error) {
      failure = error;
    }
    if (pid && alive(pid)) {
      failure ??= new Error('Controller did not reap its strict fake worker');
      try {
        process.kill(pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') failure ??= error;
      }
    }
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exitedWithin(server);
    if (pid) await eventually(() => !alive(pid), 'Fallback cleanup left a strict fake worker alive');
    if (failure) throw failure;
  });
  child.stdin.end(origin + '\n');
  await eventually(
    () => output.includes('Pairing code:') || child.exitCode !== null,
    'Relocated launcher did not start'
  );
  const url = output.match(/at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  const code = output.match(/Pairing code: ([a-f0-9]{64})/)?.[1];
  assert.ok(url && code, output + stderr);
  return Object.assign(server, { url, code });
}
async function exitedWithin(server) {
  await eventually(
    () => server.child.exitCode !== null || server.child.signalCode !== null,
    'Foreground controller did not exit within five seconds'
  );
  return server.exited;
}
async function post(server, path, body, token, headers = {}) {
  const reply = await fetch(`${server.url}/v1/${path}`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  });
  server.worker ??= workerPid(server.child.pid);
  return { status: reply.status, body: await reply.json() };
}
async function pair(server) {
  const result = await post(server, 'pair', { code: server.code });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.source, 'mock');
  assert.match(result.body.sessionId, /^[a-f0-9]{64}$/);
  return result.body.sessionId;
}
async function badHost(server) {
  return new Promise((resolveReply, reject) => {
    const req = request(
      `${server.url}/v1/pair`,
      {
        method: 'POST',
        headers: { Host: 'localhost:1', Origin: origin, 'Content-Type': 'application/json' }
      },
      response => {
        response.resume();
        response.on('end', () => resolveReply(response.statusCode));
      }
    );
    req.setTimeout(5000, () => req.destroy(new Error('Host rejection timed out')));
    req.on('error', reject);
    req.end(JSON.stringify({ code: server.code }));
  });
}

test('strict fake package relocates unchanged payload and launches without PATH Node', { skip }, async t => {
  const server = await launch(t);
  const built = await packageOnce();
  const manifest = JSON.parse(await readFile(join(built.directory, 'package-manifest.json'), 'utf8'));
  assert.equal(manifest.mode, 'mock');
  assert.equal(manifest.components.hidapi, undefined);
  assert.equal(existsSync(join(built.directory, 'output/native-inspector/libhidapi.0.dylib')), false);
  for (const [path, hash] of Object.entries(manifest.files))
    assert.equal(
      createHash('sha256')
        .update(await readFile(join(built.directory, path)))
        .digest('hex'),
      hash
    );
  assert.equal(inspectMachO(join(built.directory, 'bin/node')).architecture, 'arm64');
  assert.deepEqual(await calls(server.log), []);
  assert.equal(
    (await post(server, 'pair', { code: server.code }, undefined, { Origin: 'http://localhost:3001' }))
      .status,
    403
  );
  assert.equal(await badHost(server), 403);
  const token = await pair(server);
  assert.deepEqual(await calls(server.log), [], 'Pair must perform no HID work');
  assert.equal((await post(server, 'pair', { code: server.code })).status, 409);
  const list = await post(server, 'candidates', {}, token);
  assert.equal(list.status, 200);
  assert.equal(list.body.candidates.length, 3);
  const inspection = await post(server, 'inspect', { candidateId: list.body.candidates[0].id }, token);
  assert.equal(inspection.status, 200);
  assert.equal(inspection.body.inspection.source, 'mock');
  assert.equal(inspection.body.inspection.descriptor.hex, '0600ff090ea101c0');
  assert.equal(inspection.body.selection, null);
  assert.ok(!(await calls(server.log)).some(line => line.startsWith('send:')));
  const disconnected = await post(server, 'disconnect', {}, token);
  assert.equal(disconnected.status, 200);
  assert.equal(disconnected.body.closed, true);
});

test('foreground Ctrl+C reaps a live strict fake child', { skip }, async t => {
  const server = await launch(t);
  const token = await pair(server);
  assert.equal((await post(server, 'candidates', {}, token)).status, 200);
  const pid = workerPid(server.child.pid);
  assert.ok(pid && alive(pid));
  server.worker = pid;
  server.child.kill('SIGINT');
  assert.deepEqual(await exitedWithin(server), { code: 0, signal: null });
  await eventually(() => !alive(pid), 'Live worker survived foreground Ctrl+C');
  t.diagnostic(`Strict fake live worker PID ${pid} is absent after controller exit`);
});

test('foreground Ctrl+C reaps a child blocked inside descriptor retrieval', { skip }, async t => {
  const server = await launch(t, { scenario: 'descriptor_stall' });
  const token = await pair(server);
  const list = await post(server, 'candidates', {}, token);
  assert.equal(list.status, 200);
  const pid = workerPid(server.child.pid);
  assert.ok(pid && alive(pid));
  server.worker = pid;
  const pending = post(server, 'inspect', { candidateId: list.body.candidates[0].id }, token).catch(
    error => error
  );
  await eventually(
    async () => (await calls(server.log)).includes('descriptor'),
    'Worker did not reach blocked descriptor'
  );
  server.child.kill('SIGINT');
  assert.deepEqual(await exitedWithin(server), { code: 0, signal: null });
  await pending;
  await eventually(() => !alive(pid), 'Blocked worker survived foreground Ctrl+C');
  t.diagnostic(`Strict fake blocked worker PID ${pid} is absent after controller exit`);
});

/** Only the existing 0099 GET responses needed to generate a strict connect transcript. */
async function connectTranscript() {
  const protocolModule = join(temporary, 'existing-razer-session.mjs');
  buildSync({
    stdin: {
      contents: `export {createRazerSession} from './lib/protocols/razer-session'; export {razerChecksum} from './lib/protocols/razer-codec';`,
      resolveDir: root,
      loader: 'ts'
    },
    bundle: true,
    outfile: protocolModule,
    platform: 'node',
    format: 'esm'
  });
  const { createRazerSession, razerChecksum } = await import(pathToFileURL(protocolModule).href);
  class Mouse extends EventTarget {
    vendorId = 0x1532;
    productId = 0x0099;
    productName = 'Strict fake package transcript';
    opened = false;
    collections = [
      {
        usagePage: 1,
        usage: 2,
        children: [],
        inputReports: [],
        outputReports: [],
        featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] }]
      }
    ];
    rows = [];
    async open() {
      this.opened = true;
    }
    async close() {
      this.opened = false;
    }
    async sendFeatureReport(id, bytes) {
      assert.equal(id, 0);
      this.last = Uint8Array.from(bytes);
    }
    async receiveFeatureReport(id) {
      assert.equal(id, 0);
      const q = this.last,
        response = Uint8Array.from(q);
      let payload;
      switch (`${q[6]}:${q[7]}`) {
        case '4:133':
          payload = [q[8], 1, 144, 3, 32, 0, 0];
          break;
        case '4:134': {
          payload = new Uint8Array(38);
          payload.set([1, 1, 2, 1, 1, 144, 3, 32, 0, 0, 2, 6, 64, 4, 176, 0, 0]);
          break;
        }
        case '0:133':
          payload = [1];
          break;
        case '15:132':
          payload = [0xab, 0xcd, 127];
          break;
        case '0:129':
          payload = [1, 12];
          break;
        case '2:151':
          payload = [0xab, 0];
          break;
        default:
          assert.fail(`Unexpected non-GET protocol command ${q[6]}:${q[7]}`);
      }
      response[0] = 2;
      response.fill(0, 8, 88);
      response.set(payload, 8);
      response[88] = razerChecksum(response);
      this.rows.push(`${Buffer.from(q).toString('hex')} ${Buffer.from(response).toString('hex')}\n`);
      return new DataView(response.buffer);
    }
  }
  const mouse = new Mouse();
  const session = createRazerSession(mouse, { hidApi: new EventTarget() });
  const state = await session.connect();
  await session.disconnect();
  return { text: mouse.rows.join(''), state, count: mouse.rows.length };
}
test(
  'relocated package lazy Razer runtime performs the unchanged 0099 connect GET transcript',
  { skip },
  async t => {
    const expected = await connectTranscript();
    const server = await launch(t, { scenario: 'razer', transcript: expected.text });
    const token = await pair(server);
    const listed = await post(server, 'candidates', {}, token);
    const candidate = listed.body.candidates.find(item => item.productId === 0x0099);
    assert.ok(candidate);
    const inspected = await post(server, 'inspect', { candidateId: candidate.id }, token);
    assert.equal(inspected.status, 200);
    assert.ok(inspected.body.selection);
    assert.ok(!(await calls(server.log)).some(line => line.startsWith('send:')));
    const connected = await post(
      server,
      'connect',
      { selectionId: inspected.body.selection.selectionId, operationId: '1234567890abcdef1234567890abcdef' },
      token
    );
    assert.equal(connected.status, 200, JSON.stringify(connected.body));
    assert.deepEqual(connected.body.state, expected.state);
    const sent = (await calls(server.log)).filter(line => line.startsWith('send:'));
    assert.equal(sent.length, expected.count);
    assert.ok(
      sent.every(line => Buffer.from(line.slice(5), 'hex')[7] >= 0x80),
      'Connect must send only GETs'
    );
    assert.equal((await post(server, 'disconnect', {}, token)).body.closed, true);
  }
);

test('launcher rejects unknown, duplicate, mode and origin override arguments', { skip }, async () => {
  const built = await packageOnce();
  for (const args of [
    ['--unknown'],
    ['--port', '0', '--port', '1'],
    ['--mock'],
    ['--native'],
    ['--origin', 'http://localhost:3001']
  ]) {
    const result = spawnSync(join(built.directory, 'Start Driverless Bridge.command'), args, {
      input: origin + '\n',
      encoding: 'utf8',
      timeout: 5000
    });
    assert.equal(result.status, 1, JSON.stringify(args) + result.stdout + result.stderr);
    assert.ok(!result.stdout.includes('Pairing code:'));
  }
  for (const input of ['', '\n', '   \n', 'http://localhost:3000/\n']) {
    const result = spawnSync(join(built.directory, 'Start Driverless Bridge.command'), [], {
      input,
      encoding: 'utf8',
      timeout: 5000
    });
    assert.equal(result.status, 1, JSON.stringify(input) + result.stdout + result.stderr);
    assert.ok(!result.stdout.includes('Pairing code:'));
  }
});

test('builder rejects existing and symlink outputs without altering them', { skip }, async () => {
  const existing = join(temporary, 'existing output');
  await mkdir(existing);
  await writeFile(join(existing, 'keep'), 'preserved');
  const link = join(temporary, 'symlink output');
  await symlink(existing, link);
  for (const outputDir of [existing, link])
    assert.throws(() => buildBridgePackage({ ...options, outputDir }), /Output already exists/);
  assert.equal(await readFile(join(existing, 'keep'), 'utf8'), 'preserved');
});

test(
  'builder rejects binary hash, version and architecture mismatches before creating output',
  { skip },
  async () => {
    const valid = JSON.parse(await readFile(options.nodeProvenance, 'utf8'));
    const parts = valid.version.split('.').map(Number);
    const otherVersion = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    for (const amendment of [
      { binarySha256: '0'.repeat(64) },
      { licenseSha256: '0'.repeat(64) },
      {
        version: '22.12.0',
        archiveUrl: 'https://nodejs.org/dist/v22.12.0/node-v22.12.0-darwin-arm64.tar.gz'
      },
      { version: '24.0.0', archiveUrl: 'https://nodejs.org/dist/v24.0.0/node-v24.0.0-darwin-arm64.tar.gz' },
      {
        version: otherVersion,
        archiveUrl: `https://nodejs.org/dist/v${otherVersion}/node-v${otherVersion}-darwin-arm64.tar.gz`
      },
      { architecture: 'x64' }
    ]) {
      const number = ++sequence,
        metadata = join(temporary, `invalid-${number}.json`),
        outputDir = join(temporary, `invalid-output-${number}`);
      await writeFile(metadata, JSON.stringify({ ...valid, ...amendment }));
      assert.throws(
        () => buildBridgePackage({ ...options, nodeProvenance: metadata, outputDir }),
        /hash mismatch|differs from provenance|Invalid Node provenance/
      );
      assert.equal(existsSync(outputDir), false);
    }
    const outputDir = join(temporary, 'missing license output');
    assert.throws(
      () => buildBridgePackage({ ...options, outputDir, nodeLicense: join(temporary, 'missing LICENSE') }),
      /ENOENT/
    );
    assert.equal(existsSync(outputDir), false);
  }
);

test('failed strict fake compilation removes its exclusively created partial output', { skip }, async () => {
  const oldPath = process.env.PATH,
    outputDir = join(temporary, 'failed compile');
  process.env.PATH = join(temporary, 'no compiler');
  try {
    assert.throws(() => buildBridgePackage({ ...options, outputDir }), /Inspector compilation failed/);
    assert.equal(existsSync(outputDir), false);
  } finally {
    process.env.PATH = oldPath;
  }
});

test('package CLI rejects unknown and repeated arguments before building', { skip }, () => {
  for (const args of [['--unknown'], ['--mock', '--mock'], ['--output', 'a', '--output', 'b']]) {
    const result = spawnSync(process.execPath, [join(root, 'native/package.mjs'), ...args], {
      encoding: 'utf8',
      timeout: 5000
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unknown, repeated or missing/);
  }
});
