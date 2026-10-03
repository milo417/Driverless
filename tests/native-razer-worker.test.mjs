import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, after } from 'node:test';
import { buildInspector } from '../native/build.mjs';

const directory = await mkdtemp(join(tmpdir(), 'driverless-razer-worker-'));
const binary = buildInspector({ mock: true, outputDir: directory });
after(() => rm(directory, { recursive: true, force: true }));
const body = Buffer.from(Array.from({ length: 90 }, (_, i) => i)).toString('hex');
const reply = `02${body.slice(2)}`;
async function worker(scenario, action, transcript) {
  const folder = await mkdtemp(join(tmpdir(), 'driverless-razer-calls-'));
  const logPath = join(folder, 'calls');
  const env = { ...process.env, INSPECTOR_FAKE_SCENARIO: scenario, INSPECTOR_FAKE_LOG: logPath };
  if (transcript) {
    env.INSPECTOR_FAKE_TRANSCRIPT = join(folder, 'transcript');
    await writeFile(env.INSPECTOR_FAKE_TRANSCRIPT, transcript);
  }
  const child = spawn(binary, [], { env });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = new Promise((resolve, reject) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
    child.once('error', reject);
  });
  const deadline = setTimeout(() => child.kill('SIGKILL'), 10000);
  const log = async () =>
    (await readFile(logPath, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);
  const send = async command => {
    child.stdin.write(`${command}\n`);
    const next = await lines.next();
    assert.equal(next.done, false);
    assert.ok(next.value.length <= 16384);
    assert.doesNotMatch(next.value, /private-device|PRIVATE|SECRET|SERIAL/);
    const response = JSON.parse(next.value);
    assert.equal(response.source, 'mock');
    return response;
  };
  try {
    await action({ send, log, child });
    child.stdin.end('quit\n');
    assert.deepEqual(await exited, { code: 0, signal: null });
    return await log();
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
    await rm(folder, { force: true, recursive: true });
  }
}

for (const pid of [0x0099, 0x00cb])
  test(`PID ${pid.toString(16)}: selected exact interface persists until close and preserves 90-byte body`, async () => {
    const calls = await worker('razer', async ({ send, log }) => {
      const list = await send('list');
      assert.equal(list.candidates.length, 3);
      const selected = list.candidates.filter(c => c.productId === pid).at(-1);
      assert.equal(selected.vendorId, 0x1532);
      assert.equal(selected.interfaceNumber, 3);
      const inspected = await send(`inspect ${selected.id}`);
      assert.equal(inspected.ok, true);
      assert.equal((await log()).at(-1), 'close');
      const opened = await send(`open ${selected.id}`);
      assert.deepEqual(opened, inspected);
      assert.equal((await log()).at(-1), 'descriptor');
      const beforeBusy = await log();
      for (const command of ['list', `inspect ${selected.id}`, `open ${selected.id}`])
        assert.equal((await send(command)).error, 'busy');
      assert.deepEqual(await log(), beforeBusy, 'busy never enumerates or changes handle');
      assert.equal((await send(`send ${body}`)).ok, true);
      assert.deepEqual(await send('receive'), { ok: true, source: 'mock', reportHex: reply });
      assert.equal((await send('receive')).reportHex, reply, 'fresh get buffer remains all zero');
      assert.equal((await log()).filter(c => c === 'close').length, 1);
      assert.equal((await send('close')).ok, true);
      assert.equal((await send('close')).ok, true);
      assert.equal((await send('receive')).error, 'not_open');
      assert.equal((await send(`send ${body}`)).error, 'not_open');
    });
    assert.deepEqual(
      calls.filter(c => c.startsWith('open:')),
      Array(2).fill(pid === 0x0099 ? 'open:0099:1' : 'open:00cb:0')
    );
    assert.equal(calls.filter(c => c === 'close').length, 2);
    assert.deepEqual(
      calls.filter(c => c.startsWith('send:')),
      [`send:${body}`]
    );
  });

test('unknown open, feature-without-open and idempotent close cause zero native initialization', async () => {
  const calls = await worker('razer', async ({ send }) => {
    assert.equal((await send(`open ${'0'.repeat(32)}`)).error, 'invalid_candidate');
    assert.equal((await send(`send ${body}`)).error, 'not_open');
    assert.equal((await send('receive')).error, 'not_open');
    assert.equal((await send('close')).ok, true);
  });
  assert.deepEqual(calls, []);
});

