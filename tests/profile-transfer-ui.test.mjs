// Real ProfileTransfer + HardwareSession + retained stores + session host in
// jsdom. Only HID, FileReader and the download sink are replaced. This proves
// UI/state/dispatch boundaries, not browser rendering or firmware behavior.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  absWorkingDir: root, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.css': 'empty' },
  stdin: { sourcefile: 'profile-transfer-ui-harness.tsx', resolveDir: root, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {HardwareSession} from './components/hardware-session'; import {I18nProvider} from './lib/i18n';
    import {deviceHostFor} from './lib/device-app/session-host';
    import {retainedDpiDraftsFor,dpiScalarSource,dpiDraftKey} from './lib/protocols/dpi-drafts';
    import {retainedSettingDraftsFor,rememberSettingDraft,settingDraftScope} from './lib/protocols/setting-drafts';
    import {createDpiOperationRegistry} from './lib/protocols/dpi-operations';
    import {IMPORTED_POLLING_KEY} from './lib/device-app/profile-document';
    const root=createRoot(document.getElementById('root')); const factory=device=>window.fakeHid.create(device);
    window.profileTest={act:React.act,render:(device)=>root.render(<I18nProvider><HardwareSession device={device}
      snapshot={{vendorId:device.vendorId,productId:device.productId,productName:device.productName,collections:[]}}
      connected={true} reportedSupport={null} onStatusChange={()=>{}}/></I18nProvider>),unmount:()=>root.unmount(),
      host:device=>deviceHostFor(device,factory),dpi:retainedDpiDraftsFor,settings:retainedSettingDraftsFor,
      source:dpiScalarSource,key:dpiDraftKey,rememberSettingDraft,settingDraftScope,IMPORTED_POLLING_KEY,createDpiOperationRegistry};
  ` },
  plugins: [{ name: 'profile-file-and-hid-boundary', setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/(?:hid(?:-client)?|api-client|download-json)$/ }, () => ({ path: 'hid', namespace: 'fake' }));
    builder.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ loader: 'js', contents: `
      export const loadMouseSessionFactory=async(device,options)=>{window.fakeHid.loads.push({device,options});if(window.fakeHid.loadFailure)throw window.fakeHid.loadFailure;return selected=>createMouseSession(selected,options);};
      export const createMouseSession=(device,options)=>window.fakeHid.create(device,options);
      export const matchRuntimeAdapter=device=>({adapterId:'fixture',model:device.productName,connection:'wired',writeMode:'experimental-device',evidence:[]});
      export const downloadJson=(value,name)=>window.downloads.push({value,name});
      export const api=async()=>{throw Error('Unexpected API request');};` }));
    builder.onResolve({ filter: /^@\// }, args => builder.resolve(`./${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }));
  } }],
});
const script = bundle.outputFiles[0].text;
const plain = value => JSON.parse(JSON.stringify(value));
function deferred() { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const mouse = (name = 'Profile mouse', extra = {}) => ({ vendorId: 0x1209, productId: 0x8001, productName: name, collections: [], ...extra });
const documentFor = (settings, source = {}) => ({ schema: 'driverless-profile', version: 1,
  source: { adapterId: 'fixture', model: 'Profile mouse', vendorId: 0x1209, productId: 0x8001, connection: 'wired', firmware: '1.2.3', exportedAt: '2026-10-21T00:00:00.000Z', build: null, ...source }, settings });

async function fixture({ device = mouse(), connectGate, loadFailure, locale = 'en' } = {}) {
  const errors = [], sessions = [], reads = [], devices = new Set([device]);
  const virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM('<!doctype html><html><body><main id="root"></main></body></html>', { url: 'https://mouse.test/app', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window;
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone, isSecureContext: true, IS_REACT_ACT_ENVIRONMENT: true, downloads: [], scrollTo() {} });
  w.localStorage.setItem('driverless-language', locale);
  w.MessageChannel = class { port1 = { onmessage: null }; port2 = { postMessage: () => w.setTimeout(() => this.port1.onmessage?.(), 0) }; };
  // A file change creates a pending read; the test chooses its completion order.
  w.FileReader = class {
    result = null; error = null; onload = null; onerror = null;
    readAsText(file) { this.file = file; reads.push(this); }
    succeed(text) { this.result = text; this.onload?.(new w.Event('load')); }
    fail() { this.error = new w.Error('Fixture read failed'); this.onerror?.(new w.Event('error')); }
  };
  w.fakeHid = { loads: [], loadFailure, create(selected, options) {
    assert.equal(options?.confirmRead, true, 'UI must carry explicit read confirmation to the protocol factory');
    const state = { adapterId: 'fixture', model: selected.productName, protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', connection: 'wired',
      dpi: { current: 800, min: 100, max: 26000, step: 100, axes: 'xy' }, pollingRate: { current: 1000, options: [125, 500, 1000] },
      telemetry: { pollingRateHz: 1000, dpiX: 800, dpiY: 800, firmware: '1.2.3' },
      fixtureDeviceSpecificField: { raw: [0, null, 42] } };
    const session = new (class extends w.EventTarget {
      device = selected; calls = []; connects = 0; reads = 0; pendingWrite = null; readFailure = false; revision = 'c1';
      snapshot() { if (this.dpiOperations) state.dpiControl = this.dpiOperations.describe(); return structuredClone(state); }
      async connect() { this.connects++; if (selected === device && connectGate && sessions.length === 1) await connectGate.promise; return this.snapshot(); }
      async read() { this.reads++; if (this.readFailure) throw new w.Error('Fixture read failed'); return this.snapshot(); }
      async setPollingRate(value) { this.calls.push(['setPollingRate', value]); if (this.pendingWrite) { const pending = this.pendingWrite; this.pendingWrite = null; return pending.promise; } state.pollingRate.current = value; state.telemetry.pollingRateHz = value; return this.snapshot(); }
      async setDpi(value) { this.calls.push(['setDpi', value]); state.dpi.current = value; state.telemetry.dpiX = state.telemetry.dpiY = value; return this.snapshot(); }
      async setDpiStage(...args) { this.calls.push(['setDpiStage', ...args]); throw new w.Error('Native edit used a legacy setter'); }
      async setActiveDpiStage(...args) { this.calls.push(['setActiveDpiStage', ...args]); throw new w.Error('Import changed the active stage'); }
      cancel() { this.calls.push(['cancel']); }
      async disconnect() { this.calls.push(['disconnect']); }
    })();
    if (selected.native) {
      delete state.dpi;
      const target = { kind: 'stored-bank', sessionId: `native-${sessions.length}`, deviceId: 'same-reported-device', linkId: 'link', profileId: 'p1', bankId: 'b1' };
      const observed = { target, activeSlotId: 's1', enabledSlots: [{ id: 's1', stage: 1, x: 400, y: 400 }, { id: 's2', stage: 2, x: 800, y: 800 }] };
      state.activeDpiStage = { current: 1, options: [1, 2] };
      const port = w.profileTest.createDpiOperationRegistry({
        snapshot: () => ({ observed, revision: { config: session.revision, capability: 'k1' }, rules: observed.enabledSlots.map(slot => ({ slotId: slot.id, axes: 'linked-xy', domain: { kind: 'grid', min: 100, max: 26000, step: 100, origin: 100 } })) }),
        write: async (request, revalidate) => { revalidate(); const slot = observed.enabledSlots.find(slot => slot.id === request.operationId.slice('editSlot:'.length)); slot.x = slot.y = request.args.value; session.revision += '-next'; return { kind: 'confirmed', mutation: 'issued', state: session.snapshot() }; },
      });
      session.dpiOperations = { describe: port.describe, execute: async request => { session.calls.push(['execute', structuredClone(request)]); return port.execute(request); } };
    }
    sessions.push(session); return session;
  } };
  w.eval(script);
  const api = w.profileTest;
  const act = async action => api.act(async () => { await action?.(); });
  const tick = () => act(() => new Promise(resolve => w.setTimeout(resolve, 0)));
  const visible = element => !element.closest('[hidden]');
  const section = () => w.document.querySelector('.hs-profile');
  const findButton = (text, container = w.document) => [...container.querySelectorAll('button')].find(button => visible(button) && button.textContent.trim() === text);
  const click = async (text, container) => { const button = findButton(text, container); assert.ok(button, `button ${text}`); assert.equal(button.disabled, false, `button ${text} enabled`); await act(() => button.click()); await tick(); };
  const tools = async () => { if (!section() || !visible(section())) await click('Other settings'); };
  const row = id => section()?.querySelector(`[data-profile-field="${id}"]`);
  const draftRow = id => section()?.querySelector(`[data-imported-draft="${id}"]`);
  const check = async (id, replacement = false) => { const checkbox = row(id)?.querySelectorAll('input[type=checkbox]')[replacement ? 1 : 0]; assert.ok(checkbox, `${id} ${replacement ? 'replace' : 'select'} checkbox`); assert.equal(checkbox.disabled, false); await act(() => checkbox.click()); };
  const choose = async (name, text, { complete = true, size } = {}) => {
    await tools(); const input = section().querySelector('input[type=file]');
    const file = new w.File([text], name, { type: 'application/json' });
    if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
    const before = reads.length;
    await act(() => { Object.defineProperty(input, 'files', { configurable: true, value: [file] }); input.dispatchEvent(new w.Event('change', { bubbles: true })); });
    const read = reads.length > before ? reads.at(-1) : undefined;
    if (complete && read) await act(() => read.succeed(text));
    return read;
  };
  const load = (settings, options) => choose('profile.json', JSON.stringify(documentFor(settings)), options);
  const stage = async ids => { for (const id of ids) await check(id); await click('Add to drafts (no device write)', section()); };
  const render = async selected => { devices.add(selected); await act(() => api.render(selected)); await tick(); };
  const host = selected => api.host(selected ?? device);
  const dpi = selected => api.dpi(selected ?? device);
  const settings = selected => api.settings(selected ?? device);
  const source = (stage, selected = device) => { const snapshot = host(selected).getSnapshot(); return api.source(snapshot.state, snapshot.sessionId, stage); };
  const editDpi = async raw => { await click('Performance'); const input = w.document.querySelector('input[aria-label="Current DPI"]'); assert.ok(input); await act(() => { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, raw); input.dispatchEvent(new w.Event('input', { bubbles: true })); }); };
  await render(device);
  return { w, api, device, sessions, reads, act, tick, click, tools, row, draftRow, check, choose, load, stage, render, host, dpi, settings, source, editDpi, section, findButton,
    calls: () => sessions.flatMap(session => session.calls),
    async close() { await act(() => api.unmount()); for (const selected of devices) await act(() => host(selected).close()); w.close(); assert.deepEqual(errors.map(String), []); },
  };
}

