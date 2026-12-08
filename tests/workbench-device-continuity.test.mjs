// Real Workbench, DevicePanel, HardwareSession and controls in jsdom, with fake
// HID sessions. This proves component lifecycle, click paths and DOM text. It is
// not a real-browser run and says nothing about how device firmware responds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  absWorkingDir: root, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.css': 'empty' },
  stdin: { sourcefile: 'workbench-continuity-test.tsx', resolveDir: root, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {Workbench} from './components/workbench';
    const root=createRoot(document.getElementById('root'));
    window.workbenchTest={act:React.act,render:()=>root.render(<Workbench/>),unmount:()=>root.unmount()};
  ` },
  plugins: [{ name: 'continuity-boundary', setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/(?:hid(?:-client)?|api-client|download-json)$/ }, () => ({ path: 'hid', namespace: 'fake' }));
    builder.onResolve({ filter: /^@\/components\/panel\/device-research$/ }, () => ({ path: 'research', namespace: 'fake' }));
    builder.onResolve({ filter: /^@\/components\/compatibility-catalog$/ }, () => ({ path: 'catalog', namespace: 'fake' }));
    builder.onResolve({ filter: /^@\/lib\/catalog-connection$/ }, () => ({ path: 'catalog-connection', namespace: 'fake' }));
    builder.onLoad({ filter: /.*/, namespace: 'fake' }, args => ({ resolveDir: root, loader: 'tsx', contents: {
      // The interface picker calls the real DevicePanel onSelectDevice, like the research panel's select.
      research: `export const DeviceResearch=({devices,selected,onSelectDevice})=><select className="fake-interface" aria-label="fake interface" value={selected} onChange={event=>onSelectDevice(Number(event.target.value))}>{devices.map((device,i)=><option key={i} value={i}>{device.productName} {i}</option>)}</select>;`,
      catalog: `export const CompatibilityCatalog=({onConnect})=><button type="button" className="fake-catalog-connect" onClick={()=>onConnect({name:'Catalog mouse',vendorId:0x1209,productIds:[0x8001]})}>Connect catalog mouse</button>;`,
      'catalog-connection': `export class CatalogDeviceMismatchError extends Error {}
        export const requestCatalogDevices=async(hid,target)=>({devices:await hid.requestDevice({filters:[]}),identificationOnly:false});`,
      hid: `
        export const getHid=()=>window.fakeHid.hid;
        export const snapshotDevice=device=>({vendorId:device.vendorId,productId:device.productId,productName:device.productName,collections:[]});
        export const matchRuntimeAdapter=device=>({adapterId:'fixture',model:device.productName,connection:'wired',writeMode:'experimental-device',evidence:[]});
        export const prepareMouseChooserSelection=devices=>devices;
        export const loadMouseSessionFactory=async(device,options)=>(selected)=>createMouseSession(selected,options);
      export const createMouseSession=device=>window.fakeHid.create(device);
        export const api=async()=>{throw new Error('Unexpected API request');};
        export const downloadJson=()=>{};`,
    }[args.path] }));
    builder.onResolve({ filter: /^@\// }, args => builder.resolve(`./${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }));
  } }],
});
const script = bundle.outputFiles[0].text;

