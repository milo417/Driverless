import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  absWorkingDir: root, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.css': 'empty' },
  stdin: { sourcefile: 'mouse-workbench-test.tsx', resolveDir: root, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {DevicePanel} from './components/device-panel'; import {I18nProvider} from './lib/i18n';
    const root=createRoot(document.getElementById('root'));
    window.mouseTest={act:React.act,render:(active=true)=>root.render(<I18nProvider><DevicePanel active={active} onSubmitted={()=>{}} onNavigate={()=>{}}/></I18nProvider>),unmount:()=>root.unmount()};
  ` },
  plugins: [{ name: 'mouse-session-boundary', setup(builder) {
    if (process.env.MOUSE_TEST_BASELINE) builder.onLoad({ filter: /\/components\/device-panel\.tsx$/ }, async () => ({ contents: await readFile(process.env.MOUSE_TEST_BASELINE, 'utf8'), loader: 'tsx' }));
    builder.onResolve({ filter: /^@\/lib\/(?:hid(?:-client)?|api-client|download-json)$/ }, () => ({ path: 'hid', namespace: 'mouse-test' }));
    builder.onResolve({ filter: /^@\/components\/panel\/device-research$/ }, () => ({ path: 'research', namespace: 'mouse-test' }));
    builder.onLoad({ filter: /.*/, namespace: 'mouse-test' }, args => ({ resolveDir: root, contents: args.path === 'research' ? 'export const DeviceResearch=()=>null;' : `
      export const getHid=()=>window.mouseBridge.hid;
      export const snapshotDevice=device=>({vendorId:device.vendorId,productId:device.productId,productName:device.productName,collections:[]});
      export const matchRuntimeAdapter=device=>({adapterId:'fixture',model:device.productName,connection:'wired',writeMode:'experimental-device',evidence:[]});
      export const prepareMouseChooserSelection=devices=>devices;
      export const loadMouseSessionFactory=async(device,options)=>(selected)=>createMouseSession(selected,options);
      export const createMouseSession=device=>window.mouseBridge.create(device);
      export const api=(...args)=>window.mouseBridge.api(...args);
      export const downloadJson=(...args)=>window.mouseBridge.downloads.push(args);
    ` }));
    builder.onResolve({ filter: /^@\// }, args => builder.resolve(`./${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }));
  } }],
});
const script = bundle.outputFiles[0].text;
function deferred() { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const mouse = name => ({ vendorId: 0x1209, productId: 0x8001, productName: name, collections: [] });

async function fixture() {
  const console = new VirtualConsole(), errors = [], sessions = [], chooser = [];
  console.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM('<!doctype html><html><body><main id="root"></main></body></html>', { url: 'https://mouse.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const window = dom.window;
  Object.assign(window, { TextEncoder, TextDecoder, structuredClone, isSecureContext: true, IS_REACT_ACT_ENVIRONMENT: true });
  window.MessageChannel = class { port1 = { onmessage: null }; port2 = { postMessage: () => window.setTimeout(() => this.port1.onmessage?.(), 0) }; };
  window.localStorage.setItem('driverless-language', 'zh');
  const hid = new window.EventTarget();
  hid.getDevices = async () => [];
  hid.requestDevice = () => { const pending = deferred(); chooser.push(pending); return pending.promise; };
  window.mouseBridge = { hid, downloads: [], api: async () => { throw new Error('Unexpected API request'); }, create(device) {
    const state = { adapterId: 'fixture', model: device.productName, protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', pollingRate: { current: 1000, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 1000 } };
    const session = new (class extends window.EventTarget {
      device = device; closes = 0; cancels = 0; reads = 0; writes = [];
      connectResult = null; writeResult = null;
      async connect() { return this.connectResult ? this.connectResult.promise : structuredClone(state); }
      async read() { this.reads++; return structuredClone(state); }
      async setPollingRate(value, consent) { this.writes.push([value, consent]); if (this.writeResult) return this.writeResult.promise; state.pollingRate.current = value; state.telemetry.pollingRateHz = value; return structuredClone(state); }
      cancel() { this.cancels++; }
      async disconnect() { this.closes++; }
    })();
    sessions.push(session); return session;
  } };
  window.eval(script);
  const act = async action => window.mouseTest.act(async () => { await action?.(); });
  const tick = () => act(() => new Promise(resolve => window.setTimeout(resolve, 5)));
  await act(() => window.mouseTest.render());
  const button = label => [...window.document.querySelectorAll('button')].find(element => element.getAttribute('aria-label') === label || element.textContent === label);
  const click = async label => { const element = button(label); assert.ok(element, label); assert.equal(element.disabled, false, label); await act(() => element.click()); };
  const select = async (index, devices) => { await act(() => chooser[index].resolve(devices)); await tick(); };
  const unplug = device => act(() => { const event = new window.Event('disconnect'); Object.defineProperty(event, 'device', { value: device }); hid.dispatchEvent(event); });
  return { window, sessions, chooser, act, tick, click, select, unplug, text: () => window.document.body.textContent, async close() { await act(() => window.mouseTest.unmount()); dom.window.close(); assert.equal(errors.length, 0, errors.map(String).join('\n')); } };
}

test('unplugging the old mouse does not discard a pending choice of its replacement', async () => {
  const f = await fixture(), first = mouse('First mouse'), next = mouse('Replacement mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]); assert.equal(f.sessions.length, 1);
    await f.click('连接其他设备'); await f.unplug(first);
    await f.select(1, [next]);
    assert.match(f.text(), /Replacement mouse/); assert.equal(f.sessions.length, 2);
    assert.equal(f.sessions[1].device, next); assert.match(f.text(), /设置读取成功/);
  } finally { await f.close(); }
});

test('the pending replacement chooser stays locked when the old mouse disconnects', async () => {
  const f = await fixture(), first = mouse('First mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]); await f.click('连接其他设备'); await f.unplug(first);
    const connecting = [...f.window.document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === '正在连接');
    assert.ok(connecting, 'The unresolved user selection must remain visibly in progress'); assert.equal(connecting.disabled, true);
    await f.select(1, []); assert.equal(f.sessions.length, 1); assert.match(f.text(), /未选择设备/);
  } finally { await f.close(); }
});

test('a cancelled replacement reports cancellation and retains the disconnected old details', async () => {
  const f = await fixture(), first = mouse('First mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]); await f.click('连接其他设备'); await f.unplug(first);
    await f.act(() => f.chooser[1].reject(Object.assign(new f.window.Error('Cancelled'), { name: 'NotFoundError' })));
    assert.match(f.text(), /First mouse/); assert.match(f.text(), /已取消选择/); assert.equal(f.sessions.length, 1);
  } finally { await f.close(); }
});

test('explicitly switching to demo still supersedes an unresolved chooser', async () => {
  const f = await fixture();
  try {
    await f.click('连接鼠标'); await f.click('体验演示');
    await f.select(0, [mouse('Superseded choice')]);
    assert.equal(f.sessions.length, 0); assert.match(f.text(), /配置演示/); assert.doesNotMatch(f.text(), /Superseded choice/);
  } finally { await f.close(); }
});

test('a normal physical disconnect disables settings until the same mouse is selected again', async () => {
  const f = await fixture(), first = mouse('First mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]); await f.unplug(first);
    assert.match(f.text(), /已断开/); assert.equal(f.window.document.querySelector('[data-hardware-controls]').dataset.empty, 'true');
    await f.click('连接其他设备'); await f.select(1, [first]);
    assert.equal(f.sessions.length, 2); assert.match(f.text(), /设置读取成功/); assert.ok(f.sessions[0].cancels > 0); assert.ok(f.sessions[0].closes > 0);
  } finally { await f.close(); }
});

for (const outcome of ['resolve', 'reject']) test(`a cancelled write that later ${outcome}s cannot change a reopened mouse session`, async () => {
  const f = await fixture(), first = mouse('First mouse');
  try {
    await f.click('连接鼠标'); await f.select(0, [first]);
    const pending = deferred(); f.sessions[0].writeResult = pending;
    await f.click('500 Hz'); assert.equal(f.sessions[0].writes.length, 1); assert.equal(f.sessions[0].writes[0][0], 500); assert.equal(f.sessions[0].writes[0][1].confirm, true);
    await f.click('取消并关闭'); await f.click('重新读取'); await f.tick(); assert.equal(f.sessions.length, 2);
    if (outcome === 'reject') await f.act(() => pending.reject(new f.window.Error('Late old write failure')));
    else await f.act(() => pending.resolve({ adapterId: 'fixture', model: 'Old write result', protocolVersion: 'late', hardwareVerified: false, writeMode: 'experimental-device', pollingRate: { current: 500, options: [125, 500, 1000] }, telemetry: { pollingRateHz: 500 } }));
    assert.equal(f.window.document.querySelector('[role=alert]'), null); assert.doesNotMatch(f.text(), /Old write result|Late old write failure/);
    const group = f.window.document.querySelector('[role=group][aria-label="回报率"]');
    assert.match(group.querySelector('[aria-pressed=true]').textContent, /1,000 Hz/);
    assert.equal(f.sessions[1].writes.length, 0);
  } finally { await f.close(); }
});
