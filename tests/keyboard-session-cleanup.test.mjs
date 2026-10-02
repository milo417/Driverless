import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { retainedKeyboardSessions, closeRetainedKeyboardSessions } = await vite.ssrLoadModule(
  '/lib/protocols/keyboard-session-cleanup.ts'
);

test('a failed keyboard close survives a workbench remount and is removed only by a successful retry', async () => {
  const sessions = retainedKeyboardSessions();
  assert.equal(sessions.size, 0);
  let calls = 0;
  const current = {
    async disconnect() {
      if (++calls === 1) throw Error('OS refused close');
    }
  };
  sessions.add(current);
  await assert.rejects(closeRetainedKeyboardSessions(sessions), /OS refused/);
  assert.equal(calls, 1);
  assert.equal(retainedKeyboardSessions().has(current), true);
  await closeRetainedKeyboardSessions(retainedKeyboardSessions());
  assert.equal(calls, 2);
  assert.equal(sessions.size, 0);
  await closeRetainedKeyboardSessions(sessions);
  assert.equal(calls, 2);
});

test('cleanup removes confirmed predecessors but retains a failed session and later sessions', async () => {
  const calls = [];
  const first = {
    async disconnect() {
      calls.push('first');
    }
  };
  const second = {
    async disconnect() {
      calls.push('second');
      throw Error('pending OS handle');
    }
  };
  const third = {
    async disconnect() {
      calls.push('third');
    }
  };
  const sessions = new Set([first, second, third]);
  await assert.rejects(closeRetainedKeyboardSessions(sessions), /pending OS handle/);
  assert.deepEqual(calls, ['first', 'second']);
  assert.deepEqual([...sessions], [second, third]);
  second.disconnect = async () => {
    calls.push('retry-second');
  };
  await closeRetainedKeyboardSessions(sessions);
  assert.deepEqual(calls, ['first', 'second', 'retry-second', 'third']);
  assert.equal(sessions.size, 0);
});