test('Rapoo remains descriptor only with no configuration opening or Feature calls', async () => {
  const calls = await worker('', async ({ send }) => {
    const selected = (await send('list')).candidates[0];
    assert.equal((await send(`open ${selected.id}`)).error, 'native_ineligible');
    assert.equal((await send('receive')).error, 'not_open');
    assert.equal((await send(`send ${body}`)).error, 'not_open');
  });
  assert.equal(
    calls.some(c => /^(open:|send:|receive)/.test(c)),
    false
  );
});

for (const scenario of [
  'razer_wrong_bus',
  'razer_wrong_interface',
  'razer_missing_interface',
  'razer_wrong_pid'
])
  test(`${scenario}: no candidate or open`, async () => {
    const calls = await worker(scenario, async ({ send }) =>
      assert.deepEqual((await send('list')).candidates, [])
    );
    assert.equal(
      calls.some(c => /^(open:|send:|receive)/.test(c)),
      false
    );
  });

test('duplicate exact paths refuse inventory', async () => {
  await worker('razer_duplicate', async ({ send }) =>
    assert.equal((await send('list')).error, 'inventory_failed')
  );
});

for (const [scenario, error] of [
  ['razer_path_drift', 'identity_changed'],
  ['razer_wrong_open_identity', 'identity_changed'],
  ['razer_open_fail', 'open_failed'],
  ['razer_descriptor_max', 'descriptor_failed']
])
  test(`${scenario}: no fallback or Feature I/O`, async () => {
    const calls = await worker(scenario, async ({ send }) => {
      const selected = (await send('list')).candidates[0];
      assert.equal((await send(`open ${selected.id}`)).error, error);
      assert.equal((await send('receive')).error, 'not_open');
    });
    assert.ok(calls.filter(c => c.startsWith('open:')).length <= 1);
    assert.equal(
      calls.some(c => /^(send:|receive)/.test(c)),
      false
    );
  });

for (const operation of ['send', 'receive'])
  for (const result of [-1, 0, 90, 92])
    test(`${operation} return ${result}: fatal close without normalization/retry`, async () => {
      const calls = await worker(`razer_${operation}_${result}`, async ({ send, log }) => {
        const selected = (await send('list')).candidates[0];
        await send(`open ${selected.id}`);
        assert.equal(
          (await send(operation === 'send' ? `send ${body}` : 'receive')).error,
          `feature_${operation}_failed`
        );
        assert.equal((await log()).at(-1), 'close');
        assert.equal((await send('receive')).error, 'not_open');
      });
      assert.equal(calls.filter(c => c === 'close').length, 1);
      assert.equal(calls.filter(c => c === 'receive' || c.startsWith('send:')).length, 1);
    });

test('mismatched report-ID slot closes without publishing body', async () => {
  await worker('razer_receive_id', async ({ send, log }) => {
    const selected = (await send('list')).candidates[0];
    await send(`open ${selected.id}`);
    assert.deepEqual(await send('receive'), { ok: false, source: 'mock', error: 'feature_report_id' });
    assert.equal((await log()).at(-1), 'close');
  });
});

test('malformed Feature IPC retires held handle with no Feature I/O', async () => {
  for (const command of [
    `send ${body.toUpperCase()}`,
    `send ${body}00`,
    `send ${body.slice(2)}`,
    'send ../../dev',
    'x'.repeat(20000),
    'send\0bad'
  ]) {
    const calls = await worker('razer', async ({ send }) => {
      const selected = (await send('list')).candidates[0];
      await send(`open ${selected.id}`);
      assert.equal((await send(command)).error, 'unsupported_command');
      assert.equal((await send('receive')).error, 'not_open');
    });
    assert.equal(
      calls.some(c => /^(send:|receive)/.test(c)),
      false
    );
    assert.equal(calls.filter(c => c === 'close').length, 1);
  }
});

test('quit closes a persistent handle exactly once', async () => {
  const calls = await worker('razer', async ({ send }) => {
    const selected = (await send('list')).candidates[0];
    await send(`open ${selected.id}`);
  });
  assert.deepEqual(calls.slice(-2), ['close', 'exit']);
});

test('strict transcript runs same C Feature path with exact synthetic request and reply', async () => {
  await worker(
    'razer',
    async ({ send }) => {
      const selected = (await send('list')).candidates[0];
      await send(`open ${selected.id}`);
      assert.equal((await send(`send ${body}`)).ok, true);
      assert.equal((await send('receive')).reportHex, reply);
    },
    `${body} ${reply}\n`
  );
});