test('fresh export uses observed settings despite dirty controls; first-read and stale state cannot export', async () => {
  const gate = deferred(), f = await fixture({ connectGate: gate });
  try {
    assert.equal(f.section(), null, 'profile tools wait for an actual read');
    await f.act(() => gate.resolve()); await f.tick();
    await f.editDpi('1600'); await f.tools();
    await f.load({ pollingRate: 500 }); await f.stage(['pollingRate']);
    await f.click('Export current settings', f.section());
    assert.equal(f.w.downloads.length, 1);
    assert.deepEqual(plain(f.w.downloads[0].value.settings), { dpi: { x: 800, y: 800 }, pollingRate: 1000 });
    assert.doesNotMatch(JSON.stringify(f.w.downloads[0].value), /writeMode|hardwareVerified|sessionId|scope|binding|options|confirm|fixtureDeviceSpecificField/);
    await f.click('Export this readback', f.w.document.querySelector('.hs-technical'));
    const readback = f.w.downloads[1];
    assert.equal(readback.name, 'driverless-readback.json');
    assert.equal(readback.value.evidenceKind, 'user-readback-unreviewed');
    assert.deepEqual(plain(readback.value.device), { vendorId: f.device.vendorId, productId: f.device.productId, collections: [] });
    assert.deepEqual(plain(readback.value.state), plain(f.host().getSnapshot().state));
    assert.deepEqual(f.calls(), []);
    f.sessions[0].readFailure = true; await f.click('Refresh settings');
    assert.equal(f.findButton('Export current settings', f.section()).disabled, true);
    assert.equal(f.findButton('Export this readback'), undefined);
    assert.equal(f.w.downloads.length, 2); assert.deepEqual(f.calls(), []);
  } finally { await f.close(); }
});

