// Post-start check for a release: the website renders, the API is healthy and
// the API ingress serves the server-rendered support page, whose catalog comes
// back from the API. The deploy runs it after restarting both services and rolls
// back if it fails. It never prints the shared secret.
//   ORIGIN_SHARED_SECRET=... node server/release-check.mjs
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ATTEMPTS = 20;
const DELAY_MS = 500;
// Collapsed brand groups appear only when the page rendered catalog rows.
const CATALOG_MARKER = 'compatibility-brand-group';

/**
 * @typedef {{name: string, url: string, accept: (body: string) => boolean}} ReleaseCheck
 * @typedef {object} ReleaseCheckOptions
 * @property {string} [secret]
 * @property {string} [apiOrigin]
 * @property {string} [websiteOrigin]
 * @property {number} [attempts]
 * @property {number} [delayMs]
 * @property {(message: string) => void} [log]
 */

/**
 * @param {{apiOrigin: string, websiteOrigin: string}} origins
 * @returns {ReleaseCheck[]}
 */
export function releaseChecks({ apiOrigin, websiteOrigin }) {
  return [
    { name: 'website renders', url: `${websiteOrigin}/`, accept: body => body.includes('Driverless') },
    {
      name: 'API is healthy',
      url: `${apiOrigin}/api/v1/health`,
      accept: body => JSON.parse(body).ok === true
    },
    {
      name: 'support catalog is served through the API ingress',
      url: `${apiOrigin}/support`,
      accept: body => body.includes(CATALOG_MARKER)
    }
  ];
}

/**
 * @param {ReleaseCheck} check
 * @param {{secret: string, attempts: number, delayMs: number}} options
 */
async function passes(check, { secret, attempts, delayMs }) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(check.url, {
        headers: { 'x-mouselab-origin-token': secret },
        signal: AbortSignal.timeout(5000)
      });
      if (response.ok && check.accept(await response.text())) return true;
    } catch {
      // Not ready yet, or an unexpected body: retry until the attempts run out.
    }
    if (attempt < attempts) await delay(delayMs);
  }
  return false;
}

/** @param {ReleaseCheckOptions} [options] */
export async function checkRelease({
  secret = process.env.ORIGIN_SHARED_SECRET,
  apiOrigin = process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:3000',
  websiteOrigin = process.env.WEBSITE_ORIGIN ?? 'http://127.0.0.1:3001',
  attempts = ATTEMPTS,
  delayMs = DELAY_MS,
  log = console.log
} = {}) {
  if (!secret) throw new Error('ORIGIN_SHARED_SECRET is required to check a release.');
  for (const check of releaseChecks({ apiOrigin, websiteOrigin })) {
    if (!(await passes(check, { secret, attempts, delayMs }))) {
      log(`[release-check] FAILED: ${check.name} (${attempts} attempts)`);
      return false;
    }
    log(`[release-check] ok: ${check.name}`);
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = (await checkRelease()) ? 0 : 1;
}
