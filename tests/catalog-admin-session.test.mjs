import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = fileURLToPath(new URL('..', import.meta.url));
// Run the real Catalog component in a DOM. Only the HTTP/download boundary is
// replaced; no browser, server process, external requests or hardware is used.
const bundle = await build({
  absWorkingDir: root, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.css': 'empty' },
  stdin: { sourcefile: 'catalog-admin-test.tsx', resolveDir: root, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {Catalog} from './components/catalog';
    const root=createRoot(document.getElementById('root'));
    window.catalogTest={act:React.act,render:(props={admin:true})=>root.render(<Catalog {...props}/>),unmount:()=>root.unmount()};
  ` },
  plugins: [{ name: 'catalog-request-boundary', setup(builder) {
    if (process.env.CATALOG_TEST_BASELINE) builder.onLoad({ filter: /\/components\/catalog\.tsx$/ }, async () => ({ contents: await readFile(process.env.CATALOG_TEST_BASELINE, 'utf8'), loader: 'tsx' }));
    builder.onResolve({ filter: /^@\/lib\/(?:hid(?:-client)?|api-client|download-json)$/ }, () => ({ path: 'catalog-http', namespace: 'catalog-test' }));
    builder.onLoad({ filter: /.*/, namespace: 'catalog-test' }, () => ({ contents: 'export const api=(...args)=>window.catalogApi(...args); export const downloadJson=(...args)=>window.catalogDownloads.push(args);' }));
    builder.onResolve({ filter: /^@\// }, args => builder.resolve(`./${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }));
  } }],
});
const script = bundle.outputFiles[0].text;
const token = 'catalog-test-admin-token-000000000000';
const device = (name, version = 0) => ({ fingerprint: 'a'.repeat(64), vendor_id: 4660, product_id: 5678, display_name: name, status: 'new', reports_count: 1, first_seen: '2026-10-01T00:00:00Z', last_seen: '2026-10-01T00:00:00Z', protocol: '', tested_firmware: '', tested_connection: 'unknown', version, evidence: '', descriptor_json: '{}' });
const catalog = (name, version = 0) => ({ devices: [device(name, version)], stats: { devices: 1, reports: 1, pending: 1, validated: 0 }, limit: 200 });