test('preview is per field; only explicit selections stage and close/discard cause zero device calls', async () => {
  const f = await fixture();
  try {
    await f.load({ dpi: { x: 1200 }, pollingRate: 750, dpiSlots: [{ stage: 2, x: 1600 }] });
    assert.deepEqual(['dpi', 'pollingRate', 'dpiSlot:2'].map(id => f.row(id).dataset.verdict), ['applicable', 'out-of-range', 'unavailable']);
    assert.equal(f.row('pollingRate').querySelector('input').disabled, true);
    assert.equal(f.findButton('Add to drafts (no device write)', f.section()).disabled, true);
    assert.equal(f.dpi().getSnapshot().version, 0); assert.equal(f.settings().size, 0);
    await f.stage(['dpi']);
    assert.equal(f.draftRow('dpi').textContent.includes('1200'), true);
    assert.equal(f.row('dpi').dataset.verdict, 'already-staged');
    assert.equal(f.settings().size, 0); assert.deepEqual(f.calls(), []);
    await f.click('Close preview', f.section()); assert.equal(f.row('dpi'), null);
    await f.click('Discard', f.draftRow('dpi'));
    assert.equal(Object.keys(f.dpi().getSnapshot().cells).length, 0); assert.deepEqual(f.calls(), []);
  } finally { await f.close(); }
});

