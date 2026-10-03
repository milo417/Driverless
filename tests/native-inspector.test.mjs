import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, after } from 'node:test';
import { buildInspector } from '../native/build.mjs';

const directory = await mkdtemp(join(tmpdir(), 'driverless-inspector-build-'));
const binary = buildInspector({ mock: true, outputDir: directory });
after(() => rm(directory, { recursive: true, force: true }));

async function worker(scenario, action, { eof = false } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'driverless-inspector-test-'));
  const logPath = join(folder, 'calls');
  const child = spawn(binary, [], {
    env: { ...process.env, INSPECTOR_FAKE_SCENARIO: scenario, INSPECTOR_FAKE_LOG: logPath }
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = new Promise((resolve, reject) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
    child.once('error', reject);
  });
  const deadline = setTimeout(() => child.kill('SIGKILL'), 10_000);
  let stderr = '';
  child.stderr.on('data', chunk => {
    stderr += chunk;
  });
  const log = async () =>
    (await readFile(logPath, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);
  const responses = [];
  const read = async () => {
    const next = await lines.next();
    assert.equal(next.done, false, 'worker must return a response');
    assert.ok(Buffer.byteLength(next.value) <= 16_384);
    assert.doesNotMatch(next.value, /private-device|PRIVATE|SECRET|SERIAL/);
    const value = JSON.parse(next.value);
    assert.equal(value.source, 'mock');
    responses.push(value);
    return value;
  };
  const send = async command => {
    child.stdin.write(`${command}\n`);
    return read();
  };
  try {
    await action({ send, read, child, log, responses });
    child.stdin.end(eof ? '' : 'quit\n');
    assert.deepEqual(await exited, { code: 0, signal: null });
    assert.equal(stderr, '');
    assert.equal((await lines.next()).done, true, 'no extra stdout after response/quit');
    return { calls: await log(), responses };
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
    await rm(folder, { recursive: true, force: true });
  }
}

const initCalls = process.platform === 'darwin' ? ['init', 'nonexclusive'] : ['init'];
const enumerationCalls = [
  'enumerate:1205',
  'free',
  'enumerate:4405',
  'free',
  'enumerate:0099',
  'free',
  'enumerate:00cb',
  'free',
  'enumerate:c092',
  'free'
];
const candidateKeys = [
  'id',
  'vendorId',
  'productId',
  'usagePage',
  'usage',
  'interfaceNumber',
  'releaseNumber',
  'busType'
].sort();

test('same production C preserves duplicate serial-less paths and opens exactly the selected interface', async () => {
  const { calls } = await worker('', async ({ send, log }) => {
    const list = await send('list');
    assert.deepEqual(Object.keys(list).sort(), ['candidates', 'ok', 'source']);
    assert.equal(list.ok, true);
    assert.equal(list.candidates.length, 3);
    assert.equal(new Set(list.candidates.map(c => c.id)).size, 3);
    for (const candidate of list.candidates) {
      assert.deepEqual(Object.keys(candidate).sort(), candidateKeys);
      assert.match(candidate.id, /^[a-f0-9]{32}$/);
      assert.equal(candidate.vendorId, 0x24ae);
      assert.ok([0x1205, 0x4405].includes(candidate.productId));
      assert.equal(candidate.usagePage, 0xff00);
      assert.equal(candidate.usage, 0x000e);
      assert.equal(candidate.busType, 1);
    }
    const { id: firstId, ...first } = list.candidates[0];
    const { id: secondId, ...second } = list.candidates[1];
    assert.notEqual(firstId, secondId);
    assert.deepEqual(first, second);
    assert.deepEqual(await send(`inspect ${secondId}`), {
      ok: true,
      source: 'mock',
      candidate: list.candidates[1],
      descriptorHex: '0600ff090ea101c0',
      byteLength: 8,
      possiblyTruncated: false
    });
    assert.equal((await log()).at(-1), 'close', 'close occurs before published success');
  });
  assert.deepEqual(calls, [
    ...initCalls,
    ...enumerationCalls,
    ...enumerationCalls,
    'open:1205:1',
    'info',
    'descriptor',
    'close',
    'exit'
  ]);
});

test('wired candidate opens the exact wired path and private serials stay private', async () => {
  const { calls } = await worker('serial', async ({ send }) => {
    const list = await send('list');
    const selected = list.candidates.find(c => c.productId === 0x4405);
    assert.equal((await send(`inspect ${selected.id}`)).ok, true);
  });
  assert.deepEqual(
    calls.filter(call => call.startsWith('open:')),
    ['open:4405:0']
  );
});

test('a new inventory invalidates old IDs before revalidation or open', async () => {
  const { calls } = await worker('', async ({ send }) => {
    const old = await send('list');
    const fresh = await send('list');
    assert.ok(old.candidates.every(c => !fresh.candidates.some(next => next.id === c.id)));
    assert.deepEqual(await send(`inspect ${old.candidates[0].id}`), {
      ok: false,
      source: 'mock',
      error: 'invalid_candidate'
    });
  });
  assert.deepEqual(calls, [...initCalls, ...enumerationCalls, ...enumerationCalls, 'exit']);
});

test('unknown candidate does not initialize or enumerate', async () => {
  const { calls } = await worker('', async ({ send }) => {
    assert.equal((await send(`inspect ${'0'.repeat(32)}`)).error, 'invalid_candidate');
  });
  assert.deepEqual(calls, []);
});

test('changed inventory identity is rejected before open', async () => {
  const { calls } = await worker('changed', async ({ send }) => {
    const list = await send('list');
    assert.equal((await send(`inspect ${list.candidates[0].id}`)).error, 'identity_changed');
  });
  assert.deepEqual(calls, [...initCalls, ...enumerationCalls, ...enumerationCalls, 'exit']);
});

for (const scenario of ['wrong_open_identity', 'wrong_open_serial', 'no_info']) {
  test(`${scenario}: closes without descriptor access`, async () => {
    const { calls } = await worker(scenario, async ({ send, log }) => {
      const list = await send('list');
      assert.equal((await send(`inspect ${list.candidates[0].id}`)).error, 'identity_changed');
      assert.equal((await log()).at(-1), 'close');
    });
    assert.deepEqual(calls.slice(-4), ['open:1205:0', 'info', 'close', 'exit']);
    assert.equal(calls.includes('descriptor'), false);
  });
}

test('open failure neither falls back nor closes a nonexistent handle', async () => {
  const { calls } = await worker('open_fail', async ({ send }) => {
    const list = await send('list');
    assert.equal((await send(`inspect ${list.candidates[0].id}`)).error, 'open_failed');
  });
  assert.deepEqual(calls.slice(-2), ['open:1205:0', 'exit']);
  assert.equal(calls.includes('close'), false);
});

for (const scenario of ['descriptor_negative', 'descriptor_empty', 'descriptor_oversize']) {
  test(`${scenario}: rejects invalid lengths and closes once`, async () => {
    const { calls } = await worker(scenario, async ({ send, log }) => {
      const list = await send('list');
      assert.equal((await send(`inspect ${list.candidates[0].id}`)).error, 'descriptor_failed');
      assert.equal((await log()).at(-1), 'close');
    });
    assert.deepEqual(calls.slice(-5), ['open:1205:0', 'info', 'descriptor', 'close', 'exit']);
  });
}

test('full descriptor buffer preserves all bytes and flags possible truncation', async () => {
  await worker('descriptor_max', async ({ send }) => {
    const list = await send('list');
    const response = await send(`inspect ${list.candidates[0].id}`);
    assert.equal(response.byteLength, 4096);
    assert.equal(response.possiblyTruncated, true);
    assert.equal(
      response.descriptorHex,
      Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256)).toString('hex')
    );
  });
});