async function fixture() {
  const console = new VirtualConsole(), errors = [];
  console.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM('<!doctype html><html><body><main id="root"></main></body></html>', { url: 'https://catalog.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const window = dom.window, calls = [];
  Object.assign(window, { TextEncoder, TextDecoder, structuredClone, IS_REACT_ACT_ENVIRONMENT: true, catalogDownloads: [] });
  window.MessageChannel = class {
    port1 = { onmessage: null };
    port2 = { postMessage: () => window.setTimeout(() => this.port1.onmessage?.(), 0) };
  };
  window.catalogApi = (path, options) => new Promise((resolve, reject) => calls.push({ path, options, resolve, reject }));
  window.eval(script);
  const act = async action => window.catalogTest.act(async () => { await action?.(); });
  await act(() => window.catalogTest.render());
  const button = label => [...window.document.querySelectorAll('button')].find(row => row.getAttribute('aria-label') === label || row.textContent === label);
  const click = async label => { const element = button(label); assert.ok(element, `Button exists: ${label}`); assert.equal(element.disabled, false, label); await act(() => element.click()); };
  const input = async (selector, value) => act(() => {
    const element = window.document.querySelector(selector); assert.ok(element, selector);
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  const resolve = async (call, value) => act(() => call.resolve(value));
  const reject = async (call, error) => act(() => call.reject(error));
  const next = path => { const call = calls.find(row => !row.used && row.path === path); assert.ok(call, `Request exists: ${path}`); call.used = true; return call; };
  const login = async name => {
    await input('#admin-token', token);
    await act(() => window.document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
    await resolve(next('/admin/devices'), catalog(name));
    await resolve(next('/admin/devices'), catalog(name));
  };
  return { window, calls, act, click, input, resolve, reject, next, login, button, text: () => window.document.body.textContent, async close() { await act(() => window.catalogTest.unmount()); dom.window.close(); assert.equal(errors.length, 0, errors.map(String).join('\n')); } };
}

test('admin export resolving after logout never downloads private records or restores a notice', async () => {
  const f = await fixture();
  try {
    await f.login('Current device'); await f.click('导出设备记录'); const pending = f.next('/admin/export');
    await f.click('退出支持后台'); await f.resolve(pending, { devices: [{ evidence: 'Private admin review' }] });
    assert.equal(f.window.catalogDownloads.length, 0); assert.match(f.text(), /管理员密钥/); assert.doesNotMatch(f.text(), /已导出设备记录/);
    await f.login('New login'); assert.equal(f.button('导出设备记录').disabled, false);
  } finally { await f.close(); }
});

test('an old refresh cannot replace a later administrator login or expose its error there', async () => {
  for (const outcome of ['resolve', 'reject']) {
    const f = await fixture();
    try {
      await f.login('First session'); await f.click('刷新设备库'); const pending = f.next('/admin/devices');
      await f.click('退出支持后台'); await f.login('Second session');
      if (outcome === 'resolve') await f.resolve(pending, catalog('Stale first-session list'));
      else await f.reject(pending, new Error('Expired old-session request'));
      assert.match(f.text(), /Second session/); assert.doesNotMatch(f.text(), /Stale first-session list|Expired old-session request/);
      assert.equal(f.button('刷新设备库').disabled, false);
    } finally { await f.close(); }
  }
});

test('a manual refresh wins over an earlier automatic public-catalog refresh', async () => {
  const f = await fixture();
  try {
    await f.act(() => f.window.catalogTest.render({ admin: false, revision: 0 }));
    await f.resolve(f.next('/devices'), catalog('Initial list'));
    await f.act(() => f.window.catalogTest.render({ admin: false, revision: 1 })); const earlier = f.next('/devices');
    await f.click('刷新设备库'); const latest = f.next('/devices');
    await f.resolve(latest, catalog('Fresh review list', 1)); await f.resolve(earlier, catalog('Old initial list'));
    assert.match(f.text(), /Fresh review list/); assert.doesNotMatch(f.text(), /Old initial list/);
  } finally { await f.close(); }
});

test('an old research-queue completion cannot unlock a new session export or download its result', async () => {
  const f = await fixture();
  try {
    await f.login('First session'); await f.click('导出脱敏研究队列'); const earlier = f.next('/admin/research-queue?limit=100&includePrivate=false');
    await f.click('退出支持后台'); await f.login('Second session'); await f.click('导出脱敏研究队列'); const latest = f.next('/admin/research-queue?limit=100&includePrivate=false');
    const queue = { devices: [], pagination: { total: 0, hasMore: false } };
    await f.resolve(earlier, queue); assert.equal(f.window.catalogDownloads.length, 0); assert.equal(f.button('导出脱敏研究队列').disabled, true);
    await f.resolve(latest, queue); assert.equal(f.window.catalogDownloads.length, 1); assert.equal(f.button('导出脱敏研究队列').disabled, false);
  } finally { await f.close(); }
});

test('an older refresh cannot undo a saved review in the public-summary list', async () => {
  const f = await fixture();
  try {
    await f.login('Unreviewed name'); await f.click('刷新设备库'); const earlier = f.next('/admin/devices');
    await f.click('审核 Unreviewed name');
    await f.resolve(f.next(`/admin/devices/${'a'.repeat(64)}`), { device: device('Unreviewed name'), reports: [], history: [] });
    await f.input('#display-name', 'Reviewed name'); await f.click('保存审核'); const patch = f.next(`/admin/devices/${'a'.repeat(64)}`);
    assert.equal(patch.options.method, 'PATCH'); assert.equal(JSON.parse(patch.options.body).displayName, 'Reviewed name');
    await f.resolve(patch, { ok: true, version: 1 }); const latest = f.next('/admin/devices');
    await f.resolve(latest, catalog('Reviewed name', 1)); await f.resolve(earlier, catalog('Unreviewed name'));
    assert.match(f.text(), /Reviewed name/); assert.doesNotMatch(f.text(), /Unreviewed name/);
  } finally { await f.close(); }
});

test('active-session export still downloads once and permission errors remain visible', async () => {
  const f = await fixture();
  try {
    await f.login('Current device'); await f.click('导出设备记录'); const payload = { devices: [{ evidence: 'Private admin review' }] };
    await f.resolve(f.next('/admin/export'), payload); assert.deepEqual(f.window.catalogDownloads[0][0], payload); assert.equal(f.window.catalogDownloads.length, 1);
    await f.click('刷新设备库'); await f.reject(f.next('/admin/devices'), new Error('管理员密钥不正确或已失效。'));
    assert.match(f.text(), /管理员密钥不正确或已失效/); assert.match(f.text(), /Current device/); assert.equal(f.button('刷新设备库').disabled, false);
  } finally { await f.close(); }
});

test('review fields lock with the captured PATCH and a failed save preserves the draft for retry', async () => {
  const f = await fixture();
  try {
    await f.login('Original name'); await f.click('审核 Original name');
    await f.resolve(f.next(`/admin/devices/${'a'.repeat(64)}`), { device: device('Original name'), reports: [], history: [] });
    await f.input('#display-name', 'Draft name'); await f.input('#protocol', 'draft-protocol'); await f.input('#tested-firmware', '1.2.3');
    const fields = ['#display-name', '#review-status', '#protocol', '#tested-firmware', '#tested-connection', '#evidence'];
    assert.ok(fields.every(selector => !f.window.document.querySelector(selector).disabled));
    await f.click('保存审核'); const pending = f.next(`/admin/devices/${'a'.repeat(64)}`);
    assert.ok(fields.every(selector => f.window.document.querySelector(selector).disabled), 'Every editable review field is disabled during PATCH');
    assert.equal(f.button('保存审核').disabled, true); assert.equal(f.button('关闭').disabled, true);
    await f.reject(pending, new Error('审核暂时无法保存，请重试。'));
    assert.equal(f.window.document.querySelector('#display-name').value, 'Draft name');
    assert.equal(f.window.document.querySelector('#protocol').value, 'draft-protocol');
    assert.equal(f.window.document.querySelector('#tested-firmware').value, '1.2.3');
    assert.ok(fields.every(selector => !f.window.document.querySelector(selector).disabled));
    assert.match(f.text(), /审核暂时无法保存/); assert.equal(f.button('保存审核').disabled, false);
    await f.click('保存审核'); const retry = f.next(`/admin/devices/${'a'.repeat(64)}`);
    assert.equal(JSON.parse(retry.options.body).displayName, 'Draft name');
    await f.resolve(retry, { ok: true, version: 1 }); await f.resolve(f.next('/admin/devices'), catalog('Draft name', 1));
    assert.match(f.text(), /审核已保存/);
  } finally { await f.close(); }
});

test('unmount invalidates a pending export before it can download', async () => {
  const f = await fixture();
  try {
    await f.login('Current device'); await f.click('导出设备记录'); const pending = f.next('/admin/export');
    await f.act(() => f.window.catalogTest.unmount()); await f.resolve(pending, { devices: [{ evidence: 'Private admin review' }] });
    assert.equal(f.window.catalogDownloads.length, 0);
  } finally { await f.close(); }
});
