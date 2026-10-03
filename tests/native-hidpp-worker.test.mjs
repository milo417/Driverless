import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, test } from 'node:test';
import { buildInspector } from '../native/build.mjs';
const directory = await mkdtemp(join(tmpdir(), 'native-hidpp-worker-'));
const binary = buildInspector({ mock: true, outputDir: directory });
after(() => rm(directory, { recursive: true, force: true }));
async function worker(scenario, action) {
  const folder = await mkdtemp(join(tmpdir(), 'native-hidpp-calls-'));
  const logPath = join(folder, 'calls');
  const child = spawn(binary, [], {
    env: { ...process.env, INSPECTOR_FAKE_SCENARIO: scenario, INSPECTOR_FAKE_LOG: logPath }
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const limit = setTimeout(() => child.kill('SIGKILL'), 5000);
  const read = async () => {
    const line = await lines.next();
    assert.equal(line.done, false);
    assert.doesNotMatch(line.value, /private|PRIVATE|SECRET/);
    return JSON.parse(line.value);
  };
  const send = async text => {
    child.stdin.write(`${text}\n`);
    return read();
  };
  const log = async () => (await readFile(logPath, 'utf8')).trim().split('\n');
  try {
    await action({ send, read, child, log });
    child.stdin.end('quit\n');
    assert.deepEqual(await exited, { code: 0, signal: null });
  } finally {
    clearTimeout(limit);
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
    await rm(folder, { recursive: true, force: true });
  }
}
const body = 'ff00015a000000000000000000000000000000';
async function open(send) {
  const listed = await send('list');
  assert.equal(listed.ok, true);
  assert.equal(listed.candidates.length, 1);
  const candidate = listed.candidates[0];
  assert.deepEqual(
    [
      candidate.vendorId,
      candidate.productId,
      candidate.usagePage,
      candidate.usage,
      candidate.interfaceNumber
    ],
    [0x046d, 0xc092, 0xff00, 2, 1]
  );
  assert.equal((await send(`inspect ${candidate.id}`)).ok, true);
  assert.equal((await send(`open ${candidate.id}`)).ok, true);
}
test('same-path aliases normalize to one anchor; no Input/Output before explicit arm', async () =>
  worker('hidpp', async ({ send, read, log }) => {
    await open(send);
    assert.equal((await send(`output 11 ${body}`)).error, 'native_ineligible');
    assert.equal((await send('receive')).error, 'native_ineligible');
    assert.equal((await send(`send ${'00'.repeat(90)}`)).error, 'native_ineligible');
    assert.equal((await send('arm 1 2')).error, 'unsupported_command');
    assert.equal((await send('arm 2 2')).error, 'not_open', 'malformed commands close held handle');
    assert.equal(
      (await log()).some(line => /^(input:|output:|send:|receive)/.test(line)),
      false
    );
    const c = (await send('list')).candidates[0];
    await send(`open ${c.id}`);
    assert.equal((await send('arm 2 2')).ok, true);
    assert.equal((await send('arm 2 2')).error, 'native_ineligible');
    const event = await send(`output 11 ${body}`);
    assert.deepEqual(event, { type: 'input', source: 'mock', reportId: 17, reportHex: body });
    assert.deepEqual(await read(), { ok: true, source: 'mock' });
    assert.equal((await send('close')).ok, true);
  }));
for (const scenario of ['hidpp_duplicate_usage', 'hidpp_conflict', 'hidpp_unknown_interface'])
  test(`${scenario} refuses the entire conflicting same-path chain`, async () =>
    worker(scenario, async ({ send, log }) => {
      assert.equal((await send('list')).error, 'inventory_failed');
      assert.equal(
        (await log()).some(line => line.startsWith('open:')),
        false
      );
    }));
test('opened descriptor drift is returned as actual evidence for runtime re-admission', async () =>
  worker('hidpp_descriptor_drift', async ({ send }) => {
    const c = (await send('list')).candidates[0];
    const inspected = await send(`inspect ${c.id}`);
    const reopened = await send(`open ${c.id}`);
    assert.notEqual(reopened.descriptorHex, inspected.descriptorHex);
    await send('close');
  }));
for (const scenario of ['hidpp_input_short', 'hidpp_input_overlong'])
  test(`${scenario} faults without exporting malformed raw bytes and clears arm`, async () =>
    worker(scenario, async ({ send }) => {
      await open(send);
      await send('arm 2 2');
      const fault = await send(`output 11 ${body}`);
      assert.deepEqual(fault, { type: 'fault', source: 'mock', error: 'input_length' });
      assert.equal((await send(`output 11 ${body}`)).error, 'not_open');
    }));
test('negative idle Input read faults without any Output request', async () =>
  worker('hidpp_read_negative', async ({ send, read }) => {
    await open(send);
    assert.equal((await send('arm 2 2')).ok, true);
    assert.deepEqual(await read(), { type: 'fault', source: 'mock', error: 'input_read_failed' });
  }));
for (const scenario of ['hidpp_output_short', 'hidpp_output_negative'])
  test(`${scenario} requires exact hid_write count and closes`, async () =>
    worker(scenario, async ({ send }) => {
      await open(send);
      await send('arm 2 2');
      assert.equal((await send(`output 11 ${body}`)).error, 'output_send_failed');
      assert.equal((await send(`output 11 ${body}`)).error, 'not_open');
    }));
test('80 protected inputs drain over ten fair batches with only admitted reply exported', async () =>
  worker('hidpp_protected_input', async ({ send, read, log }) => {
    await open(send);
    await send('arm 2 2');
    assert.equal((await send(`output 11 ${body}`)).ok, true, 'ACK does not wait for all protected siblings');
    assert.deepEqual(await read(), { type: 'input', source: 'mock', reportId: 17, reportHex: body });
    assert.equal((await log()).filter(line => line === 'protected-input').length, 80);
    assert.equal((await send('close')).ok, true);
  }));
test('unarmed short direction cannot send and exact body length is mandatory', async () =>
  worker('hidpp', async ({ send }) => {
    await open(send);
    await send('arm 2 2');
    assert.equal((await send('output 10 ff00015a0000')).error, 'native_ineligible');
    assert.equal((await send(`output 11 ${body}00`)).error, 'unsupported_command');
    assert.equal((await send('close')).ok, true);
  }));

test('continuous protected stream keeps legitimate response and close/quit command fair', async () =>
  worker('hidpp_protected_flood', async ({ send, read, log }) => {
    await open(send);
    await send('arm 2 2');
    assert.equal((await send(`output 11 ${body}`)).ok, true);
    assert.deepEqual(await read(), { type: 'input', source: 'mock', reportId: 17, reportHex: body });
    assert.equal((await send('close')).ok, true);
    assert.equal((await log()).filter(line => line === 'protected-input').length, 80);
  }));