test('polling Apply passes through the real host once and preserves the independent imported DPI draft', async () => {
  const f = await fixture();
  try {
    await f.load({ dpi: { x: 1200 }, pollingRate: 500 }); await f.stage(['dpi', 'pollingRate']);
    const dpiBefore = plain(f.dpi().getSnapshot().cells);
    assert.deepEqual(f.calls(), []);
    const apply = f.findButton('Apply to device', f.draftRow('pollingRate'));
    await f.act(() => { apply.click(); apply.click(); }); await f.tick();
    assert.deepEqual(plain(f.calls()), [['setPollingRate', 500]], 'the host rejects an overlapping click');
    const snapshot = f.host().getSnapshot();
    assert.equal(snapshot.phase.kind, 'ready'); assert.equal(snapshot.outcomes.length, 1);
    assert.equal(snapshot.outcomes[0].label.kind, 'pollingRate'); assert.equal(snapshot.outcomes[0].outcome.kind, 'confirmed');
    assert.equal(snapshot.state.pollingRate.current, 500); assert.equal(f.draftRow('pollingRate'), null);
    assert.deepEqual(plain(f.dpi().getSnapshot().cells), dpiBefore); assert.ok(f.draftRow('dpi'));
    await f.load({ pollingRate: 125 }); await f.stage(['pollingRate']);
    const pending = deferred(); f.sessions[0].pendingWrite = pending;
    const submitted = f.settings().get(f.api.IMPORTED_POLLING_KEY);
    await f.click('Apply to device', f.draftRow('pollingRate'));
    await f.act(() => pending.reject(new f.w.Error('Fixture readback unconfirmed'))); await f.tick();
    assert.equal(f.host().getSnapshot().phase.kind, 'needs-read');
    assert.equal(f.settings().get(f.api.IMPORTED_POLLING_KEY), submitted, 'an unconfirmed write keeps the submitted draft');
    assert.equal(f.findButton('Apply to device', f.draftRow('pollingRate')).disabled, true);
    assert.deepEqual(plain(f.calls()), [['setPollingRate', 500], ['setPollingRate', 125]], 'failure never retries or applies DPI');
    assert.deepEqual(plain(f.dpi().getSnapshot().cells), dpiBefore);
  } finally { await f.close(); }
});

test('a nonactive registered DPI slot stages and applies without selecting an active stage or legacy setter', async () => {
  const f = await fixture({ device: mouse('Native mouse', { native: true }) });
  try {
    await f.load({ dpiSlots: [{ stage: 2, x: 1600, y: 1600 }] }); await f.stage(['dpiSlot:2']);
    assert.deepEqual(f.calls(), []); assert.equal(f.host().getSnapshot().state.dpiControl.observed.activeSlotId, 's1');
    await f.click('Apply to device', f.draftRow('dpiSlot:2'));
    assert.equal(f.calls().length, 1); assert.equal(f.calls()[0][0], 'execute');
    const request = f.calls()[0][1]; assert.equal(request.operationId, 'editSlot:s2'); assert.deepEqual(plain(request.args), { kind: 'linked-xy', value: 1600 });
    assert.equal(f.host().getSnapshot().state.dpiControl.observed.activeSlotId, 's1');
    assert.equal(f.host().getSnapshot().outcomes.length, 1); assert.equal(f.draftRow('dpiSlot:2'), null);
    await f.load({ dpiSlots: [{ stage: 2, x: 1800 }] }); await f.stage(['dpiSlot:2']);
    f.sessions[0].revision = 'external-live-revision';
    await f.click('Apply to device', f.draftRow('dpiSlot:2'));
    assert.equal(f.calls().length, 1, 'live describe revision rejects the old request before execute');
    assert.match(f.w.document.body.textContent, /DPI target or settings changed/); assert.ok(f.draftRow('dpiSlot:2'));
  } finally { await f.close(); }
});

