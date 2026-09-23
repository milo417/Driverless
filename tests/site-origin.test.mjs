// Page metadata resolves to the origin serving the page; only the production
// server uses absolute URLs on its public origin. The rendered pages are
// checked in rendered-html.test.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { metadataBaseFor } = await vite.ssrLoadModule('/lib/site-origin.ts');

test('metadata gets an absolute base only on a production server with a public HTTPS origin', () => {
  assert.equal(metadataBaseFor({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://driverless.click' })?.href, 'https://driverless.click/');
  for (const env of [
    {},
    { NODE_ENV: 'production' },
    { NODE_ENV: 'development', PUBLIC_ORIGIN: 'https://driverless.click' },
    { NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://127.0.0.1' },
    { NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://localhost' },
    { NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://driverless.click/' },
    { NODE_ENV: 'production', PUBLIC_ORIGIN: 'not a url' },
  ]) assert.equal(metadataBaseFor(env), undefined, JSON.stringify(env));
});

test('the layout reads its metadata per request and names no production URL', async () => {
  const layout = await readFile(new URL('../app/layout.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(layout, /https?:\/\//);
  assert.match(layout, /export function generateMetadata\(\)/);
  assert.doesNotMatch(layout, /export const metadata\b/);
});