function deferred() { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const mouse = name => ({ vendorId: 0x1209, productId: 0x8001, productName: name, collections: [] });

async function fixture({ authorized = [] } = {}) {
  const virtualConsole = new VirtualConsole(), errors = [], sessions = [], chooser = [];
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM('<!doctype html><html><body><main id="root"></main></body></html>', { url: 'https://mouse.test/app', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const window = dom.window;
  Object.assign(window, { TextEncoder, TextDecoder, structuredClone, isSecureContext: true, IS_REACT_ACT_ENVIRONMENT: true, scrollTo() {} });
  window.MessageChannel = class { port1 = { onmessage: null }; port2 = { postMessage: () => window.setTimeout(() => this.port1.onmessage?.(), 0) }; };
  window.localStorage.setItem('driverless-language', 'zh');
  const hid = new window.EventTarget();
  hid.getDevices = async () => authorized;
  hid.requestDevice = () => { const pending = deferred(); chooser.push(pending); return pending.promise; };
  window.fakeHid = { hid, create(device) {
    const state = { adapterId: 'fixture', model: device.productName, protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device',
      dpi: { current: 800, min: 100, max: 26000, step: 100 }, pollingRate: { current: 1000, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 1000, dpiX: 800, dpiY: 800 } };
    const session = new (class extends window.EventTarget {
      device = device; connects = 0; reads = 0; cancels = 0; closes = 0; writes = []; writeResult = null;
      async connect() { this.connects++; return structuredClone(state); }
      async read() { this.reads++; return structuredClone(state); }
      async setPollingRate(value) { this.writes.push(value); if (this.writeResult) { const pending = this.writeResult; this.writeResult = null; return pending.promise; } state.pollingRate.current = value; state.telemetry.pollingRateHz = value; return structuredClone(state); }
      /** A protocol session that ends itself dispatches 'disconnect' before rejecting. */
      end(error) { this.dispatchEvent(new window.CustomEvent('disconnect', { detail: error })); }
      cancel() { this.cancels++; }
      async disconnect() { this.closes++; }
    })();
    sessions.push(session); return session;
  } };
  window.eval(script);
  const act = async action => window.workbenchTest.act(async () => { await action?.(); });
  const tick = () => act(() => new Promise(resolve => window.setTimeout(resolve, 5)));
  await act(() => window.workbenchTest.render());
  const visible = element => !element.closest('[hidden]');
  const buttons = () => [...window.document.querySelectorAll('button')].filter(visible);
  const button = label => buttons().find(element => element.getAttribute('aria-label') === label || element.textContent.trim() === label);
  const click = async label => { const element = button(label); assert.ok(element, `button ${label}`); assert.equal(element.disabled, false, `button ${label} enabled`); await act(() => element.click()); await tick(); };
  const select = async (index, devices) => { await act(() => chooser[index].resolve(devices)); await tick(); };
  const cancelChooser = async index => { await act(() => chooser[index].reject(Object.assign(new window.Error('Cancelled'), { name: 'NotFoundError' }))); await tick(); };
  const unplug = device => act(() => { const event = new window.Event('disconnect'); Object.defineProperty(event, 'device', { value: device }); hid.dispatchEvent(event); });
  const visibleText = () => { const clone = window.document.body.cloneNode(true); clone.querySelectorAll('[hidden]').forEach(node => node.remove()); return clone.textContent; };
  const pressedRate = () => window.document.querySelector('[role=group][aria-label="回报率"]')?.querySelector('[aria-pressed=true]')?.textContent;
  const unloadBlocked = () => { const event = new window.Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
  const switcher = () => [...window.document.querySelectorAll('.device-switcher__item')].map(item => ({ label: item.querySelector('.device-switcher__name').textContent, status: item.querySelector('.device-switcher__status').textContent, current: item.getAttribute('aria-current') === 'true', item }));
  const dpiInput = () => [...window.document.querySelectorAll('[data-hardware-controls] input')].filter(visible).find(input => /DPI/.test(input.getAttribute('aria-label') ?? ''));
  const typeInto = async (input, value) => act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  const navigate = {
    'support-link': () => act(() => window.document.querySelector('.panel-shell__catalog-link').click()),
    'cmd-k': () => act(() => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))),
  };
  const pickInterface = async index => {
    const find = () => [...window.document.querySelectorAll('select.fake-interface')].find(visible);
    // The research tools live under the "Other settings" tab, as in the real panel.
    if (!find()) { const tab = buttons().find(element => element.textContent.trim() === '其他设置'); assert.ok(tab, 'other settings tab'); await act(() => tab.click()); await tick(); }
    const select = find();
    assert.ok(select, 'interface picker');
    await act(() => { select.value = String(index); select.dispatchEvent(new window.Event('change', { bubbles: true })); });
    await tick();
  };
  const returnToDevice = async () => { await act(() => window.document.querySelector('.site-header a[href="/app"]').click()); await tick(); };
  return { window, sessions, chooser, act, tick, click, select, cancelChooser, pickInterface, unplug, visibleText, pressedRate, unloadBlocked, switcher, dpiInput, typeInto, navigate, returnToDevice,
    async close() { await act(() => window.workbenchTest.unmount()); dom.window.close(); assert.equal(errors.length, 0, errors.map(String).join('\n')); } };
}

const LATE = { resolve: 'resolve', reject: 'reject' };

for (const entry of ['support-link', 'cmd-k']) for (const late of Object.values(LATE)) {
  test(`a write survives navigation by ${entry} and its ${late === 'resolve' ? 'success' : 'failure'} is shown on return`, async () => {
    const f = await fixture(), first = mouse('Navigation mouse');
    try {
      await f.click('连接鼠标'); await f.select(0, [first]);
      const pending = deferred(); f.sessions[0].writeResult = pending;
      await f.click('500 Hz');
      await f.navigate[entry](); await f.tick();
      assert.equal(f.window.location.hash, '#catalog');
      assert.equal(f.sessions[0].cancels, 0, 'navigation does not cancel'); assert.equal(f.sessions[0].closes, 0, 'navigation does not close');
      if (late === 'resolve') await f.act(() => pending.resolve({ ...structuredClone({ adapterId: 'fixture', model: 'Navigation mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device' }), dpi: { current: 800, min: 100, max: 26000, step: 100 }, pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500, dpiX: 800, dpiY: 800 } }));
      else await f.act(() => pending.reject(new f.window.Error('Readback did not match.')));
      await f.tick();
      assert.equal(f.unloadBlocked(), false, 'nothing in flight after the write settled');
      await f.returnToDevice();
      assert.equal(f.sessions.length, 1, 'returning reuses the same session');
      const banner = f.window.document.querySelector('.hs-away-result');
      assert.ok(banner, 'the result that settled while away is shown');
      if (late === 'resolve') {
        assert.equal(banner.textContent.includes('你离开设备页时，回报率 500 已写入。'), true);
        assert.match(f.pressedRate(), /500 Hz/);
      } else {
        assert.equal(banner.textContent.includes('你离开设备页时，回报率 500 未完成'), true);
        assert.match(f.visibleText(), /设置操作未完成，请重新读取设备确认当前值/);
        await f.click('重新读取');
        assert.equal(f.sessions.length, 1, 'a failure that did not end the session keeps it'); assert.equal(f.sessions[0].reads, 1);
      }
      await f.click('知道了');
      assert.equal(f.window.document.querySelector('.hs-away-result'), null);
    } finally { await f.close(); }
  });
}

for (const late of Object.values(LATE)) test(`a write survives a cancelled catalog connect and its ${late === 'resolve' ? 'success' : 'failure'} is shown`, async () => {
  const f = await fixture(), first = mouse('Catalog origin mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]);
    const pending = deferred(); f.sessions[0].writeResult = pending;
    await f.click('500 Hz');
    await f.navigate['support-link'](); await f.tick();
    await f.click('Connect catalog mouse');
    assert.equal(f.chooser.length, 2); assert.equal(f.sessions[0].cancels, 0);
    if (late === 'resolve') await f.act(() => pending.resolve({ adapterId: 'fixture', model: 'Catalog origin mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', dpi: { current: 800, min: 100, max: 26000, step: 100 }, pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    else await f.act(() => pending.reject(new f.window.Error('Late failure')));
    await f.cancelChooser(1);
    assert.match(f.visibleText(), /已取消选择，当前设备资料和目录筛选已保留/);
    assert.ok(f.window.document.querySelector('.hs-away-result'), 'the previous device and its result are shown again');
    assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].connects, 1, 'returning does not re-read the previous device');
  } finally { await f.close(); }
});

test('connecting another device while a write runs does not cancel it', async () => {
  const f = await fixture(), first = mouse('First');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]);
    const pending = deferred(); f.sessions[0].writeResult = pending;
    await f.click('500 Hz');
    await f.click('连接其他设备');
    await f.act(() => pending.resolve({ adapterId: 'fixture', model: 'First', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', dpi: { current: 800, min: 100, max: 26000, step: 100 }, pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    await f.tick();
    assert.match(f.pressedRate(), /500 Hz/, 'the result is visible in place'); assert.equal(f.window.document.querySelector('.hs-away-result'), null, 'it settled while visible');
    await f.cancelChooser(1);
    assert.equal(f.sessions[0].cancels, 0); assert.equal(f.sessions.length, 1);
  } finally { await f.close(); }
});

test('two devices of the same model keep separate sessions, drafts and results', async () => {
  const f = await fixture(), a = mouse('Same mouse'), b = mouse('Same mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [a]);
    await f.typeInto(f.dpiInput(), '1200');
    const pendingA = deferred(); f.sessions[0].writeResult = pendingA;
    await f.click('500 Hz');
    await f.click('连接其他设备'); await f.select(1, [b]);
    assert.equal(f.sessions.length, 2); assert.equal(f.sessions[1].device, b);
    assert.equal(f.sessions[0].cancels, 0, 'selecting B does not cancel A');
    assert.equal(f.dpiInput().value, '800', 'B starts from its own readback, not A’s draft');
    const items = f.switcher();
    assert.deepEqual(items.map(item => item.label), ['Same mouse #1', 'Same mouse #2']);
    assert.deepEqual(items.map(item => item.current), [false, true]);
    assert.match(items[0].status, /发送修改|正在应用设置|检查当前设置|回读确认/, 'A is shown as writing');
    await f.click('125 Hz');
    assert.deepEqual(f.sessions[1].writes, [125]); assert.match(f.pressedRate(), /125 Hz/);
    await f.act(() => pendingA.resolve({ adapterId: 'fixture', model: 'Same mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', dpi: { current: 800, min: 100, max: 26000, step: 100 }, pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    await f.tick();
    assert.match(f.pressedRate(), /125 Hz/, 'A finishing does not change B');
    await f.act(() => f.switcher()[0].item.click()); await f.tick();
    assert.equal(f.sessions.length, 2, 're-selecting A reuses its host'); assert.equal(f.sessions[0].connects, 1);
    assert.match(f.pressedRate(), /500 Hz/);
    assert.equal(f.dpiInput().value, '1200', 'A’s DPI draft is still there');
    assert.ok(f.window.document.querySelector('.hs-away-result')?.textContent.includes('回报率 500 已写入'));
    assert.deepEqual(f.sessions[0].writes, [500]); assert.deepEqual(f.sessions[1].writes, [125]);
  } finally { await f.close(); }
});

test('unplugging a hidden device closes only that device, keeps its result, and a reconnect is a new session scope', async () => {
  const f = await fixture(), a = mouse('Mouse A'), b = mouse('Mouse B');
  try {
    await f.click('连接鼠标'); await f.select(0, [a]);
    const pendingA = deferred(); f.sessions[0].writeResult = pendingA;
    await f.click('500 Hz');
    await f.click('连接其他设备'); await f.select(1, [b]);
    await f.unplug(a); await f.tick();
    assert.equal(f.sessions[0].cancels, 1, 'A is closed'); assert.equal(f.sessions[1].cancels, 0, 'B is untouched');
    assert.match(f.pressedRate(), /1,000 Hz/); assert.doesNotMatch(f.visibleText(), /已断开/);
    assert.match(f.switcher()[0].status, /设置会话已关闭/);
    assert.equal(f.unloadBlocked(), false, 'the interrupted write no longer counts as in flight');
    await f.act(() => f.switcher()[0].item.click()); await f.tick();
    assert.equal(f.sessions.length, 3, 'selecting A again opens a new session'); assert.equal(f.sessions[2].device, a);
    assert.ok(f.window.document.querySelector('.hs-away-result')?.textContent.includes('回报率 500 未完成'), 'A’s interrupted write is still discoverable');
    await f.act(() => pendingA.resolve({ adapterId: 'fixture', model: 'Old write result', protocolVersion: 'late', hardwareVerified: false, writeMode: 'experimental-device', pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    await f.tick();
    assert.doesNotMatch(f.visibleText(), /Old write result/); assert.match(f.pressedRate(), /1,000 Hz/, 'the old completion cannot change the new session');
  } finally { await f.close(); }
});

test('beforeunload stays registered until the last of two concurrent writes settles, even with device views unmounted', async () => {
  const f = await fixture(), a = mouse('Mouse A'), b = mouse('Mouse B');
  try {
    await f.click('连接鼠标'); await f.select(0, [a]);
    assert.equal(f.unloadBlocked(), false, 'an idle session does not block leaving');
    const pendingA = deferred(); f.sessions[0].writeResult = pendingA;
    await f.click('500 Hz');
    await f.click('连接其他设备'); await f.select(1, [b]);
    const pendingB = deferred(); f.sessions[1].writeResult = pendingB;
    await f.click('125 Hz');
    await f.navigate['cmd-k'](); await f.tick();
    assert.equal(f.unloadBlocked(), true, 'A (view unmounted) and B (view hidden) are both writing');
    await f.act(() => pendingA.resolve({ adapterId: 'fixture', model: 'Mouse A', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    await f.tick();
    assert.equal(f.unloadBlocked(), true, 'settling A does not remove B’s protection');
    await f.act(() => pendingB.resolve({ adapterId: 'fixture', model: 'Mouse B', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', pollingRate: { current: 125, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 125 } }));
    await f.tick();
    assert.equal(f.unloadBlocked(), false, 'removed once the last write settles');
  } finally { await f.close(); }
});

test('a session that ends itself during a write closes it; reading again opens a new session', async () => {
  const f = await fixture(), first = mouse('Ending mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]);
    const pending = deferred(); f.sessions[0].writeResult = pending;
    await f.click('500 Hz');
    const failure = new f.window.Error('Transport timed out.');
    await f.act(() => { f.sessions[0].end(failure); pending.reject(failure); }); await f.tick();
    assert.match(f.visibleText(), /Transport timed out\./); assert.match(f.visibleText(), /设置操作未完成，请重新连接并读取设备确认当前值/);
    await f.click('重新读取');
    assert.equal(f.sessions.length, 2); assert.equal(f.sessions[0].closes, 1, 'the ended session is closed first');
    assert.match(f.visibleText(), /设置读取成功/);
  } finally { await f.close(); }
});

test('two restored devices of the same model chosen one after the other keep separate entries, sessions and drafts', async () => {
  const a = mouse('Restored mouse'), b = mouse('Restored mouse');
  const f = await fixture({ authorized: [a, b] });
  try {
    await f.click('恢复已授权设备');
    assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].device, a);
    await f.typeInto(f.dpiInput(), '1200');
    const pendingA = deferred(); f.sessions[0].writeResult = pendingA;
    await f.click('500 Hz');
    await f.pickInterface(1);
    assert.equal(f.sessions.length, 2); assert.equal(f.sessions[1].device, b);
    assert.equal(f.sessions[0].cancels, 0, 'a restored object is not treated as another interface of A');
    assert.equal(f.dpiInput().value, '800', 'B shows its own readback');
    assert.deepEqual(f.switcher().map(item => item.label), ['Restored mouse #1', 'Restored mouse #2']);
    await f.click('125 Hz');
    await f.act(() => pendingA.resolve({ adapterId: 'fixture', model: 'Restored mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', dpi: { current: 800, min: 100, max: 26000, step: 100 }, pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    await f.tick();
    assert.match(f.pressedRate(), /125 Hz/);
    await f.act(() => f.switcher()[0].item.click()); await f.tick();
    assert.equal(f.sessions.length, 2); assert.match(f.pressedRate(), /500 Hz/); assert.equal(f.dpiInput().value, '1200');
    assert.deepEqual(f.sessions[0].writes, [500]); assert.deepEqual(f.sessions[1].writes, [125]);
  } finally { await f.close(); }
});

test('two interfaces from one chooser result share one entry; switching closes the first before opening the second', async () => {
  const f = await fixture(), first = mouse('Two-interface mouse'), second = mouse('Two-interface mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first, second]);
    assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].device, first);
    await f.pickInterface(1);
    assert.equal(f.sessions.length, 2); assert.equal(f.sessions[1].device, second);
    assert.equal(f.sessions[0].closes, 1, 'the first interface closed before the second opened');
    assert.equal(f.switcher().length, 0, 'one physical device, one entry');
  } finally { await f.close(); }
});