test('dirty intermediate DPI and polling drafts survive by default; replacement requires that selected field', async () => {
  const f = await fixture();
  try {
    await f.editDpi('');
    await f.load({ pollingRate: 125 }); await f.stage(['pollingRate']);
    const dpiBefore = plain(f.dpi().getSnapshot().cells), pollingBefore = f.settings().get(f.api.IMPORTED_POLLING_KEY);
    await f.load({ dpi: { x: 1600 }, pollingRate: 500 });
    assert.equal(f.row('dpi').dataset.verdict, 'draft-exists'); assert.equal(f.row('pollingRate').dataset.verdict, 'draft-exists');
    await f.stage(['dpi', 'pollingRate']);
    assert.deepEqual(plain(f.dpi().getSnapshot().cells), dpiBefore); assert.equal(f.settings().get(f.api.IMPORTED_POLLING_KEY), pollingBefore);
    await f.check('pollingRate'); await f.check('pollingRate', true); await f.click('Add to drafts (no device write)', f.section());
    assert.equal(f.settings().get(f.api.IMPORTED_POLLING_KEY).value, 500);
    assert.deepEqual(plain(f.dpi().getSnapshot().cells), dpiBefore, 'unselected raw DPI and its source/version survive');
    await f.check('dpi'); await f.check('dpi', true); await f.click('Add to drafts (no device write)', f.section());
    assert.equal(f.dpi().getSnapshot().cells[f.api.key(f.source())].raw, '1600'); assert.deepEqual(f.calls(), []);
  } finally { await f.close(); }
});

test('a stale destination blocks staging; reconnect clears the preview and does not rebase a draft', async () => {
  const f = await fixture();
  try {
    await f.load({ dpi: { x: 1200 }, pollingRate: 500 }); await f.check('pollingRate');
    f.sessions[0].readFailure = true; await f.click('Refresh settings');
    assert.match(f.section().textContent, /Read the device settings successfully before/);
    assert.equal(f.findButton('Add to drafts (no device write)', f.section()).disabled, true); assert.equal(f.settings().size, 0);
    f.sessions[0].readFailure = false; await f.click('Read again');
    await f.load({ pollingRate: 500 }); await f.stage(['pollingRate']);
    const old = f.settings().get(f.api.IMPORTED_POLLING_KEY), oldScope = f.host().getSnapshot().sessionId;
    await f.click('Close session'); await f.click('Read again');
    assert.notEqual(f.host().getSnapshot().sessionId, oldScope); assert.equal(f.section().querySelector('.hs-profile-preview'), null);
    assert.equal(f.settings().get(f.api.IMPORTED_POLLING_KEY), old); assert.ok(f.draftRow('pollingRate'));
    assert.equal(f.findButton('Apply to device', f.draftRow('pollingRate')).disabled, true);
    assert.match(f.draftRow('pollingRate').textContent, /device or session changed/);
    assert.deepEqual(plain(f.calls()), [['cancel'], ['disconnect']], 'only the explicit Close session closes I/O');
  } finally { await f.close(); }
});

