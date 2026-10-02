// Setup shared by the browser tests: build and serve the real /mouse page,
// start headless Chrome, open the page with a virtual HID device injected,
// and the page expressions and connect step every test file needs.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createBuilder } from 'vite';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { proxyWebsitePage } from '../../../server/website-proxy.mjs';
import { CDP, chromeArgs, delay, findChrome, launchChrome, stopChrome } from '../../helpers/chrome.mjs';
import { renderScyroxVirtualHook } from '../../../scripts/research/build-virtual-hid-hook.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const failureDir = join(root, 'outputs/e2e');

// Build the production App Router shell, then run the existing website runtime.
// The loopback ingress supplies its private token; no real backend is inherited.
export async function startApp() {
  const builder = await createBuilder({
    configFile: join(root, 'vite.ssr.config.ts'),
    logLevel: 'error',
    envDir: false,
    define: { 'process.env.ORIGIN_SHARED_SECRET': 'undefined' }
  });
  await builder.buildApp();
  const originSecret = randomBytes(32).toString('hex');
  let website, websiteOrigin, url;
  const ingress = createServer((req, res) => {
    req.headers['x-mouselab-origin-token'] = originSecret;
    void proxyWebsitePage(req, res, { websiteOrigin, originSecret, publicOrigin: url });
  });
  const close = async () => {
    await new Promise(resolveClose => {
      ingress.close(resolveClose);
      ingress.closeAllConnections();
    });
    if (!website?.pid || website.exitCode !== null || website.signalCode !== null) return;
    const exited = once(website, 'exit');
    const killTimer = setTimeout(() => website.kill('SIGKILL'), 2000);
    website.kill('SIGTERM');
    try {
      await exited;
    } finally {
      clearTimeout(killTimer);
    }
  };
  try {
    ingress.listen(0, '127.0.0.1');
    await once(ingress, 'listening');
    url = `http://127.0.0.1:${ingress.address().port}`;
    website = fork(join(root, 'server/website.mjs'), [], {
      cwd: root,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        BACKEND_ORIGIN: url,
        DATABASE_URL: '',
        ADMIN_TOKEN: '',
        ORIGIN_SHARED_SECRET: originSecret,
        HOST: '127.0.0.1',
        PORT: '0',
        PUBLIC_ORIGIN: url
      },
      silent: true
    });
    website.stdout.resume();
    website.stderr.on('data', chunk => process.stderr.write(chunk));
    const ready = await new Promise((resolveReady, reject) => {
      const finish = (error, message) => {
        clearTimeout(timer);
        website.off('error', onError);
        website.off('exit', onExit);
        website.off('message', onMessage);
        if (error) reject(error);
        else resolveReady(message);
      };
      const onError = error => finish(error);
      const onExit = code => finish(new Error(`Website runtime exited before ready (${code}).`));
      const onMessage = message => {
        if (message?.type === 'ready') finish(null, message);
      };
      const timer = setTimeout(() => finish(new Error('Website runtime did not become ready.')), 15000);
      website.once('error', onError);
      website.once('exit', onExit);
      website.on('message', onMessage);
    });
    if (!Number.isInteger(ready.port) || ready.port < 1 || ready.port > 65535)
      throw new Error('Website runtime sent an invalid ready port.');
    websiteOrigin = `http://127.0.0.1:${ready.port}`;
    const response = await fetch(`${url}/mouse`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`SSR mouse page returned ${response.status}`);
    await response.text();
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function startBrowser() {
  const profileDir = await mkdtemp(join(tmpdir(), 'driverless-e2e-chrome-'));
  const chrome = await findChrome();
  const { child, endpoint } = await launchChrome({
    chrome,
    args: chromeArgs(profileDir, ['--window-size=1280,1000'])
  });
  let cdp;
  try {
    cdp = await CDP.connect(endpoint);
  } catch (error) {
    await stopChrome(child);
    throw error;
  }
  return {
    cdp,
    async close() {
      try {
        await cdp.call('Browser.close');
      } catch {
        /* already gone */
      }
      cdp.close();
      await stopChrome(child);
      await rm(profileDir, { recursive: true, force: true, maxRetries: 5 });
    }
  };
}

// Starts the app and Chrome for the test file that calls this, before its
// first test, and stops them after its last one. Returns { app, browser },
// filled in once they have started, to hand on as it is:
// connectScyrox(t, setup) or openMousePage(t, { ...setup, deviceScript }).
export function startAppAndBrowser() {
  const setup = {};
  let starting;
  before(
    () => {
      starting = (async () => {
        setup.app = await startApp();
        setup.browser = await startBrowser();
      })();
      return starting;
    },
    { timeout: 120000 }
  ); // production SSR build plus a cold Chrome start on a CI runner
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
const seed = JSON.parse(await readFile(join(root, 'shared/demo/scyrox-seed.json'), 'utf8'));
const deviceSource = await readFile(
  join(root, 'scripts/research/virtual-hid/scyrox-buttons-device.mjs'),
  'utf8'
);
export function virtualScyroxScript(seedChanges = {}, { productName } = {}) {
  const script = renderScyroxVirtualHook(deviceSource, { ...seed, ...seedChanges });
  return productName
    ? `${script}\nwindow.DriverlessVirtualHid.device.productName = ${JSON.stringify(productName)};\n`
    : script;
}

// Page expressions. Each one is a string of JavaScript source, not a value:
// a test puts it inside a larger expression and hands that to
// page.evaluate(), page.waitFor() or page.click(), which run it in the page.

// The live connection status under the connection steps, such as "Settings ready".
export const status = `document.querySelector('.connection-status')?.textContent`;
// Every options object the page passed to navigator.hid.requestDevice(), in order.
export const requestDeviceCalls = 'window.__requestDeviceCalls';
// The visible text of the page's main area, without the site header.
export const mainText = `document.querySelector('main').innerText`;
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

// Records the options of every requestDevice() call in window.__requestDeviceCalls.
// Installed after the device script, so it wraps whatever navigator.hid is.
const recordRequestDevice = `(() => {
  const hid = navigator.hid;
  window.__requestDeviceCalls = [];
  if (!hid) return;
  const requestDevice = hid.requestDevice.bind(hid);
  hid.requestDevice = options => { window.__requestDeviceCalls.push(JSON.parse(JSON.stringify(options ?? null))); return requestDevice(options); };
})();`;

// A second HID interface of the same device, listed first: an input-only mouse
// collection, the way receivers list theirs before the vendor configuration
// interface. Chooser results and restored devices both include it. No driver
// accepts it; opening it works, but it answers no reports.
export const extraInterfaceScript = `(() => {
  const hid = navigator.hid, real = window.DriverlessVirtualHid.device;
  const extra = Object.assign(new EventTarget(), {
    vendorId: real.vendorId, productId: real.productId, productName: real.productName, opened: false,
    collections: [{ usagePage: 0x0001, usage: 0x0002, children: [], inputReports: [{ reportId: 1, items: [{ reportSize: 8, reportCount: 7 }] }], outputReports: [], featureReports: [] }],
    async open() { this.opened = true; }, async close() { this.opened = false; },
    async sendReport() { throw new Error('Input-only interface.'); },
  });
  window.DriverlessExtraInterface = extra;
  const withExtra = call => async options => { const list = await call(options); return list.length ? [extra, ...list] : list; };
  hid.requestDevice = withExtra(hid.requestDevice.bind(hid));
  hid.getDevices = withExtra(hid.getDevices.bind(hid));
})();`;

// Takes WebHID away, as on a phone or in Safari and Firefox.
export const noWebHidScript = `Object.defineProperty(navigator, 'hid', { configurable: true, value: undefined });`;

// A complete catalog response with the given records, the shape the Device
// support tab and the result card load from /api/v1/compatibility.
export function catalogFixture(records) {
  return {
    devices: records,
    stats: { devices: records.length, sources: 0, upstreamVerified: 0 },
    pagination: { offset: 0, limit: 200, total: records.length, hasMore: false }
  };
}

// Opens /mouse in a fresh browser context (its own storage and permissions),
// in English unless `locale` is 'zh', with `deviceScript` and then `scripts`
// installed before the app starts. With `catalog`, requests to
// /api/v1/compatibility are answered with it; otherwise they reach the website
// server, which has no API. The page closes after the test; a failed test
// leaves a screenshot and the page text in outputs/e2e/.
export async function openMousePage(
  t,
  { browser, app, deviceScript, scripts = [], locale = 'en', catalog, viewport, ready = 'connect' }
) {
  const { cdp } = browser;
  const { browserContextId } = await cdp.call('Target.createBrowserContext');
  const { targetId } = await cdp.call('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.call('Target.attachToTarget', { targetId, flatten: true });
  const page = new MousePage(cdp, sessionId);
  t.after(async () => {
    if (!t.passed)
      await page
        .saveFailure(t.name)
        .catch(error => console.error('Could not save the failure screenshot:', error));
    await cdp.call('Target.disposeBrowserContext', { browserContextId });
  });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Network.enable');
  if (viewport) await page.setViewport(viewport);
  // The app's language, and matching number formatting ("1,000 Hz") whatever the machine's locale.
  await page.send('Emulation.setLocaleOverride', { locale: locale === 'zh' ? 'zh-CN' : 'en-US' });
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('driverless-language', ${JSON.stringify(locale)});`
  });
  for (const source of [deviceScript, ...scripts, recordRequestDevice].filter(Boolean))
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source });
  if (catalog) {
    const body = Buffer.from(JSON.stringify(catalog)).toString('base64');
    const stop = browser.cdp.onEvent(event => {
      if (event.sessionId !== sessionId || event.method !== 'Fetch.requestPaused') return;
      page
        .send('Fetch.fulfillRequest', {
          requestId: event.params.requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body
        })
        .catch(() => {});
    });
    t.after(stop);
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/compatibility*' }] });
  }
  await page.send('Page.navigate', { url: `${app.url}/mouse` });
  if (ready === 'connect') {
    const label = locale === 'zh' ? '连接鼠标' : 'Connect mouse';
    await page.waitFor(`${button(label)}?.disabled === false`, `the /mouse page to offer "${label}"`);
  } else await page.waitFor(ready, 'the /mouse page to be ready');
  // The Geist font swaps in when it loads (font-display: swap) and can rewrap
  // text above a button between finding it and clicking it.
  await page.evaluate('document.fonts.ready.then(() => true)');
  return page;
}

// Opens /mouse with the virtual Scyrox device, clicks Connect mouse and waits
// until the page has read the settings. The status badge is recorded from
// before the click, so statusHistory() has every phase of the connection.
export async function connectScyrox(t, { browser, app, deviceScript = virtualScyroxScript(), ...options }) {
  const page = await openMousePage(t, { browser, app, deviceScript, ...options });
  const zh = options.locale === 'zh';
  await page.recordStatus();
  await page.click(button(zh ? '连接鼠标' : 'Connect mouse'));
  await page.waitFor(
    `${status} === ${JSON.stringify(zh ? '设置读取成功' : 'Settings ready')}`,
    'the settings to be read'
  );
  return page;
}

class MousePage {
  clickSequence = 0;

  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
  }

  send(method, params = {}) {
    return this.cdp.call(method, params, this.sessionId);
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (result.exceptionDetails)
      throw new Error(
        `Page error: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`
      );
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
      try {
        value = await this.evaluate(
          `(() => { const value = ${expression}; return value instanceof Node || value; })()`
        );
      } catch (error) {
        throw new Error(`Failed while waiting for ${description}: ${error.message}`, { cause: error });
      }
      if (value) return value;
      if (Date.now() > deadline)
        throw new Error(`Timed out after ${timeoutMs} ms waiting for ${description}`);
      await delay(20);
    }
  }

  // A real mouse click at the element's centre. Fails if the element is
  // missing, disabled, or covered by something else.
  async click(expression) {
    const click = ++this.clickSequence;
    const point = await this.evaluate(`(() => {
      const el = ${expression};
      if (!el) throw new Error('Nothing to click');
      if (el.disabled) throw new Error('Cannot click a disabled element: ' + el.outerHTML.slice(0, 200));
      el.scrollIntoView({ block: 'center' });
      const box = el.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) throw new Error('Element is covered: ' + el.outerHTML.slice(0, 200));
      return { x, y };
    })()`);
    let phase = 'mousePressed';
    try {
      await this.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        button: 'left',
        clickCount: 1,
        ...point
      });
      phase = 'mouseReleased';
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        button: 'left',
        clickCount: 1,
        ...point
      });
    } catch (error) {
      try {
        console.error(`Mouse click ${click} failed during ${phase}`);
      } catch {
        // Keep the original dispatch failure if diagnostic output fails.
      }
      throw error;
    }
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
  statusHistory() {
    return this.evaluate('window.__statusHistory');
  }

  // Emulates a window of this size: { width, height, mobile }.
  setViewport({ width, height, mobile = width < 700 }) {
    return this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  }

  // How far the page is wider than its window, in CSS pixels. 0 means no horizontal scrolling.
  overflow() {
    return this.evaluate('Math.max(0, document.documentElement.scrollWidth - window.innerWidth)');
  }

  // Saves a PNG of the whole page. From the top: a full-page capture of a
  // scrolled page draws fixed elements at their scrolled position, so the
  // skip link, parked just above the window, would show up in the picture.
  async screenshot(path) {
    await this.evaluate('window.scrollTo(0, 0)');
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true
    });
    await writeFile(path, Buffer.from(data, 'base64'));
  }

  // The URL of every request the page has made so far.
  requests() {
    return this.cdp.events
      .filter(event => event.sessionId === this.sessionId && event.method === 'Network.requestWillBeSent')
      .map(event => event.params.request.url);
  }

  // Uncaught exceptions the page has thrown so far.
  exceptions() {
    return this.cdp.events
      .filter(event => event.sessionId === this.sessionId && event.method === 'Runtime.exceptionThrown')
      .map(
        event => event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text
      );
  }

  async saveFailure(name) {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    await mkdir(failureDir, { recursive: true });
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true
    });
    await writeFile(join(failureDir, `${slug}.png`), Buffer.from(data, 'base64'));
    await writeFile(join(failureDir, `${slug}.txt`), await this.evaluate('document.body.innerText'));
    console.error(`Saved outputs/e2e/${slug}.png and .txt`);
  }
}
