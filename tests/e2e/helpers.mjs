// Shared setup for the browser tests. Run them with npm run test:e2e, which
// starts the server and sets E2E_BASE_URL and E2E_ORIGIN_TOKEN.
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { renderScyroxVirtualHook } from '../../scripts/research/build-virtual-hid-hook.mjs';

const baseUrl = process.env.E2E_BASE_URL;
const originToken = process.env.E2E_ORIGIN_TOKEN;
if (!baseUrl || !originToken) throw new Error('Run the browser tests with npm run test:e2e.');
const failureDirectory = fileURLToPath(new URL('../../outputs/e2e/', import.meta.url));
const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

// The device memory the virtual Scyrox mouse starts with.
export const scyroxSeed = readJson('../../research/artifacts/scyrox-virtual-seed-20260909.json');

// What the official Scyrox web app showed and sent when it was run against
// the same virtual mouse: an independent reference for what to expect.
export const officialScyrox = readJson('../../research/artifacts/vendor-virtual-hid-scyrox-20260909.json');

// A page script that replaces navigator.hid with one virtual Scyrox mouse
// and exposes it as window.DriverlessVirtualHid. The device model is
// public/research/scyrox-buttons-virtual-hid.js (it imports no Driverless
// code); renderScyroxVirtualHook wraps it the same way it builds
// public/research/scyrox-virtual-hid.js. That older hook models fewer memory
// ranges than the current session reads, so connecting with it fails.
// `changes` overrides seed fields, for example { vendorId, productId }.
export function scyroxHook(changes = {}) {
  const source = readFileSync(new URL('../../public/research/scyrox-buttons-virtual-hid.js', import.meta.url), 'utf8');
  return { content: renderScyroxVirtualHook(source, { ...scyroxSeed, ...changes }) };
}

// Starts Chrome and opens /mouse with `hook` (from scyroxHook) running
// before any page script. Chrome is the installed one, or CHROME_BIN;
// Playwright never downloads a browser. When the test `t` ends, Chrome is
// closed; if the test failed, a screenshot is saved to outputs/e2e/ first.
// Returns the page and its uncaught errors.
//
// Each test gets its own Chrome rather than one per file: node:test can run
// a file's `after` hook before an async `before` hook finishes when
// --test-name-pattern skips every test in the file, which leaks the browser
// and hangs the run.
export async function openMousePage(t, hook) {
  const executablePath = process.env.CHROME_BIN;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  let page;
  t.after(async () => {
    if (!t.passed && page) {
      mkdirSync(failureDirectory, { recursive: true });
      const name = t.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      await page.screenshot({ path: `${failureDirectory}${name}.png`, fullPage: true }).catch(() => {});
    }
    await browser.close();
  });
  const context = await browser.newContext({ locale: 'en-US', extraHTTPHeaders: { 'x-mouselab-origin-token': originToken } });
  context.setDefaultTimeout(10_000);
  page = await context.newPage();
  // Stay offline: the page links its favicon at https://driverless.click.
  await context.route(url => url.origin !== new URL(baseUrl).origin, route => route.abort());
  await context.addInitScript(hook);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(`${baseUrl}/mouse`);
  // The server renders Chinese and the page switches to the browser's
  // language once React has hydrated it. A click before that would be lost.
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  return { page, pageErrors };
}

// Waits until `locator` shows exactly `text`. Use it for anything that
// changes after an action: the page renders some values a moment later.
export async function waitForText(locator, text) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    await locator.filter({ hasText: new RegExp(`^${escaped}$`) }).waitFor();
  } catch (error) {
    const shown = await locator.first().innerText({ timeout: 1000 }).catch(() => 'nothing');
    throw new Error(`Expected "${text}", the page shows "${shown}".`, { cause: error });
  }
}

// The connection status in the device header, such as "Settings ready".
const statusSelector = '.device-session-header [role=status]';

export function waitForStatus(page, text) {
  return waitForText(page.locator(statusSelector), text);
}

// Records every text the connection status shows from now on, so a test can
// check the steps it went through. A status that is replaced before React
// renders it never reaches the page, so only assert steps that last at least
// one device reply.
export async function recordStatusHistory(page) {
  await page.evaluate(selector => {
    const read = () => document.querySelector(selector)?.textContent ?? null;
    window.statusHistory = [read()];
    new MutationObserver(() => {
      if (read() !== window.statusHistory.at(-1)) window.statusHistory.push(read());
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, statusSelector);
}

export async function waitForStatusHistory(page, expected) {
  try {
    await page.waitForFunction(expected => JSON.stringify(window.statusHistory) === JSON.stringify(expected), expected);
  } catch (error) {
    const actual = await page.evaluate(() => window.statusHistory);
    throw new Error(`Expected the status to go ${JSON.stringify(expected)}, it went ${JSON.stringify(actual)}.`, { cause: error });
  }
}

// What the virtual device received and what it holds, read from the model.
// writes: every SET frame (opcode 7) it received. config: its first 256
// bytes of memory. trace: every open, report and close, in order.
export function readVirtualDevice(page) {
  return page.evaluate(() => {
    const { device } = window.DriverlessVirtualHid;
    return { writes: device.writes, config: device.snapshot().config, trace: device.trace, opens: device.opens, connected: device.connected };
  });
}