test('same-ID browser devices isolate drafts and a late Apply cannot change the selected device or consume its draft', async () => {
  const a = mouse('Same mouse'), b = mouse('Same mouse'), f = await fixture({ device: a });
  try {
    await f.load({ dpi: { x: 1200 }, pollingRate: 500 }); await f.stage(['dpi', 'pollingRate']);
    const pending = deferred(), submitted = f.settings(a).get(f.api.IMPORTED_POLLING_KEY); f.sessions[0].pendingWrite = pending;
    await f.click('Apply to device', f.draftRow('pollingRate'));
    assert.equal(f.host(a).getSnapshot().phase.kind, 'busy');
    await f.render(b); await f.tools();
    assert.equal(f.section().querySelector('.hs-profile-preview'), null); assert.equal(f.draftRow('dpi'), null); assert.equal(f.settings(b).size, 0);
    await f.load({ pollingRate: 125 }); await f.stage(['pollingRate']);
    const bDraft = f.settings(b).get(f.api.IMPORTED_POLLING_KEY);
    // A newer edit in A's retained Map must also survive the old submitted completion.
    const aState = f.host(a).getSnapshot();
    await f.act(() => f.api.rememberSettingDraft(f.settings(a), f.api.IMPORTED_POLLING_KEY, f.api.settingDraftScope(aState.state, aState.sessionId), 1000, 125));
    const newer = f.settings(a).get(f.api.IMPORTED_POLLING_KEY); assert.notEqual(newer, submitted);
    const result = f.sessions[0].snapshot(); result.pollingRate.current = result.telemetry.pollingRateHz = 500;
    await f.act(() => pending.resolve(result)); await f.tick();
    assert.equal(f.host(b).getSnapshot().state.pollingRate.current, 1000); assert.equal(f.settings(b).get(f.api.IMPORTED_POLLING_KEY), bDraft);
    assert.equal(f.settings(a).get(f.api.IMPORTED_POLLING_KEY), newer); assert.equal(newer.value, 125);
    assert.equal(f.draftRow('pollingRate').querySelector('select').value, '125');
    assert.deepEqual(plain(f.calls()), [['setPollingRate', 500]]);
    await f.render(a); await f.tools(); assert.ok(f.draftRow('dpi')); assert.equal(f.draftRow('pollingRate').querySelector('select').value, '125');
  } finally { await f.close(); }
});

test('latest FileReader result wins in reverse completion order and a rejected latest read cannot resurrect an older file', async () => {
  const f = await fixture();
  try {
    const first = await f.load({ pollingRate: 500 }, { complete: false });
    const second = await f.choose('newest.json', JSON.stringify(documentFor({ pollingRate: 125 })), { complete: false });
    await f.act(() => second.succeed(JSON.stringify(documentFor({ pollingRate: 125 }))));
    await f.act(() => first.succeed(JSON.stringify(documentFor({ pollingRate: 500 }))));
    assert.match(f.section().querySelector('.hs-profile-source').textContent, /newest.json/);
    assert.equal(f.row('pollingRate').children[2].textContent, '125 Hz');
    const older = await f.load({ dpi: { x: 1200 } }, { complete: false });
    const latest = await f.load({ pollingRate: 500 }, { complete: false }); await f.act(() => latest.fail());
    assert.match(f.section().querySelector('[role=alert]').textContent, /could not be read/);
    await f.act(() => older.succeed(JSON.stringify(documentFor({ dpi: { x: 1200 } }))));
    assert.equal(f.section().querySelector('.hs-profile-preview'), null); assert.equal(f.settings().size, 0); assert.deepEqual(f.calls(), []);
  } finally { await f.close(); }
});

test('cancel, closing the preview, destination changes and unmount invalidate pending FileReader completions', async () => {
  const f = await fixture();
  try {
    const cancelled = await f.load({ dpi: { x: 1200 } }, { complete: false }); await f.click('Cancel reading', f.section());
    await f.act(() => cancelled.succeed(JSON.stringify(documentFor({ dpi: { x: 1200 } })))); assert.equal(f.row('dpi'), null);
    await f.load({ pollingRate: 500 }); await f.click('Close preview', f.section()); assert.equal(f.row('pollingRate'), null);
    const oldDestination = await f.load({ pollingRate: 500 }, { complete: false });
    // A destination profile change is published only by an explicit fresh read.
    const session = f.sessions[0], snapshot = session.snapshot;
    session.snapshot = () => ({ ...snapshot.call(session), settingsTarget: 'another-profile' });
    await f.click('Refresh settings'); await f.act(() => oldDestination.succeed(JSON.stringify(documentFor({ pollingRate: 500 }))));
    assert.equal(f.section().querySelector('.hs-profile-preview'), null);
    const oldDevice = await f.load({ pollingRate: 500 }, { complete: false }); await f.render(mouse('Same mouse')); await f.tools();
    await f.act(() => oldDevice.succeed(JSON.stringify(documentFor({ pollingRate: 500 })))); assert.equal(f.section().querySelector('.hs-profile-preview'), null);
    const unmounted = await f.load({ pollingRate: 125 }, { complete: false }); await f.act(() => f.api.unmount());
    await f.act(() => unmounted.succeed(JSON.stringify(documentFor({ pollingRate: 125 })))); assert.equal(f.w.document.querySelector('.hs-profile'), null);
    assert.deepEqual(f.calls(), []);
  } finally { await f.close(); }
});

