import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AulaMemoryDevice } from './helpers/aula-memory-device.mjs';

// Throw sites that got a code, where the error is caught and turned into text
// or a result. The code must not change that text: an issue built with
// String(error) keeps the 'Error: ' prefix of the plain Error it replaced.

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { createAulaSession } = await vite.ssrLoadModule('/lib/protocols/aula-session.ts');

const issueTexts = state => (state.featureIssues ?? []).map(issue => `${issue.feature}: ${issue.message}`);

test('AULA: an unreadable page keeps its issue text', async () => {
  const device = new AulaMemoryDevice();
  device.failedPages.add(170);
  const session = createAulaSession(device, { confirmRead: true, timeoutMs: 35 });
  try {
    const state = await session.connect();
    assert.equal(state.motionSync, undefined);
    assert.deepEqual(issueTexts(state), [
      'sensor: Error: AULA motion-sync page is unavailable.',
      'sensor: Error: AULA angle-snapping page is unavailable.',
      'sensor: Error: AULA ripple page is unavailable.',
      'sensor: Error: AULA debounce page is unavailable.',
      'power: Error: AULA sleep page is unavailable.',
    ]);
  } finally { await session.disconnect(); }
});
