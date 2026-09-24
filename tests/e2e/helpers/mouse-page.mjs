// Setup shared by the browser tests: build and serve the real /mouse page,
// start headless Chrome, open the page with a virtual HID device injected,
// and the page expressions and connect step every test file needs.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { CDP, chromeArgs, delay, findChrome, launchChrome, stopChrome } from '../../helpers/chrome.mjs';
import { renderScyroxVirtualHook } from '../../../scripts/research/build-virtual-hid-hook.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const failureDir = join(root, 'outputs/e2e');

// Builds the page bundle with the same vite config `npm run dev:local` and the
// VPS use, then serves it with vite preview: static files plus the SPA
// fallback that turns /mouse into the app. No API server and no database; the
// scenarios here never call /api.
export async function startApp() {
  const config = { configFile: join(root, 'vite.vps.config.ts'), root: join(root, 'vps'), logLevel: 'error' };
  const outDir = await mkdtemp(join(tmpdir(), 'driverless-e2e-page-'));
  await build({ ...config, build: { outDir, emptyOutDir: true } });
  const server = await preview({ ...config, build: { outDir }, preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
  return {
    url: `http://127.0.0.1:${server.httpServer.address().port}`,
    async close() { await server.close(); await rm(outDir, { recursive: true, force: true }); },
  };
}

export async function startBrowser() {
  const profileDir = await mkdtemp(join(tmpdir(), 'driverless-e2e-chrome-'));
  const chrome = await findChrome();
  const { child, endpoint } = await launchChrome({ chrome, args: chromeArgs(profileDir, ['--window-size=1280,1000']) });
  let cdp;
  try { cdp = await CDP.connect(endpoint); }
  catch (error) { await stopChrome(child); throw error; }
  return {
    cdp,
    async close() {
      try { await cdp.call('Browser.close'); } catch { /* already gone */ }
      cdp.close();
      await stopChrome(child);
      await rm(profileDir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

// Starts the app and Chrome for the test file that calls this, before its
// first test, and stops them after its last one. Returns { app, browser },
// filled in once they have started, to hand on as it is:
// connectScyrox(t, setup) or openMousePage(t, { ...setup, deviceScript }).
export function startAppAndBrowser() {
  const setup = {};
  let starting;
  before(() => {
    starting = (async () => {
      setup.app = await startApp();
      setup.browser = await startBrowser();
    })();
    return starting;
  }, { timeout: 120000 }); // site build plus a cold Chrome start on a CI runner
  // When a name pattern leaves no test to run in the file, node runs `after`
  // without waiting for `before` to finish. Wait for it here, or Chrome and
  // the server outlive the file and the run never ends.
  after(async () => {
    await starting?.catch(() => {});
    await setup.browser?.close();
    await setup.app?.close();
  });
  return setup;
}

// The injected script is rendered the same way `npm run virtual:build` renders
// public/research/scyrox-virtual-hid.js, but from the expanded device model
// (scyrox-buttons-device.mjs, the one tests/virtual-hid-scyrox.test.mjs uses).
// The older model behind the published script rejects the button, shortcut
// and macro reads the current Scyrox session makes when it connects. Rendering
// here also lets a test change the seed, for example the USB IDs. The script
// replaces navigator.hid before any page script runs and exposes the device
// model as window.DriverlessVirtualHid.
const seed = JSON.parse(await readFile(join(root, 'research/artifacts/scyrox-virtual-seed-20260909.json'), 'utf8'));
const deviceSource = await readFile(join(root, 'scripts/research/virtual-hid/scyrox-buttons-device.mjs'), 'utf8');
export function virtualScyroxScript(seedChanges = {}, { productName } = {}) {
  const script = renderScyroxVirtualHook(deviceSource, { ...seed, ...seedChanges });
  return productName ? `${script}\nwindow.DriverlessVirtualHid.device.productName = ${JSON.stringify(productName)};\n` : script;
}

// Page expressions. Each one is a string of JavaScript source, not a value:
// a test puts it inside a larger expression and hands that to
// page.evaluate(), page.waitFor() or page.click(), which run it in the page.

// The text of the connection status badge, such as "Settings ready".
export const status = `document.querySelector('.connection-status')?.textContent`;
// The virtual device model. See the README for what it records.
export const device = 'window.DriverlessVirtualHid.device';
// The DPI stage tile marked Active.
export const activeStage = `[...document.querySelectorAll('.mc-stage-tile')].find(tile => tile.textContent.includes('Active'))`;
// The labels of the pressed polling rate buttons, such as ['1,000 Hz'].
export const pressedPollingRate = `[...document.querySelectorAll('[aria-label="Polling rate"] button[aria-pressed=true]')].map(el => el.textContent)`;

// These find what a user would look for, by visible text or aria-label, and
// return the element or undefined. `scope` is another page expression, such
// as section('DPI'). While the scope is not on the page they return undefined
// too, not an error, so page.waitFor() keeps waiting for the section.
export function button(label, scope = 'document') {
  return `${elementsIn(scope, 'button')}.find(el => el.checkVisibility() && (el.textContent.trim() === ${JSON.stringify(label)} || el.getAttribute('aria-label') === ${JSON.stringify(label)}))`;
}
export function input(label, scope = 'document') {
  return `${elementsIn(scope, 'input')}.find(el => el.checkVisibility() && el.getAttribute('aria-label') === ${JSON.stringify(label)})`;
}
// Every `tag` element inside `scope`, or an empty list while `scope` is missing.
function elementsIn(scope, tag) {
  return `[...(${scope}?.querySelectorAll('${tag}') ?? [])]`;
}
// A settings section by its own heading, such as "DPI".
export function section(heading) {
  return `[...document.querySelectorAll('section')].find(el => el.checkVisibility() && el.querySelector(':scope > div > h3')?.textContent.trim() === ${JSON.stringify(heading)})`;
}

// Opens /mouse in a fresh browser context (its own storage and permissions),
// in English, with `deviceScript` installed before the app starts. The page
// closes after the test; a failed test leaves a screenshot and the page text
// in outputs/e2e/.
export async function openMousePage(t, { browser, app, deviceScript }) {
  const { cdp } = browser;
  const { browserContextId } = await cdp.call('Target.createBrowserContext');
  const { targetId } = await cdp.call('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.call('Target.attachToTarget', { targetId, flatten: true });
  const page = new MousePage(cdp, sessionId);
  t.after(async () => {
    if (!t.passed) await page.saveFailure(t.name).catch(error => console.error('Could not save the failure screenshot:', error));
    await cdp.call('Target.disposeBrowserContext', { browserContextId });
  });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  // English app text, and en-US number formatting ("1,000 Hz") whatever the machine's locale.
  await page.send('Emulation.setLocaleOverride', { locale: 'en-US' });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('driverless-language', 'en');` });
  if (deviceScript) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: deviceScript });
  await page.send('Page.navigate', { url: `${app.url}/mouse` });
  await page.waitFor(`${button('Connect mouse')}?.disabled === false`, 'the /mouse page to offer "Connect mouse"');
  return page;
}

// Opens /mouse with the virtual Scyrox device, clicks Connect mouse and waits
// until the page has read the settings. The status badge is recorded from
// before the click, so statusHistory() has every phase of the connection.
export async function connectScyrox(t, { browser, app, deviceScript = virtualScyroxScript() }) {
  const page = await openMousePage(t, { browser, app, deviceScript });
  await page.recordStatus();
  await page.click(button('Connect mouse'));
  await page.waitFor(`${status} === 'Settings ready'`, 'the settings to be read');
  return page;
}

class MousePage {
  constructor(cdp, sessionId) { this.cdp = cdp; this.sessionId = sessionId; }

  send(method, params = {}) { return this.cdp.call(method, params, this.sessionId); }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`Page error: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    return result.result.value;
  }

  // Polls until `expression` is truthy and returns its value (true for an
  // element). The only waiting in these tests: always on a condition, never a
  // fixed sleep. "Not there yet" must be a falsy value, so use `?.` on an
  // element that may not exist yet. An expression that throws, such as a typo
  // raising a ReferenceError, fails at once with the page's error message
  // instead of waiting for the timeout.
  async waitFor(expression, description, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      let value;
      try { value = await this.evaluate(`(() => { const value = ${expression}; return value instanceof Node || value; })()`); }
      catch (error) { throw new Error(`Failed while waiting for ${description}: ${error.message}`, { cause: error }); }
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`Timed out after ${timeoutMs} ms waiting for ${description}`);
      await delay(20);
    }
  }

  // A real mouse click at the element's centre. Fails if the element is
  // missing, disabled, or covered by something else.
  async click(expression) {
    const point = await this.evaluate(`(() => {
      const el = ${expression};
      if (!el) throw new Error('Nothing to click');
      if (el.disabled) throw new Error('Cannot click a disabled element: ' + el.outerHTML.slice(0, 200));
      el.scrollIntoView({ block: 'center' });
      const box = el.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) throw new Error('Element is covered: ' + el.outerHTML.slice(0, 200));
      return { x, y };
    })()`);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  }

  // Replaces the text of an input the way typing does.
  async fill(expression, text) {
    await this.click(expression);
    await this.evaluate(`(${expression}).select()`);
    await this.send('Input.insertText', { text });
  }

  // Remembers every distinct text of the connection status badge from now on,
  // so short phases are still seen. Read it back with statusHistory().
  async recordStatus() {
    await this.evaluate(`(() => {
      window.__statusHistory = [];
      const note = () => {
        const text = document.querySelector('.connection-status')?.textContent.trim();
        if (text && text !== window.__statusHistory.at(-1)) window.__statusHistory.push(text);
      };
      note();
      new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    })()`);
  }
  statusHistory() { return this.evaluate('window.__statusHistory'); }

  // Uncaught exceptions the page has thrown so far.
  exceptions() {
    return this.cdp.events.filter(event => event.sessionId === this.sessionId && event.method === 'Runtime.exceptionThrown')
      .map(event => event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
  }

  async saveFailure(name) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    await mkdir(failureDir, { recursive: true });
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(failureDir, `${slug}.png`), Buffer.from(data, 'base64'));
    await writeFile(join(failureDir, `${slug}.txt`), await this.evaluate('document.body.innerText'));
    console.error(`Saved outputs/e2e/${slug}.png and .txt`);
  }
}