test('file boundary rejects oversized and forged-authority input while retaining existing raw drafts without I/O', async () => {
  const f = await fixture();
  try {
    await f.editDpi(''); const prior = plain(f.dpi().getSnapshot().cells);
    const oversized = await f.choose('large.json', '{}', { size: 65537 }); assert.equal(oversized, undefined, 'reject metadata size before starting a read');
    assert.match(f.section().querySelector('[role=alert]').textContent, /maximum is 64 KB/);
    const raw = JSON.stringify(documentFor({ pollingRate: 500 }));
    await f.choose('forged.json', raw.replace('"settings":{', '"settings":{"activeDpiStage":2,'));
    assert.match(f.section().querySelector('[role=alert]').textContent, /unsupported field: settings.activeDpiStage/);
    const unicode = JSON.stringify(documentFor({ pollingRate: 500 }, { model: '中'.repeat(200) }));
    const tooManyBytes = unicode + ' '.repeat(65537 - Buffer.byteLength(unicode));
    assert.ok(tooManyBytes.length < 65536);
    await f.choose('unicode.json', tooManyBytes, { size: 1 });
    assert.match(f.section().querySelector('[role=alert]').textContent, /maximum is 64 KB/, 'parser independently bounds decoded UTF-8 text');
    assert.deepEqual(plain(f.dpi().getSnapshot().cells), prior); assert.equal(f.settings().size, 0); assert.deepEqual(f.calls(), []);
  } finally { await f.close(); }
});


test('driver chunk failure explains localized reload recovery without constructing, retrying or reloading automatically', async () => {
  for (const [locale, label, guidance, draftWarning] of [
    ['en', 'Reload page', /Check your connection, then reload this page and select the device again/, /Reloading clears drafts/],
    ['zh', '重新载入页面', /请检查网络后重新载入页面，再选择设备/, /重新载入会清除本页草稿/],
  ]) {
    const failure = Object.assign(new Error('Fixture stale chunk'), { code: 'MOUSE_DRIVER_LOAD_FAILED' });
    const f = await fixture({ loadFailure: failure, locale });
    try {
      await f.tick();
      assert.equal(f.sessions.length, 0, 'the failed code load never reaches the protocol constructor');
      assert.equal(f.host().getSnapshot().phase.kind, 'closed');
      const alert = f.w.document.querySelector('.hs-statusbar [role=alert]'); assert.ok(alert);
      for (const selector of ['[data-hardware-controls]', '.hs-technical']) {
        const controls = f.w.document.querySelector(selector);
        assert.ok(controls && (alert.compareDocumentPosition(controls) & f.w.Node.DOCUMENT_POSITION_FOLLOWING), `status precedes ${selector}`);
      }
      assert.match(alert.textContent, guidance); assert.match(alert.textContent, draftWarning);
      assert.doesNotMatch(alert.textContent, /Fixture stale chunk/, 'raw implementation errors are not the recovery guidance');
      const labels = [...f.w.document.querySelectorAll('button')].map(button => button.textContent.trim());
      assert.ok(labels.includes(label));
      for (const retry of ['Read again', 'Read settings again', '重新读取', '重新读取设置']) assert.equal(labels.includes(retry), false, retry);
      assert.equal(f.findButton(label).disabled, false); assert.equal(f.section(), null);
      await f.tick(); await f.tick();
      assert.equal(f.w.fakeHid.loads.length, 1, 'rendering recovery never retries the failed chunk');
      assert.equal(f.w.fakeHid.loads[0].options.confirmRead, true);
      assert.deepEqual(f.calls(), []);
      // close() also rejects jsdom navigation errors, so an automatic reload fails this case.
    } finally { await f.close(); }
  }
});
