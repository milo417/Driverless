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
  stdin: { sourcefile: 'keyboard-workbench-test.tsx', resolveDir: root, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {KeyboardWorkbench} from './components/keyboard-workbench';
    const root=createRoot(document.getElementById('root'));
    window.keyboardTest={act:React.act,render:()=>root.render(<KeyboardWorkbench/>),unmount:()=>root.unmount()};
  ` },
  plugins: [{ name: 'keyboard-session-boundary', setup(builder) {
    if (process.env.KEYBOARD_TEST_BASELINE) builder.onLoad({ filter: /\/components\/keyboard-workbench\.tsx$/ }, async () => ({ contents: await readFile(process.env.KEYBOARD_TEST_BASELINE, 'utf8'), loader: 'tsx' }));
    builder.onResolve({ filter: /^@\/lib\/(?:hid(?:-browser)?|download-json)$/ }, () => ({ path: 'hid', namespace: 'keyboard-test' }));
    builder.onResolve({ filter: /^@\/lib\/protocols\/via-session$/ }, () => ({ path: 'session', namespace: 'keyboard-test' }));
    builder.onLoad({ filter: /.*/, namespace: 'keyboard-test' }, args => ({ resolveDir: root, contents: args.path === 'hid'
      ? 'export const getHid=()=>window.keyboardBridge.hid; export const downloadJson=(...args)=>window.keyboardBridge.downloads.push(args);'
      : `export {parseViaDefinition} from ${JSON.stringify(`${root}lib/protocols/via-codec.ts`)};
        export const matchViaDevice=()=>true,matchVialDevice=()=>true;
        export const createViaSession=(device,definition)=>window.keyboardBridge.create('via',definition);
        export const createVialSession=()=>window.keyboardBridge.create('vial');` }));
    builder.onResolve({ filter: /^@\// }, args => builder.resolve(`./${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }));
  } }],
});
const script = bundle.outputFiles[0].text;
const definition = { name: 'Imported keyboard', vendorId: 0x1209, productId: 0xabcd, matrix: { rows: 1, cols: 2 }, layouts: { keymap: [['0,0', '0,1']] } };