test('empty inventory is a valid bounded observation', async () => {
  await worker('empty', async ({ send }) => {
    assert.deepEqual(await send('list'), { ok: true, source: 'mock', candidates: [] });
  });
});

test('maximum inventory fits the output bound', async () => {
  await worker('max_candidates', async ({ send }) => {
    const response = await send('list');
    assert.equal(response.candidates.length, 64);
    assert.equal(new Set(response.candidates.map(c => c.id)).size, 64);
  });
});

for (const [scenario, error] of [
  ['too_many', 'too_many_candidates'],
  ['long_path', 'inventory_failed'],
  ['long_serial', 'inventory_failed'],
  ['duplicate_path', 'inventory_failed'],
  ['init_fail', 'inventory_failed']
]) {
  test(`${scenario}: emits only an error, no partial inventory`, async () => {
    const { calls } = await worker(scenario, async ({ send }) => {
      assert.deepEqual(await send('list'), { ok: false, source: 'mock', error });
    });
    assert.equal(
      calls.some(call => call.startsWith('open:')),
      false
    );
  });
}

test('bounded ASCII framing rejects malformed commands and recovers after an overlong line', async () => {
  const { calls } = await worker('', async ({ send, child, read }) => {
    for (const command of [
      '',
      'LIST',
      'list ',
      'list\r',
      'inspect ../../device',
      `inspect ${'A'.repeat(32)}`,
      `inspect ${'a'.repeat(33)}`,
      'x'.repeat(129),
      'x'.repeat(20_000),
      'li\0st',
      'líst'
    ]) {
      assert.deepEqual(await send(command), { ok: false, source: 'mock', error: 'unsupported_command' });
    }
    child.stdin.write('li');
    child.stdin.write('st\n');
    assert.equal((await read()).candidates.length, 3);
  });
  assert.deepEqual(calls, [...initCalls, ...enumerationCalls, 'exit']);
});

test('EOF cleans up; unterminated commands are never executed', async () => {
  const { calls } = await worker(
    '',
    async ({ send, child, read }) => {
      await send('list');
      child.stdin.end('inspect incomplete');
      assert.equal((await read()).error, 'unsupported_command');
    },
    { eof: true }
  );
  assert.deepEqual(calls, [...initCalls, ...enumerationCalls, 'exit']);
});

test('strict fake binary has no real hidapi linkage or unrelated report operation symbols', () => {
  const symbols = spawnSync('nm', ['-g', binary], { encoding: 'utf8' });
  assert.equal(symbols.status, 0, symbols.stderr);
  const names = [...symbols.stdout.matchAll(/\b_?(hid_[a-z_]+)\b/g)].map(match => match[1]);
  const allowed = new Set([
    'hid_init',
    'hid_exit',
    'hid_enumerate',
    'hid_free_enumeration',
    'hid_open_path',
    'hid_get_device_info',
    'hid_get_report_descriptor',
    'hid_send_feature_report',
    'hid_get_feature_report',
    'hid_write',
    'hid_read_timeout',
    'hid_close',
    'hid_darwin_set_open_exclusive'
  ]);
  assert.ok(names.length >= 8);
  assert.deepEqual(
    names.filter(name => !allowed.has(name)),
    []
  );
  if (process.platform === 'darwin') {
    const libraries = spawnSync('otool', ['-L', binary], { encoding: 'utf8' });
    assert.equal(libraries.status, 0);
    assert.doesNotMatch(libraries.stdout, /libhidapi/);
  }
});
