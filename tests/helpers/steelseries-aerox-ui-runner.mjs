import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const run = process.argv[2] ?? '01';
if (!/^\d{2}$/.test(run)) throw new Error('Use a two-digit run id.');
const root = fileURLToPath(new URL('../../', import.meta.url));
const relativeOut = 'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries';
const out = new URL(`../../${relativeOut}/`, import.meta.url);
const file = name => new URL(name, out);
const profile = fileURLToPath(file(`chrome-profile-${run}`));
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const steps = [],
  events = [];
let server, browser, socket, browserDone;
const start = new Date().toISOString();
const inputPaths = [
  'package-lock.json',
  'components/mouse-controls/hardware-controls.tsx',
  'components/mouse-controls/hardware-settings.tsx',
  'components/mouse-controls/setting-draft-ui.tsx',
  'lib/protocols/hardware-commands.ts',
  'lib/protocols/control-actions.ts',
  'lib/protocols/setting-drafts.ts',
  'lib/protocols/steelseries-aerox-codec.ts',
  'lib/protocols/steelseries-aerox-session.ts',
  'lib/protocols/steelseries-aerox-reactive.ts',
  'tests/helpers/hardware-controls-props.ts',
  'tests/helpers/steelseries-aerox-device.mjs',
  'tests/helpers/steelseries-aerox-ui-runner.mjs',
  'tests/fixtures/steelseries-aerox-ui.html',
  'tests/fixtures/steelseries-aerox-ui.tsx'
];
const inputs = inputPaths.map(path => ({
  path,
  sha256: createHash('sha256')
    .update(readFileSync(new URL(`../../${path}`, import.meta.url)))
    .digest('hex')
}));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, milliseconds = 20000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await sleep(50);
  }
  throw new Error(`UI wait expired: ${label}`);
}
function log(name, details) {
  steps.push({ name, at: new Date().toISOString(), ...details });
  console.log(`PASS ${name}`);
}
let sequence = 0;
const pending = new Map();
async function cdp(method, params = {}) {
  const id = ++sequence;
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timed out: ${method}`));
    }, 10000);
    pending.set(id, {
      resolve: value => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: error => {
        clearTimeout(timer);
        reject(error);
      }
    });
  });
  socket.send(JSON.stringify({ id, method, params }));
  return result;
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
const snapshot = () => evaluate('window.steelseriesUI.snapshot()');
const mutatingFrames = state =>
  state.sent.filter(frame => [0x2d, 0x2b, 0x23, 0x2a, 0x26, 0x11].includes(frame[0]));
function assertMutationDelta(previous, next, commands) {
  assert.deepEqual(
    mutatingFrames(next)
      .slice(mutatingFrames(previous).length)
      .map(frame => frame[0]),
    commands
  );
}
const brightnessSection = `document.querySelector('input[aria-label="亮度（%）"]').closest('section')`;
const brightnessUI = () =>
  evaluate(`(()=>{const section=${brightnessSection};const buttons=[...section.querySelectorAll('button')];return{
    value:section.querySelector('input[aria-label="亮度（%）"]').value,
    disabled:section.querySelector('input[aria-label="亮度（%）"]').disabled,
    saveDisabled:buttons.find(button=>button.textContent.trim()==='保存').disabled,
    retained:buttons.some(button=>button.textContent.trim()==='取消修改'),
    conflict:section.textContent.includes('配置已改变，草稿已保留')
  };})()`);
const visibleButtons = () =>
  evaluate(
    `[...document.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(e=>({text:e.textContent.trim(),label:e.getAttribute('aria-label'),disabled:e.disabled}))`
  );
async function button(label, scope = 'document') {
  const expression = `[...(${scope}).querySelectorAll('button')].find(e=>e.getClientRects().length&&(e.textContent.trim()===${JSON.stringify(label)}||e.getAttribute('aria-label')===${JSON.stringify(label)}))`;
  return expression;
}
async function click(expression) {
  const point = await evaluate(
    `(()=>{const e=${expression};if(!e||e.disabled)throw Error('UI target missing or disabled');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`
  );
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
async function clickButton(label, scope = 'document') {
  await click(await button(label, scope));
}
async function fill(label, value) {
  const expression = `document.querySelector('input[aria-label=${JSON.stringify(label)}]')`;
  await click(expression);
  await cdp('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'a',
    code: 'KeyA',
    modifiers: 4,
    windowsVirtualKeyCode: 65,
    commands: ['selectAll']
  });
  await cdp('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'a',
    code: 'KeyA',
    modifiers: 4,
    windowsVirtualKeyCode: 65
  });
  await cdp('Input.insertText', { text: String(value) });
  await until(() => evaluate(`${expression}.value===${JSON.stringify(String(value))}`), 'input value');
}
async function actionDone(previous) {
  await until(async () => {
    const s = await snapshot();
    if (s.error) throw new Error(s.error);
    return s.successes > previous && !s.busy;
  }, 'readback-driven UI completion');
  return snapshot();
}
async function screenshot(name) {
  const result = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(file(name), Buffer.from(result.data, 'base64'), { flag: 'wx' });
}
const browserArgs = [
  '--headless=new',
  '--disable-updater-scheduler',
  '--disable-crashpad-for-testing',
  '--password-store=basic',
  '--use-mock-keychain',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-extensions',
  '--disable-default-apps',
  '--disable-crash-reporter',
  '--disable-features=MediaRouter,OptimizationHints',
  '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--window-size=1280,1100',
  'about:blank'
];
const record = {
  run,
  command: [process.execPath, ...process.argv.slice(1)],
  start,
  inputs,
  input_scope:
    'Explicit fixture, exercised UI/command sources and dependency lock; not a complete transitive source manifest.',
  browser: { executable: chrome, args: browserArgs },
  scope:
    'Real Chrome DOM and shared UI interactions with a synthetic Aerox transport. No physical HID or globally registered adapter.',
  steps,
  events,
  exit_code: null
};
try {
  mkdirSync(out, { recursive: true });
  mkdirSync(profile);
  server = await createServer({
    root,
    configFile: false,
    appType: 'mpa',
    envDir: false,
    publicDir: false,
    css: { postcss: { plugins: [] }, preprocessorMaxWorkers: 0 },
    cacheDir: fileURLToPath(file(`vite-ui-cache-${run}`)),
    resolve: { alias: { '@': root } },
    oxc: { jsx: { runtime: 'automatic' } },
    optimizeDeps: {
      noDiscovery: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react'
      ]
    },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }
  });
  await server.listen();
  const address = server.httpServer.address();
  const url = `http://127.0.0.1:${address.port}/tests/fixtures/steelseries-aerox-ui.html`;
  record.url = url;
  browser = spawn(chrome, browserArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  browserDone = new Promise(resolve => {
    browser.once('exit', (code, signal) => {
      record.browser.exit = { code, signal };
      resolve();
    });
    browser.once('error', error => {
      record.browser.error = error.message;
      resolve();
    });
  });
  browser.stdout.on('data', chunk => events.push({ type: 'chrome-stdout', text: String(chunk) }));
  browser.stderr.on('data', chunk => events.push({ type: 'chrome-stderr', text: String(chunk) }));
  const portFile = `${profile}/DevToolsActivePort`;
  await until(() => {
    if (record.browser.error || record.browser.exit)
      throw new Error('Chrome exited before its debugging endpoint was ready.');
    return existsSync(portFile);
  }, 'isolated Chrome endpoint');
  const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = tabs.find(tab => tab.type === 'page');
  assert.ok(page?.webSocketDebuggerUrl, 'Isolated page is available');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const item = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) item?.reject(new Error(JSON.stringify(message.error)));
      else item?.resolve(message.result);
    } else if (
      ['Runtime.exceptionThrown', 'Runtime.consoleAPICalled', 'Log.entryAdded'].includes(message.method)
    )
      events.push(message);
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Page.navigate', { url });
  await until(
    () => evaluate('!!window.steelseriesUI?.snapshot().ready && !!window.steelseriesUI.snapshot().state'),
    'actual UI initial read'
  );
  let state = await snapshot();
  assert.equal(state.state.dpi.current, 800);
  assert.equal(state.saveCalls, 0);
  assert.deepEqual(mutatingFrames(state), []);
  log('initial actual shared controls rendered without writes', { state });
  await fill('档位 2 X', 850);
  await until(
    async () => (await visibleButtons()).find(row => row.text === '保存全部')?.disabled === true,
    'invalid DPI locks Save all'
  );
  assert.equal((await snapshot()).saveCalls, 0);
  assert.deepEqual(mutatingFrames(await snapshot()), []);
  log('invalid DPI draft disables Save all with zero writes');
  await fill('档位 2 X', 1600);
  await until(
    async () => (await visibleButtons()).find(row => row.text === '保存全部')?.disabled === false,
    'valid DPI enables Save all'
  );
  await clickButton('保存全部');
  let previous = state;
  state = await actionDone(state.successes);
  assert.equal(state.state.dpi.current, 1600);
  assert.deepEqual(state.raw.table.codes, [8, 36, 36, 245, 0]);
  assertMutationDelta(previous, state, [0x2d, 0x11]);
  log('actual DPI edit click invokes 2D, independent reads and SAVE 11', { state });
  await clickButton('添加档位');
  await fill('档位 4 X', 3200);
  await clickButton('保存全部');
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, [0x2d, 0x11]);
  assert.equal(state.raw.table.count, 4);
  assert.equal(state.raw.table.active, 1);
  log('actual Add stage and Save all preserve active selector', { state });
  const removed = state.raw.table.codes[3];
  await clickButton('删除档位 4');
  await clickButton('保存全部');
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, [0x2d, 0x11]);
  assert.equal(state.raw.table.count, 3);
  assert.equal(state.raw.table.codes[3], removed);
  log('actual Remove stage preserves dormant encoded value', { state });
  await screenshot(`AEROX_UI_PERFORMANCE_RUN${run}.png`);
  record.performanceButtons = await visibleButtons();
  const pollButton = record.performanceButtons.find(row => row.text === '500 Hz' || row.text === '500');
  assert.ok(pollButton, '500 Hz polling button is present');
  await clickButton(pollButton.text);
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, [0x2b, 0x11]);
  assert.equal(state.state.pollingRate.current, 500);
  assert.equal(state.raw.pollingCode, 2);
  log('actual polling selection uses shared scalar dispatch and 2B', { state });
  await clickButton('灯光');
  await fill('亮度（%）', 25);
  assert.deepEqual(mutatingFrames(await snapshot()), mutatingFrames(state));
  await clickButton('保存', brightnessSection);
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, [0x23, 0x11]);
  assert.equal(state.raw.brightness, 25);
  assert.equal(state.state.dpi.current, 1600);
  assert.equal(state.raw.pollingCode, 2);
  assert.deepEqual(
    await brightnessUI(),
    {
      value: '25',
      disabled: false,
      saveDisabled: true,
      retained: false,
      conflict: false
    },
    'accepted brightness completion immediately clears the rendered draft'
  );
  log('actual brightness group Save uses 23 and preserves DPI and polling', { state });
  await screenshot(`AEROX_UI_LIGHTING_RUN${run}.png`);
  await fill('亮度（%）', 50);
  assert.deepEqual(
    await brightnessUI(),
    {
      value: '50',
      disabled: false,
      saveDisabled: false,
      retained: true,
      conflict: false
    },
    'the next grouped edit remains writable'
  );
  assert.deepEqual(mutatingFrames(await snapshot()), mutatingFrames(state));
  await evaluate('window.steelseriesUI.ignoreNextSettings([0x23])');
  await clickButton('保存', brightnessSection);
  await until(async () => {
    const next = await snapshot();
    return next.stale && !next.busy && !!next.error;
  }, 'ignored brightness SET rejects after independent readback');
  previous = state;
  state = await snapshot();
  assertMutationDelta(previous, state, [0x23]);
  assert.equal(state.successes, previous.successes);
  assert.equal(state.saveCalls, previous.saveCalls);
  assert.equal(state.raw.brightness, 25);
  assert.equal(
    state.state.settingGroups.find(group => group.fields.some(field => field.key === 'brightness')).fields[0]
      .current,
    25
  );
  assert.deepEqual(await brightnessUI(), {
    value: '50',
    disabled: true,
    saveDisabled: true,
    retained: true,
    conflict: false
  });
  log('ignored brightness SET cannot complete or SAVE; submitted draft stays locked', { state });
  await evaluate('window.steelseriesUI.ignoreNextSettings([]);window.steelseriesUI.read()');
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, []);
  assert.equal(state.saveCalls, previous.saveCalls);
  assert.deepEqual(await brightnessUI(), {
    value: '50',
    disabled: false,
    saveDisabled: false,
    retained: true,
    conflict: false
  });
  await clickButton('取消修改', brightnessSection);
  assert.deepEqual(await brightnessUI(), {
    value: '25',
    disabled: false,
    saveDisabled: true,
    retained: false,
    conflict: false
  });
  assert.deepEqual(mutatingFrames(await snapshot()), mutatingFrames(state));
  log('explicit read recovers without replay or draft loss; discard sends no write', { state });
  const writes = state.saveCalls;
  await evaluate('window.steelseriesUI.setBusy(true)');
  await until(
    () => evaluate(`document.querySelector('input[aria-label="亮度（%）"]').disabled`),
    'busy control locking'
  );
  await evaluate('window.steelseriesUI.setBusy(false);window.steelseriesUI.setStale(true)');
  await until(
    () => evaluate(`document.querySelector('input[aria-label="亮度（%）"]').disabled`),
    'stale control locking'
  );
  assert.equal((await snapshot()).saveCalls, writes);
  assert.deepEqual(mutatingFrames(await snapshot()), mutatingFrames(state));
  await evaluate('window.steelseriesUI.setStale(false)');
  log('actual busy and stale controls lock without additional writes');
  await evaluate('window.steelseriesUI.setOptionalValues(9,101);window.steelseriesUI.read()');
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, []);
  assert.equal(state.state.pollingRate, undefined);
  assert.deepEqual(
    state.state.settingGroups.map(group => group.id),
    ['steelseries-aerox3-reactive']
  );
  assert.equal(
    state.state.settingGroups.some(group => group.fields.some(field => field.key === 'brightness')),
    false
  );
  assert.deepEqual(state.raw.reactive, previous.raw.reactive);
  assert.deepEqual(
    state.state.featureIssues.map(issue => issue.feature),
    ['polling-rate', 'lighting']
  );
  assert.equal(state.state.dpi.current, 1600);
  await until(
    () => evaluate(`!document.querySelector('input[aria-label="亮度（%）"]')`),
    'unavailable brightness hidden'
  );
  assert.equal(await evaluate(`!!document.querySelector('input[aria-label="原生颜色分量 1"]')`), true);
  log('local optional-domain failures remove only affected controls', { state });
  await evaluate('window.steelseriesUI.setOptionalValues(2,25);window.steelseriesUI.read()');
  previous = state;
  state = await actionDone(state.successes);
  assertMutationDelta(previous, state, []);
  await until(
    () => evaluate(`!!document.querySelector('input[aria-label="亮度（%）"]')`),
    'brightness recovered'
  );
  assert.equal(state.state.pollingRate.current, 500);
  assert.deepEqual(await brightnessUI(), {
    value: '25',
    disabled: false,
    saveDisabled: true,
    retained: false,
    conflict: false
  });
  assert.equal(state.state.featureIssues.length, 0);
  assert.equal(events.filter(event => event.method === 'Runtime.exceptionThrown').length, 0);
  log('fresh read restores optional controls without page or session replacement', { state });
  record.final = state;
  record.exit_code = 0;
} catch (error) {
  record.exit_code = 1;
  record.error = error.stack ?? String(error);
  console.error(record.error);
  if (socket?.readyState === WebSocket.OPEN) {
    try {
      record.failureDOM = await evaluate('document.body.innerText');
      record.failureButtons = await visibleButtons();
      record.failureSnapshot = await snapshot();
      await screenshot(`AEROX_UI_FAILURE_RUN${run}.png`);
    } catch (error) {
      record.failureCaptureError = String(error);
    }
  }
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    try {
      await evaluate('window.steelseriesUI?.disconnect()');
    } catch {}
    socket.close();
  }
  if (browser && browser.exitCode === null && !record.browser.error) {
    browser.kill('SIGTERM');
    await Promise.race([browserDone, sleep(3000)]);
    if (browser.exitCode === null && !record.browser.exit) {
      browser.kill('SIGKILL');
      await browserDone;
    }
  }
  await server?.close();
  record.end = new Date().toISOString();
  writeFileSync(file(`AEROX_UI_RUN${run}.json`), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  console.log(
    JSON.stringify({
      exit_code: record.exit_code,
      steps_passed: steps.length,
      log: `${relativeOut}/AEROX_UI_RUN${run}.json`,
      error: record.error ?? null
    })
  );
  process.exitCode = record.exit_code;
}