async function fixture() {
  const console = new VirtualConsole(), errors = [];
  console.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM('<!doctype html><html><body><main id="root"></main></body></html>', { url: 'https://keyboard.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const window = dom.window, sessions = [];
  Object.assign(window, { TextEncoder, TextDecoder, structuredClone, isSecureContext: true, IS_REACT_ACT_ENVIRONMENT: true });
  window.MessageChannel = class { port1 = { onmessage: null }; port2 = { postMessage: () => window.setTimeout(() => this.port1.onmessage?.(), 0) }; };
  window.localStorage.setItem('driverless-language', 'zh');
  window.keyboardBridge = { downloads: [], hid: { async requestDevice() { return [{}]; } }, create(kind, imported) {
    const source = imported ?? definition;
    const state = { adapterId: kind === 'via' ? 'via-keyboard' : 'vial-keyboard', model: `${kind === 'via' ? source.name : 'Vial keyboard'} ${sessions.length + 1}`, protocolVersion: 9, matrix: source.matrix, layerCount: 2, keymap: [[[4, 5]], [[1, 1]]], hardwareVerified: false, writeMode: 'experimental-persistent', definition: source, vial: { protocolVersion: 6, unlocked: false } };
    const session = new (class extends window.EventTarget {
      closes = 0;
      cancels = 0;
      writes = [];
      async connect() { return structuredClone(state); }
      async read() { return structuredClone(state); }
      async setKeycode(layer, row, col, keycode, confirmation) { this.writes.push({ layer, row, col, keycode, confirmation }); state.keymap[layer][row][col] = keycode; return structuredClone(state); }
      cancel() { this.cancels++; }
      async disconnect() { this.closes++; }
      unplug() { this.dispatchEvent(new window.CustomEvent('disconnect', { detail: new window.Error('Synthetic keyboard unplug') })); }
    })();
    sessions.push(session); return session;
  } };
  window.eval(script);
  const act = async action => window.keyboardTest.act(async () => { await action?.(); });
  await act(() => window.keyboardTest.render());
  const button = label => [...window.document.querySelectorAll('button')].find(element => element.getAttribute('aria-label') === label || element.textContent === label);
  const click = async label => { const element = button(label); assert.ok(element, label); assert.equal(element.disabled, false, label); await act(() => element.click()); };
  const importFile = async file => act(() => {
    const input = window.document.querySelector('input[type=file]'); assert.equal(input.disabled, false);
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  const deferredFile = () => {
    let resolve, reject;
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
    return { file: { size: 120, text: () => promise }, resolve: value => act(() => resolve(value)), reject: error => act(() => reject(error)) };
  };
  return { window, sessions, act, click, importFile, deferredFile, text: () => window.document.body.textContent, async close() { await act(() => window.keyboardTest.unmount()); dom.window.close(); assert.equal(errors.length, 0, errors.map(String).join('\n')); } };
}

test('a superseded definition file cannot close a newly reconnected keyboard', async () => {
  const f = await fixture();
  try {
    await f.click('连接 Vial'); assert.match(f.text(), /Vial keyboard 1/);
    const pending = f.deferredFile(); await f.importFile(pending.file);
    await f.act(() => f.sessions[0].unplug()); await f.click('连接 Vial'); assert.match(f.text(), /Vial keyboard 2/);
    const latest = f.sessions[1]; assert.equal(latest.closes, 0);
    await pending.resolve(JSON.stringify(definition));
    assert.equal(latest.closes, 0, 'Stale File.text completion must not release the current session');
    assert.match(f.text(), /Vial keyboard 2/); assert.ok(f.window.document.querySelector('[aria-label="修改按键"]'));
  } finally { await f.close(); }
});

for (const outcome of ['reject', 'invalid JSON']) test(`superseded definition ${outcome} does not report an error against the new keyboard`, async () => {
  const f = await fixture();
  try {
    await f.click('连接 Vial'); const pending = f.deferredFile(); await f.importFile(pending.file);
    await f.act(() => f.sessions[0].unplug()); await f.click('连接 Vial');
    if (outcome === 'reject') await pending.reject(new Error('Old file read failed'));
    else await pending.resolve('{invalid old JSON');
    assert.equal(f.sessions[1].closes, 0); assert.match(f.text(), /Vial keyboard 2/);
    assert.equal(f.window.document.querySelector('[role=alert]'), null);
  } finally { await f.close(); }
});

test('a current valid definition still replaces the prior session and connects VIA with its matrix', async () => {
  const f = await fixture();
  try {
    await f.click('连接 Vial'); await f.importFile({ size: 120, text: async () => JSON.stringify(definition) });
    assert.equal(f.sessions[0].closes, 1); assert.match(f.text(), /Imported keyboard/);
    await f.click('连接 VIA'); assert.match(f.text(), /Imported keyboard 2/);
    await f.click('C (KC_C)'); await f.click('保存到键盘');
    assert.deepEqual(f.sessions[1].writes.map(row => [row.layer, row.row, row.col, row.keycode, row.confirmation.expectedKeycode, row.confirmation.confirm]), [[0, 0, 0, 6, 4, true]]);
    assert.match(f.window.document.querySelector('[aria-label="当前功能"]').textContent, /C/);
  } finally { await f.close(); }
});

test('a current invalid definition leaves the connected keyboard and keymap intact', async () => {
  const f = await fixture();
  try {
    await f.click('连接 Vial'); await f.importFile({ size: 10, text: async () => '{invalid' });
    assert.equal(f.sessions[0].closes, 0); assert.match(f.text(), /Vial keyboard 1/);
    assert.ok(f.window.document.querySelector('[role=alert]')); assert.ok(f.window.document.querySelector('[aria-label="修改按键"]'));
  } finally { await f.close(); }
});


test('the first Vial read can be cancelled before it publishes a keyboard', async () => {
  const f = await fixture();
  let finishConnect;
  const pending = new Promise(resolve => { finishConnect = resolve; });
  try {
    const create = f.window.keyboardBridge.create;
    f.window.keyboardBridge.create = (...args) => {
      const session = create(...args), connect = session.connect.bind(session);
      session.connect = async () => { await pending; return connect(); };
      return session;
    };
    await f.click('连接 Vial');
    assert.equal(f.sessions.length, 1);
    assert.equal(f.window.document.querySelector('main[aria-busy]').getAttribute('aria-busy'), 'true');
    assert.equal(f.window.document.querySelector('[aria-label="修改按键"]'), null);
    await f.click('断开');
    assert.equal(f.sessions[0].closes, 1);
    assert.equal(f.window.document.querySelector('main[aria-busy]').getAttribute('aria-busy'), 'false');
    await f.act(() => finishConnect());
    assert.equal(f.window.document.querySelector('[aria-label="修改按键"]'), null);
    assert.equal(f.window.document.querySelector('[role=alert]'), null);
    f.window.keyboardBridge.create = create;
    await f.click('连接 Vial');
    assert.match(f.text(), /Vial keyboard 2/);
    assert.equal(f.sessions[1].closes, 0);
  } finally { finishConnect(); await f.close(); }
});
