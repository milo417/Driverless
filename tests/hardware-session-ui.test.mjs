import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { visibleMarkup } from './helpers/visible-markup.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ appType: 'custom', configFile: false, root, resolve: { alias: { '@': root } }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { HardwareSession, ReadOnlyTelemetry, hardwareSessionPhaseLabel, hardwareSessionErrorMessage, performHardwareWrite, observeHardwareWriteProgress, hostEventText, hostStatusPhase } = await vite.ssrLoadModule('/components/hardware-session.tsx');
const { HardwareControls, canApplyHardwareValue } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { acceptsHardwareStatus } = await vite.ssrLoadModule('/components/device-panel.tsx');
const { snapshotDevice } = await vite.ssrLoadModule('/lib/hid.ts');
const { closeRetainedMouseSessions, retainedMouseSessionsFor } = await vite.ssrLoadModule('/lib/protocols/session-cleanup.ts');
const reports = [{ reportId: 0x11, items: [{ reportSize: 8, reportCount: 19 }] }];
const knownDevice = { vendorId: 0x046d, productId: 0xc084, productName: 'G203', collections: [{ usagePage: 0xff00, usage: 0x02, children: [], inputReports: reports, outputReports: reports, featureReports: [] }] };
const unknownDevice = { ...knownDevice, vendorId: 0x1234, productId: 0x4321 };
const render = (device, extra = {}) => renderToStaticMarkup(React.createElement(HardwareSession, { device, snapshot: snapshotDevice(device), connected: true, reportedSupport: null, onStatusChange() {}, ...extra }));
const renderControls = (state = null, extra = {}) => visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls, { state, connected: true, onApply() { throw new Error('SSR must not write'); }, ...extra })));
const mainContent = html => html.split('<details class="hs-technical">')[0];
const inputs = html => html.match(/<(?:input|select)\b[^>]*>/g) || [];
const buttons = html => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || [];
const stageButtons = html => buttons(html).filter(button => /aria-label="档位 \d+，[^\"]+ DPI"/.test(button));
const choiceButtons = (html, label) => buttons(html.match(new RegExp(`<div[^>]*role="group"[^>]*aria-label="${label}"[^>]*>[\\s\\S]*?<\\/div>`))?.[0] ?? '');
const dpiSection = html => html.match(/<section\b[^>]*><div[^>]*><h3[^>]*>DPI<\/h3>[\s\S]*?<\/section>/)?.[0] ?? '';
const dpiSave = html => buttons(dpiSection(html)).find(button => />保存<\/button>/.test(button));
function atStage(state, stage) {
  const row = state.telemetry.dpiStages[stage - 1];
  return { ...state, ...(state.dpi ? { dpi: { ...state.dpi, current: row.x } } : {}),
    ...(state.activeDpiStage ? { activeDpiStage: { ...state.activeDpiStage, current: stage } } : {}),
    telemetry: { ...state.telemetry, activeStage: stage, dpiX: row.x, dpiY: row.y } };
}
const fixture = {
  adapterId: 'koone-r11', model: 'KO-ONE', protocolVersion: 'CompX', hardwareVerified: true, writeMode: 'experimental-device',
  dpi: { current: 1600, min: 100, max: 26000, step: 100 },
  pollingRate: { current: 1000, options: [125, 250, 500, 1000, 2000, 4000, 8000] },
  telemetry: { dpiX: 1600, dpiY: 1600, dpiStages: [{ x: 400, y: 400 }, { x: 800, y: 800 }, { x: 1600, y: 1600 }], activeStage: 3, pollingRateHz: 1000, activeProfile: 0, batteryPercent: 37, firmware: '11.4' },
};

test('a failed session close blocks replacement until an explicit retry releases it', async () => {
  const closed = [];
  let fail = true;
  const prior = { async disconnect() { closed.push('prior'); if (fail) throw new Error('Close refused'); } };
  const later = { async disconnect() { closed.push('later'); } };
  const pending = new Set([prior, later]);
  let replacementOpened = false;
  const reopen = async () => { await closeRetainedMouseSessions(pending); replacementOpened = true; };
  await assert.rejects(reopen(), /Close refused/);
  assert.equal(replacementOpened, false);
  assert.deepEqual([...pending], [prior, later]);
  assert.deepEqual(closed, ['prior']);
  fail = false;
  await reopen();
  assert.equal(replacementOpened, true);
  assert.equal(pending.size, 0);
  assert.deepEqual(closed, ['prior', 'prior', 'later']);
  await closeRetainedMouseSessions(pending);
  assert.deepEqual(closed, ['prior', 'prior', 'later']);
});

test('a remounted device can retry its retained session without closing another device', async () => {
  const device = {};
  const otherDevice = {};
  let fail = true;
  let closes = 0;
  const prior = { async disconnect() { closes++; if (fail) throw new Error('Close pending'); } };
  retainedMouseSessionsFor(device).add(prior);
  await assert.rejects(closeRetainedMouseSessions(retainedMouseSessionsFor(device)), /Close pending/);
  // A new component instance obtains its state again from the device object.
  const remounted = retainedMouseSessionsFor(device);
  assert.equal(remounted.has(prior), true);
  assert.equal(retainedMouseSessionsFor(otherDevice).size, 0);
  await closeRetainedMouseSessions(retainedMouseSessionsFor(otherDevice));
  assert.equal(closes, 1);
  fail = false;
  await closeRetainedMouseSessions(remounted);
  assert.equal(closes, 2);
  assert.equal(retainedMouseSessionsFor(device).size, 0);
});

test('a matched adapter waits for actual readback before showing settings', () => {
  const html = render(knownDevice);
  const main = mainContent(html);
  assert.equal((main.match(/role="tab"/g) || []).length, 0);
  assert.match(main, /读取设备后，将显示可用设置/);
  assert.doesNotMatch(main, /应用 DPI|应用回报率|宏编辑器|灯光效果/);
  assert.ok(inputs(main).every(input => input.includes('disabled=""')));
  assert.doesNotMatch(main, /实验性|审阅修改|适配器|logitech-hidpp|回读证据|type="number"[^>]*value="\d/);
  assert.match(html, /<details class="hs-technical">/);
  assert.match(html, /logitech-hidpp20-wired/);
});

test('unknown and descriptor-mismatched interfaces explain the failure without fabricated settings', () => {
  const gwolvesReceiver = { ...unknownDevice, vendorId: 0x33e4, productId: 0x5617, productName: 'G-Wolves HTX Ultra 8K Receiver-N' };
  for (const device of [unknownDevice, gwolvesReceiver, { ...knownDevice, collections: [{ ...knownDevice.collections[0], usagePage: 1 }] }]) {
    const html = render(device);
    const main = mainContent(html);
    assert.equal((main.match(/role="tab"/g) || []).length, 0);
    assert.equal(inputs(main).length, 0);
    assert.match(main, /role="status"/);
    assert.match(main, /当前接口没有可用的设置适配器/);
    assert.match(main, /USB 设备已选择，但 Driverless 无法读取此接口的设置/);
    assert.ok(main.indexOf('当前接口没有可用的设置适配器') < main.indexOf('data-hardware-controls="true"'));
    assert.doesNotMatch(main, /实验性|连接并读取设置|待实机验证/);
    assert.match(html, /查询本身不会创建上报/);
    assert.match(html, /disabled=""[^>]*>[\s\S]*?查询候选型号/);
  }
});

test('top status labels distinguish USB selection, protocol progress and terminal outcomes', () => {
  const expected = {
    'usb-selected':['USB 已选择','USB selected'], reading:['正在读取设置','Reading settings'], ready:['设置读取成功','Settings ready'],
    applying:['正在应用设置','Applying settings'], unsupported:['当前接口未适配','Interface not adapted'], failed:['设置操作未完成','Settings operation failed'],
    checking:['检查当前设置','Checking current settings'], sending:['发送修改','Sending changes'], verifying:['回读确认','Verifying readback'],
    closing:['正在关闭设置会话','Closing settings session'], closed:['设置会话已关闭','Settings session closed'],
  };
  for (const [phase, labels] of Object.entries(expected)) {
    assert.equal(hardwareSessionPhaseLabel(phase, 'zh'), labels[0]);
    assert.equal(hardwareSessionPhaseLabel(phase, 'en'), labels[1]);
  }
});

test('write progress exposes real phases without treating a sent write or readback start as success', () => {
  const current = new EventTarget();
  const context = { alive: true, generation: 7, session: current, operation: 'write' };
  const seen = [];
  let status = 'applying';
  const stop = observeHardwareWriteProgress(current, 7, () => context, phase => { status = phase; seen.push(phase); });
  const emit = phase => current.dispatchEvent(new CustomEvent('writephasechange', { detail: phase }));
  assert.equal(status, 'applying', 'A session without phase events retains the generic fallback');
  for (const phase of ['checking', 'sending', 'verifying']) {
    emit(phase);
    assert.equal(status, phase);
    assert.notEqual(status, 'ready');
  }
  for (const invalid of ['ready', 'failed', 'applying', null, { phase: 'checking' }]) emit(invalid);
  assert.deepEqual(seen, ['checking', 'sending', 'verifying']);
  stop();
  status = 'ready'; // Only the completed action, outside this observer, accepts readback.
  emit('checking');
  assert.equal(status, 'ready');
});

test('stale write events cannot replace failure, a newer action or a replacement device', () => {
  const current = new EventTarget();
  const context = { alive: true, generation: 7, session: current, operation: 'write' };
  let status = 'failed';
  const stop = observeHardwareWriteProgress(current, 7, () => context, phase => { status = phase; });
  const emit = () => current.dispatchEvent(new CustomEvent('writephasechange', { detail: 'verifying' }));
  for (const [key, value] of [['alive', false], ['generation', 8], ['session', new EventTarget()], ['operation', 'close'], ['operation', null]]) {
    const before = context[key];
    context[key] = value;
    emit();
    assert.equal(status, 'failed', `An invalid ${key} must suppress the event`);
    context[key] = before;
  }
  stop();
});

test('write progress cleanup removes its listener and suppresses already queued callbacks', () => {
  class TrackedSession extends EventTarget {
    listener;
    listeners = new Set();
    addEventListener(type, listener, options) {
      if (type === 'writephasechange') { this.listener = listener; this.listeners.add(listener); }
      return super.addEventListener(type, listener, options);
    }
    removeEventListener(type, listener, options) {
      if (type === 'writephasechange') this.listeners.delete(listener);
      return super.removeEventListener(type, listener, options);
    }
  }
  const current = new TrackedSession();
  const context = { alive: true, generation: 1, session: current, operation: 'write' };
  const phases = [];
  const stop = observeHardwareWriteProgress(current, 1, () => context, phase => phases.push(phase));
  assert.equal(current.listeners.size, 1);
  current.dispatchEvent(new CustomEvent('writephasechange', { detail: 'sending' }));
  assert.deepEqual(phases, ['sending']);
  stop();
  stop();
  assert.equal(current.listeners.size, 0);
  const late = new CustomEvent('writephasechange', { detail: 'verifying' });
  current.dispatchEvent(late);
  current.listener(late);
  assert.deepEqual(phases, ['sending']);
});

test('only the current connected device epoch can update the top hardware status', () => {
  const currentDevice = {};
  const replacement = {};
  assert.equal(acceptsHardwareStatus(4, 4, currentDevice, currentDevice, false), true);
  assert.equal(acceptsHardwareStatus(5, 4, currentDevice, currentDevice, false), false);
  assert.equal(acceptsHardwareStatus(4, 4, replacement, currentDevice, false), false);
  assert.equal(acceptsHardwareStatus(4, 4, currentDevice, currentDevice, true), false);
});

test('unavailable categories never show blank editors or invented device features', () => {
  for (const initialTab of ['performance', 'buttons', 'macros', 'lighting', 'power', 'config']) {
    const html = renderControls(null, { initialTab });
    assert.match(html, /读取设备后，将显示可用设置/);
    assert.equal((html.match(/role="tab"/g) || []).length, 0);
    assert.equal(inputs(html).length, 0);
    assert.doesNotMatch(html, /宏编辑器|配置管理|灯光效果|value="(?:800|1600|1000|50|100|#ffffff)"|演示/);
  }
});

test('a current-DPI-only capability shows all stored slots and one editable current-slot field', () => {
  const html = renderControls(fixture);
  const dpiFields = inputs(html).filter(input => input.includes('type="number"') && input.includes('DPI'));
  assert.equal(dpiFields.length, 1);
  assert.match(dpiFields[0], /aria-label="档位 3 DPI"/);
  assert.match(dpiFields[0], /value="1600"/);
  assert.doesNotMatch(dpiFields[0], /disabled=""/);
  const stages = stageButtons(html);
  assert.equal(stages.length, 3);
  for (const [index, value] of [400, 800, 1600].entries()) assert.match(stages[index], new RegExp(`档位 ${index + 1}，${value} DPI`));
  assert.match(stages[2], /aria-pressed="true"/);
  assert.ok(stages.every(button => !button.includes('disabled=""')), 'Read-only slots can still be selected for viewing');
  assert.match(html, /档位切换暂不可用/);
  assert.equal(canApplyHardwareValue(fixture, 'activeDpiStage', 1), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpiStage', 500, 1), false);
  assert.doesNotMatch(html, /确认真实设备写入|审阅修改|实验性/);
  assert.match(choiceButtons(html, '回报率').find(button => button.includes('aria-pressed="true"')), />1,000 Hz<\/button>/);
});

test('disconnected and busy controls are disabled, and disconnection removes current read values', () => {
  for (const extra of [{ connected: false }, { busy: true }]) {
    const html = renderControls(fixture, extra);
    assert.equal((html.match(/role="tab"/g) || []).length, extra.connected === false ? 0 : 3);
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    if (extra.connected === false) assert.doesNotMatch(html, /value="(?:400|800|1600|1000)"/);
  }
  assert.match(render(knownDevice, { connected: false }), /设备已断开，设置操作已停止/);
});

test('a failed readback retains explicitly stale settings without enabling another write', () => {
  for (const connected of [false, true]) {
    const html = renderControls(fixture, { connected, readbackStale: true, navigation: 'sidebar' });
    assert.match(html, /aria-label="上次读取的设置"/);
    assert.match(html, /data-readback-stale="true"/);
    assert.equal((html.match(/role="tab"/g) || []).length, 3);
    assert.match(html, /value="1600"/);
    assert.match(choiceButtons(html, '回报率').find(button => button.includes('aria-pressed="true"')), />1,000 Hz<\/button>/);
    assert.ok(inputs(html).length > 0);
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    for (const button of buttons(html).filter(button => !button.includes('role="tab"'))) assert.match(button, /disabled=""/);
    assert.doesNotMatch(html, /连接鼠标以查看设置|读取设备后，将显示可用设置/);
  }
  assert.match(renderControls(null, { readbackStale: true }), /data-empty="true"/);
});

test('Finalmouse readback errors explain requested and observed values in both languages', () => {
  const error = Object.assign(new Error('protocol diagnostic'), {code: 'FINALMOUSE_READBACK_MISMATCH', setting: 'dpi', expected: 1200, observed: 800});
  assert.match(hardwareSessionErrorMessage(error, 'zh'), /DPI 回读未确认：目标 1200，设备返回 800/);
  assert.match(hardwareSessionErrorMessage(error, 'en'), /DPI readback is unconfirmed: requested 1200, device returned 800/);
  const rate = Object.assign(new Error('protocol diagnostic'), {code: error.code, setting: 'polling-rate', expected: 2000, observed: 1000});
  assert.match(hardwareSessionErrorMessage(rate, 'zh'), /回报率 回读未确认：目标 2000 Hz，设备返回 1000 Hz/);
  assert.match(hardwareSessionErrorMessage(rate, 'en'), /Polling rate readback is unconfirmed: requested 2000 Hz, device returned 1000 Hz/);
  assert.equal(hardwareSessionErrorMessage(new Error('Transport closed'), 'zh'), 'Transport closed');
  assert.match(hardwareSessionErrorMessage(new Error('Finalmouse setting readback mismatch.'), 'zh'), /设备返回的设置值与目标不一致/);
});
test('linked-axis DPI actions disclose both axes while independent-Y Pulsar keeps its behavior', () => {
  for (const adapterId of ['razer-viper-v4-config','compx-page-config','atk-eeprom-config','vgn-eeprom-config','gwolves-htx-config']) {
    const html=renderControls({...fixture,adapterId,dpi:{...fixture.dpi,axes:'xy'},telemetry:{...fixture.telemetry,dpiY:850,dpiStages:[{x:1600,y:850}],activeStage:1}});
    assert.match(dpiSection(html),/>X \/ Y 轴<\/label>/);
    assert.match(dpiSection(html),/>Y 850<\/span>/);
  }
  for (const state of [{...fixture,adapterId:'pulsar-vmouse-config'},{...fixture,adapterId:'compx-page-config',writeMode:'read-only'}]) {
    assert.doesNotMatch(renderControls(state),/X、Y 灵敏度同时设为输入值/);
  }
});

test('read-only sessions show only reported values while retaining unavailable editable controls', () => {
  const readonly = { ...fixture, dpi: undefined, pollingRate: undefined, writeMode: 'read-only' };
  const html = renderControls(readonly);
  assert.match(html, /value="1600"/);
  assert.match(choiceButtons(html, '回报率').find(button => button.includes('aria-pressed="true"')), />1,000 Hz<\/button>/);
  assert.ok(inputs(html).every(input => input.includes('disabled=""')));
  assert.equal(stageButtons(html).length, 3);
  assert.match(dpiSave(html), /disabled=""/);
  assert.match(html, /档位切换暂不可用/);
  const device = { vendorId: 0x373e, productId: 0x001d, productName: 'Receiver', collections: [{ usagePage: 0xffff, usage: 0, children: [], inputReports: [], outputReports: [], featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }] }] };
  const session = render(device);
  assert.match(session, /compx-page-config/);
  assert.doesNotMatch(mainContent(session), /实验性只读|接收器连接的实际型号仍需核验/);
});

test('DPI and polling write validation reject unsupported, noninteger and out-of-range values', () => {
  assert.equal(canApplyHardwareValue(fixture, 'dpi', 1700), true);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', 1750), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', 26100), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', Number.NaN), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', -100), false);
  assert.equal(canApplyHardwareValue(fixture, 'pollingRate', 500), true);
  assert.equal(canApplyHardwareValue(fixture, 'pollingRate', 750), false);
  assert.equal(canApplyHardwareValue(null, 'dpi', 1600), false);
  assert.equal(canApplyHardwareValue({ ...fixture, writeMode: 'read-only' }, 'dpi', 1700), false);
  assert.equal(canApplyHardwareValue({ ...fixture, dpi: undefined }, 'dpi', 1700), false);
  const discrete = { ...fixture, dpi: { ...fixture.dpi, values: [400, 800, 1600] } };
  assert.equal(canApplyHardwareValue(discrete, 'dpi', 800), true);
  assert.equal(canApplyHardwareValue(discrete, 'dpi', 1700), false);
});

test('power and profile tabs preserve real zero values and never invent an unread battery', () => {
  const zeroBattery = { ...fixture, telemetry: { ...fixture.telemetry, batteryPercent: 0 } };
  assert.match(renderControls(zeroBattery, { initialTab: 'power' }), /0%/);
  const unavailable = renderControls({ ...fixture, telemetry: { ...fixture.telemetry, batteryPercent: null } }, { initialTab: 'power' });
  assert.doesNotMatch(unavailable, />\d+%/);
  const config = renderControls(fixture, { initialTab: 'config' });
  assert.match(config, /配置编号<\/dt><dd>0<\/dd>/);
  assert.match(config, /11\.4/);
});

test('report evidence remains in technical details and rejects executable source URLs', () => {
  const support = { fingerprint: 'a'.repeat(64), status: 'catalog-candidate', knownDescriptor: true, candidates: [
    { id: 'test-1', sourceId: 'test', brand: 'Example', model: 'Mouse One', protocol: 'unverified', sourceUrl: 'https://example.com/evidence', upstreamStatus: 'unknown' },
    { id: 'test-2', sourceId: 'test', brand: 'Example', model: 'Mouse Two', protocol: 'unverified', sourceUrl: 'javascript:alert(1)', upstreamStatus: 'unknown' },
  ] };
  const html = render(unknownDevice, { reportedSupport: support });
  assert.match(html, /Example Mouse One/);
  assert.match(html, /href="https:\/\/example.com\/evidence"/);
  assert.match(html, /目录线索，未授权控制/);
  assert.match(html, /数据库中已有相同描述指纹/);
  assert.doesNotMatch(html, /javascript:/);
  assert.doesNotMatch(mainContent(html), /Example Mouse|目录线索|查询型号/);
});

test('pairing help is collapsed and keeps RF pairing separate from WebHID permission', () => {
  const html = render(unknownDevice);
  assert.match(html, /不会把鼠标与接收器配对/);
  assert.match(html, /对码命令保持关闭/);
  assert.match(html, /Bolt 工具不适用于 LIGHTSPEED/);
  assert.match(html, /https:\/\/bbb.pulsar.gg\//);
  assert.match(html, /https:\/\/logiwebconnect.com\//);
  assert.doesNotMatch(mainContent(html), /接收器对码|LIGHTSPEED/);
});

test('auto read and direct Apply preserve session ownership, validation, cancellation and protocol consent', async () => {
  const source = await readFile(new URL('../components/hardware-session.tsx', import.meta.url), 'utf8');
  const tools = await readFile(new URL('../components/hardware-session-tools.tsx', import.meta.url), 'utf8');
  const status = await readFile(new URL('../components/hardware-session-status.tsx', import.meta.url), 'utf8');
  const actions = await readFile(new URL('../lib/protocols/control-actions.ts', import.meta.url), 'utf8');
  // The session lifecycle moved into lib/device-app/session-host.ts; its ownership,
  // cancellation and stale-result rules are tested behaviorally in tests/device-session-host.test.mjs.
  assert.match(source, /deviceHostFor\(device, \{ load: target => loadMouseSessionFactory\(target, \{ confirmRead: true \}\) \}\)/);
  assert.match(source, /if \(!host \|\| !connected\) return/);
  assert.match(source, /host\.reviveAfterUnplug\(\) \|\| host\.getSnapshot\(\)\.phase\.kind === 'idle'/);
  assert.match(source, /!canDispatchHardwareWrite\(state, current, kind, value, stage\)/);
  assert.match(actions, /setDpi\(value, \{ confirm: true \}\)/);
  assert.match(actions, /setPollingRate\(value, \{ confirm: true \}\)/);
  assert.doesNotMatch(source + tools + status, /\.cancel\(\)/, 'the view never cancels a session; unmounting must not interrupt a write');
  assert.match(tools, /const result = await api<SupportMatch>\('\/support\/match'/);
  assert.match(hostEventText({ kind: 'session-ended', interruptedWrite: true }, 'zh').notice, /设置操作未完成，请重新连接并读取设备确认当前值/);
  const empty = { phase: { kind: 'idle' }, state: null, sessionId: 'unread', event: null, outcomes: [] };
  assert.equal(hostStatusPhase(empty, true), 'usb-selected'); assert.equal(hostStatusPhase(empty, false), 'unsupported');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'busy', operation: 'write', step: null } }, true), 'applying');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'busy', operation: 'write', step: 'verifying' } }, true), 'verifying');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'busy', operation: 'read', step: null } }, true), 'reading');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'ready' } }, true), 'ready');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'needs-read' } }, true), 'failed');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'closed', by: 'session-ended' } }, true), 'failed');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'closed', by: 'user' } }, true), 'closed');
  assert.equal(hostStatusPhase({ ...empty, phase: { kind: 'closed', by: 'user' }, event: { kind: 'close-failed', cause: new Error('x') } }, true), 'failed');
  assert.doesNotMatch(source + tools + status + actions, /writeConsent|<Dialog|requestDevice\(|getDevices\(/);
  const parent = await readFile(new URL('../components/device-panel.tsx', import.meta.url), 'utf8');
  assert.match(parent, /\+\+sessionEpochRef\.current/);
  assert.match(parent, /demo \? <MouseControls/);
  // The device tab's visibility no longer decides whether the session exists.
  assert.match(parent, /!identificationOnly && device \? <HardwareSession/);
  assert.match(parent, /visible=\{active\}/);
  assert.doesNotMatch(parent, /device && active \? <HardwareSession/);
  const research = await readFile(new URL('../components/panel/device-research.tsx', import.meta.url), 'utf8');
  assert.match(parent, /<DeviceResearch/);
  assert.ok(research.indexOf('<div className="device-technical__body">') < research.indexOf('id="hid-interface"'));
  assert.match(parent, /matchRuntimeAdapter\(device\) !== null/);
  assert.match(research, /<ProtocolCapturePanel/);
  assert.doesNotMatch(parent, /<ProtocolCapturePanel|id="hid-interface"/);
  assert.match(parent, /acceptsHardwareStatus\(sessionEpochRef\.current, sessionEpoch, selectedDeviceRef\.current, device, disconnectedRef\.current\)/);
  assert.match(parent, /disconnectedRef\.current/);
  assert.match(parent, /hidDeviceIncludes\(selectedDeviceRef\.current,/);
  assert.match(parent, /onStatusChange=\{handleHardwareStatus\}/);
});

test('Y-only DPI readback remains visible without inventing X or enabling editing', () => {
  const telemetry = { dpiY: 1600 };
  const summary = renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry }));
  assert.match(summary, /<dt>DPI Y<\/dt><dd>1600<\/dd>/);
  assert.doesNotMatch(summary, /DPI X|1600 \/ 1600/);
  const state = { adapterId: 'partial-xy', model: 'Partial X/Y reader', protocolVersion: 'read-only', writeMode: 'read-only', hardwareVerified: false, telemetry };
  const performance = renderControls(state);
  assert.match(dpiSection(performance), /Y 1,600/);
  assert.ok(inputs(dpiSection(performance)).every(input => input.includes('disabled=""')));
  assert.doesNotMatch(dpiSection(performance), /value="1600"/);
  const config = renderControls(state, { initialTab: 'config' });
  assert.match(config, /<dt>DPI Y<\/dt><dd>1600<\/dd>/);
});

test('partial readback renders only returned fields and handles unavailable battery', () => {
  const renderTelemetry = telemetry => renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry }));
  const finalmouse = renderTelemetry({ dpiX: 800, dpiY: 800, pollingRateHz: 1000 });
  assert.match(finalmouse, /800 \/ 800/);
  assert.match(finalmouse, /1000 Hz/);
  assert.doesNotMatch(finalmouse, /电量|固件|活动档位|设备返回的 DPI 档位/);
  const unavailable = renderTelemetry({ batteryPercent: null });
  assert.match(unavailable, /设备尚未提供/);
  assert.doesNotMatch(unavailable, /%/);
  const emptyBattery = renderTelemetry({ batteryPercent: 0, activeProfile: 0 });
  assert.match(emptyBattery, /0%/);
  assert.match(emptyBattery, /配置/);
});

const performanceFixture = {
  ...fixture,
  dpi: { ...fixture.dpi, editableStages: [1, 2, 3] },
  liftOffDistance: { current: 1, options: [0.7, 1, 2] },
  debounce: { current: 5, min: 0, max: 30, step: 1 },
  activeDpiStage: { current: 3, options: [1, 2, 3] },
};

test('verified performance capabilities enable only reported LOD, debounce and stage choices', () => {
  const html = renderControls(performanceFixture);
  const lod = choiceButtons(html, '标称停止高度');
  assert.equal(lod.length, 3);
  for (const [index, value] of [0.7, 1, 2].entries()) assert.match(lod[index], new RegExp(`>${value} mm<\\/button>`));
  assert.match(lod[1], /aria-pressed="true"/);
  assert.ok(lod.every(button => !button.includes('disabled=""')));
  assert.doesNotMatch(html, /应用 LOD|<select/); assert.match(html, /aria-label="应用去抖"/);
  const stages = stageButtons(html);
  assert.equal(stages.length, 3); assert.ok(stages.every(button => !button.includes('disabled=""')));
  assert.match(stages[2], /aria-pressed="true"/);
  assert.ok(inputs(html).some(input => input.includes('value="5"') && input.includes('max="30"') && !input.includes('disabled=""')));
  const subsetState = { ...performanceFixture, activeDpiStage: { current: 3, options: [2, 3] } };
  assert.equal(stageButtons(renderControls(subsetState)).length, 3, 'Every observed slot remains inspectable');
  assert.equal(canApplyHardwareValue(subsetState, 'activeDpiStage', 1), false);
  assert.equal(canApplyHardwareValue(subsetState, 'activeDpiStage', 2), true);
});

test('shared LOD renders named levels for any driver without inventing millimeter measurements', () => {
  for (const adapterId of ['ninjutso-sora-v2','future-mouse-driver']) {
    const named = {...performanceFixture,adapterId,liftOffDistance:{current:1,options:[0,1,2],levels:{0:'ultra-low',1:'low',2:'medium'}}};
    const html = renderControls(named);
    const options = choiceButtons(html, '停止追踪等级');
    assert.equal(options.length, 3);
    for (const [index, label] of ['超低', '低', '中'].entries()) assert.match(options[index], new RegExp(`>${label}<\\/button>`));
    assert.match(options[1], /aria-pressed="true"/);
    assert.doesNotMatch(html, /[012] mm/);
    assert.ok(options.every(button => !button.includes('disabled=""')));
  }
  const millimeters = renderControls({...performanceFixture,liftOffDistance:{current:0.7,options:[0.7,1,2]}});
  assert.match(choiceButtons(millimeters, '标称停止高度')[0], /aria-pressed="true"[^>]*>0\.7 mm<\/button>/);
});

test('one capability-driven control renders stage editing and switching across current and future adapter IDs', () => {
  for (const adapterId of ['compx-page-config', 'razer-mouse-config', 'future-mouse-driver']) {
    const html = renderControls({ ...performanceFixture, adapterId });
    const dpiFields = inputs(html).filter(input => input.includes('type="number"') && input.includes('DPI'));
    const stages = stageButtons(html);
    assert.equal(dpiFields.length, 1, `${adapterId} selected-stage field`);
    assert.match(dpiFields[0], /aria-label="档位 3 DPI"/);
    assert.ok(dpiFields.every(input => !input.includes('disabled=""')), `${adapterId} editable stages`);
    assert.equal(stages.length, 3, `${adapterId} stage selectors`);
    assert.ok(stages.every(button => !button.includes('disabled=""')), `${adapterId} stage selection`);
    assert.equal(buttons(dpiSection(html)).filter(button => />保存<\/button>/.test(button)).length, 1);
    for (const stage of [1, 2, 3]) {
      assert.equal(canApplyHardwareValue({ ...performanceFixture, adapterId }, 'dpiStage', 1700, stage), true);
      assert.equal(canApplyHardwareValue({ ...performanceFixture, adapterId }, 'activeDpiStage', stage), true);
    }
  }

  const telemetryOnly = { ...performanceFixture, adapterId: 'future-mouse-driver', dpi: undefined, activeDpiStage: undefined, liftOffDistance: undefined, debounce: undefined };
  const unavailable = renderControls(telemetryOnly);
  assert.ok(inputs(unavailable).filter(input => input.includes('DPI')).every(input => input.includes('disabled=""')));
  assert.match(dpiSave(unavailable), /disabled=""/);
  assert.equal(stageButtons(unavailable).length, 3);
});

test('linked-axis Save stays enabled when X matches the draft but Y still needs normalization', () => {
  const scalar = { ...fixture, dpi: { ...fixture.dpi, axes: 'xy' }, telemetry: { ...fixture.telemetry, dpiY: 850, dpiStages: fixture.telemetry.dpiStages.map((row, index) => index === 2 ? { x: 1600, y: 850 } : row) } };
  assert.doesNotMatch(dpiSave(renderControls(scalar)), /disabled=""/);
  const scalarEqual = { ...scalar, telemetry: { ...scalar.telemetry, dpiY: 1600, dpiStages: fixture.telemetry.dpiStages } };
  assert.match(dpiSave(renderControls(scalarEqual)), /disabled=""/);
  assert.match(dpiSave(renderControls({ ...scalar, dpi: { ...scalar.dpi, axes: 'x' } })), /disabled=""/);

  const staged = atStage({ ...performanceFixture, dpi: { ...performanceFixture.dpi, axes: 'xy' }, telemetry: { ...performanceFixture.telemetry, dpiStages: performanceFixture.telemetry.dpiStages.map((row, index) => index === 1 ? { x: 800, y: 850 } : row) } }, 2);
  assert.match(inputs(renderControls(staged))[0], /aria-label="档位 2 DPI"/);
  assert.doesNotMatch(dpiSave(renderControls(staged)), /disabled=""/);
  const stagedEqual = atStage({ ...staged, telemetry: { ...staged.telemetry, dpiStages: performanceFixture.telemetry.dpiStages } }, 2);
  assert.match(dpiSave(renderControls(stagedEqual)), /disabled=""/);
});

test('LOD allows exactly advertised fractional millimeters and each new write kind rejects missing or invalid bounds', () => {
  for (const value of [0.7, 1, 2]) assert.equal(canApplyHardwareValue(performanceFixture, 'liftOffDistance', value), true);
  for (const value of [0, 0.8, 1.5, NaN, Infinity]) assert.equal(canApplyHardwareValue(performanceFixture, 'liftOffDistance', value), false);
  for (const value of [0, 5, 30]) assert.equal(canApplyHardwareValue(performanceFixture, 'debounce', value), true);
  for (const value of [-1, 31, 5.5, NaN]) assert.equal(canApplyHardwareValue(performanceFixture, 'debounce', value), false);
  assert.equal(canApplyHardwareValue({ ...performanceFixture, debounce: { current: 5, min: 1, max: 9, step: 2 } }, 'debounce', 6), false);
  assert.equal(canApplyHardwareValue({ ...performanceFixture, debounce: { current: 5, min: 1, max: 9, step: 0 } }, 'debounce', 5), false);
  for (const kind of ['liftOffDistance', 'debounce', 'activeDpiStage']) {
    assert.equal(canApplyHardwareValue({ ...performanceFixture, [kind]: undefined }, kind, 1), false);
    assert.equal(canApplyHardwareValue({ ...performanceFixture, writeMode: 'read-only' }, kind, 1), false);
  }
  for (const value of [0, 4, 1.5, NaN]) assert.equal(canApplyHardwareValue(performanceFixture, 'activeDpiStage', value), false);
  assert.equal(canApplyHardwareValue(performanceFixture, 'activeDpiStage', 2), true);
  assert.equal(canApplyHardwareValue({ ...performanceFixture, telemetry: {} }, 'activeDpiStage', 2), false);
  assert.equal(canApplyHardwareValue(performanceFixture, 'unsupported-setting', 1600), false);
});

test('one selected DPI editor preserves each advertised slot boundary and never enables unadvertised writes', () => {
  const html = renderControls(performanceFixture);
  assert.equal(stageButtons(html).length, 3);
  assert.equal(buttons(dpiSection(html)).filter(button => />保存<\/button>/.test(button)).length, 1);
  const fields = inputs(html).filter(input => input.includes('type="number"') && input.includes('DPI'));
  assert.equal(fields.length, 1); assert.ok(fields.every(input => !input.includes('disabled=""')));
  assert.equal(canApplyHardwareValue(performanceFixture, 'dpiStage', 1700, 1), true);
  for (const stage of [undefined, 0, -1, 4, 1.5, NaN]) assert.equal(canApplyHardwareValue(performanceFixture, 'dpiStage', 1700, stage), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpiStage', 1700, 1), false);
  assert.equal(canApplyHardwareValue(performanceFixture, 'dpiStage', 1750, 1), false);
  const partial = { ...performanceFixture, dpi: { ...fixture.dpi, editableStages: [2, 3] } };
  assert.equal(canApplyHardwareValue(partial, 'dpiStage', 1700, 1), false);
  const partialHtml = renderControls(partial);
  assert.equal(stageButtons(partialHtml).length, 3);
  assert.equal(inputs(partialHtml).find(input => input.includes('aria-label="档位 1 DPI"')), undefined, 'An unselected slot has no duplicate editor');
  const noActive = { ...partial, activeDpiStage: undefined, telemetry: { ...partial.telemetry, activeStage: undefined } };
  assert.match(inputs(renderControls(noActive)).find(input => input.includes('aria-label="档位 1 DPI"')), /disabled=""/);
});

test('new capabilities remain disabled while busy or read-only and disappear on disconnect', () => {
  for (const extra of [{ busy: true }, { connected: false }]) {
    const html = renderControls(performanceFixture, extra);
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    const actions = (html.match(/<button\b[^>]*>/g) || []).filter(button => !button.includes('role="tab"'));
    assert.ok(actions.every(button => button.includes('disabled=""')));
    if (extra.connected === false) assert.doesNotMatch(html, /0\.7 mm|value="5"|应用档位 1 DPI/);
  }
  assert.ok(inputs(renderControls({ ...performanceFixture, writeMode: 'read-only' })).every(input => input.includes('disabled=""')));
  const legacy = renderControls(fixture);
  assert.doesNotMatch(legacy, /0\.7 mm|value="5"/);
  assert.doesNotMatch(legacy, /标称停止高度|去抖时间/);
});

test('direct Apply routes one operation with explicit consent and never writes other stage drafts', async () => {
  const calls = [];
  const session = Object.fromEntries(['setDpi', 'setPollingRate', 'setLiftOffDistance', 'setDebounce', 'setActiveDpiStage', 'setDpiStage'].map(name => [name, async (...args) => { calls.push([name, ...args]); return performanceFixture; }]));
  const cases = [
    ['dpi', 1700, undefined, ['setDpi', 1700, { confirm: true }]],
    ['pollingRate', 500, undefined, ['setPollingRate', 500, { confirm: true }]],
    ['liftOffDistance', 0.7, undefined, ['setLiftOffDistance', 0.7, { confirm: true }]],
    ['debounce', 7, undefined, ['setDebounce', 7, { confirm: true }]],
    ['activeDpiStage', 2, undefined, ['setActiveDpiStage', 2, { confirm: true }]],
    ['dpiStage', 1700, 1, ['setDpiStage', 1, 1700, { confirm: true }]],
  ];
  for (const [kind, value, stage, expected] of cases) {
    calls.length = 0;
    assert.equal(await performHardwareWrite(session, kind, value, stage), performanceFixture);
    assert.deepEqual(calls, [expected]);
  }
  for (const kind of ['liftOffDistance', 'debounce', 'activeDpiStage', 'dpiStage']) {
    calls.length = 0;
    await assert.rejects(performHardwareWrite({ setDpi: session.setDpi, setPollingRate: session.setPollingRate }, kind, 1, 1));
    assert.equal(calls.length, 0);
  }
  await assert.rejects(performHardwareWrite(session, 'dpiStage', 1700));
});

test('scalar writes retain the shared session lock', async () => {
  const sessionSource = await readFile(new URL('../components/hardware-session.tsx', import.meta.url), 'utf8');
  const hostSource = await readFile(new URL('../lib/device-app/session-host.ts', import.meta.url), 'utf8');
  // Every write goes through the host's single-flight lock (behavior: tests/device-session-host.test.mjs).
  assert.match(sessionSource, /session => performHardwareWrite\(session, kind, value, stage\)/);
  assert.match(sessionSource, /await host\.write\(label, action\)/);
  assert.match(hostSource, /if \(this\.busy \|\| !this\.session \|\| this\.snapshot\.phase\.kind !== 'ready'\) return null;/);
});

test('stored DPI drafts survive stale rendering and show conflicts after a fresh external edit', async () => {
  const { createDpiDraftStore, dpiScalarSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const selected = atStage(performanceFixture, 1);
  const store = createDpiDraftStore(), src = dpiScalarSource(selected, 'local', 1);
  store.dispatch({ type: 'edit', source: src, raw: '600' });
  const stale = renderControls(selected, { dpiDraftStore: store, readbackStale: true, connected: false });
  assert.match(inputs(stale).find(input => input.includes('档位 1 DPI')), /disabled=""[^>]*value="600"/);
  const changed = atStage({ ...selected, telemetry: { ...selected.telemetry, dpiStages: selected.telemetry.dpiStages.map((row, i) => i === 0 ? { ...row, x: 1000 } : row) } }, 1);
  const html = renderControls(changed, { dpiDraftStore: store });
  assert.match(inputs(html).find(input => input.includes('档位 1 DPI')), /value="600"/);
  assert.match(html, /设备值或编辑规则已改变/);
  assert.match(html, /采用设备值/);
  assert.match(html, /保留草稿并重新确认/);
  assert.match(dpiSave(html), /disabled=""/);
});

test('native DPI UI uses registered offers even when legacy write capabilities cannot be read', async () => {
  const { createDpiOperationRegistry } = await vite.ssrLoadModule('/lib/protocols/dpi-operations.ts');
  const target = { kind: 'stored-bank', sessionId: 'native', deviceId: 'test', linkId: 'receiver', profileId: '2', bankId: 'dpi' };
  const port = createDpiOperationRegistry({ snapshot: () => ({ observed: { target, enabledSlots: [{ id: '1', stage: 1, x: 800, y: 850 }, { id: '2', stage: 2, x: 653, y: 1600 }] }, revision: { config: '1', capability: '1' }, rules: [{ slotId: '1', axes: 'x-only', domain: { kind: 'values', values: [800, 10000, 10100] } }] }), write() { throw Error('SSR must not write'); } });
  const native = { adapterId: 'fixture', model: 'Mouse', protocolVersion: 'test', writeMode: 'experimental-device', hardwareVerified: false, dpiControl: port.describe() };
  for (const key of ['dpi', 'dpiStageControls', 'dpiTable']) Object.defineProperty(native, key, { get() { throw Error(`Native UI read legacy capability: ${key}`); } });
  const html = renderControls(native, { onApplyDpi() { throw Error('SSR must not write'); } });
  const fields = inputs(html).filter(input => input.includes('type="number"'));
  assert.equal(fields.length, 1);
  assert.match(fields[0], /value="800"/); assert.doesNotMatch(fields[0], /disabled=""/);
  assert.match(fields[0], /step="any"/);
  assert.equal(stageButtons(html).length, 2);
  assert.match(stageButtons(html)[1], /档位 2，653 DPI/);
  assert.doesNotMatch(html, /type="radio"|>当前<\/span>/);
  assert.match(dpiSection(html), />X 轴<\/label>/);
  assert.match(dpiSection(html), />Y 850<\/span>/);
  assert.match(html, /档位切换暂不可用/);
  assert.equal(canApplyHardwareValue(native, 'activeDpiStage', 2), false);
  assert.equal(canApplyHardwareValue(native, 'dpiStage', 800, 2), false);
  native.dpiControl = { ...native.dpiControl, observed: { ...native.dpiControl.observed, activeSlotId: '2' } };
  const unbound = renderControls(native, { onApplyDpi() { throw Error('SSR must not write'); } });
  assert.match(inputs(unbound).find(input => input.includes('type="number"')), /aria-label="档位 2 DPI"[^>]*disabled=""[^>]*value="653"/);
  assert.match(dpiSave(unbound), /disabled=""/);
});

test('a table draft hidden by remote stage removal stays visible in the archive until explicitly re-added', async () => {
  const { createDpiDraftStore, dpiTableSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const before = { ...fixture, dpiTable: { min: 100, max: 26000, step: 100, minStages: 1, maxStages: 6, axes: 'independent' } };
  const store = createDpiDraftStore(), source = dpiTableSource(before, 'session', { stage: 3, axis: 'x' });
  store.dispatch({ type: 'edit', source, raw: '1800' });
  const state = { ...before, telemetry: { ...before.telemetry, activeStage: 1, dpiStages: before.telemetry.dpiStages.slice(0, 2) } };
  const props = { dpiDraftStore: store, dpiSessionId: 'session', onApplyCommand() { throw Error('SSR must not write'); } };
  const archived = renderControls(state, props);
  assert.match(archived, /已隐藏档位的 DPI 草稿/);
  assert.match(archived, /DPI 3 X: 1800/);
  assert.doesNotMatch(archived, /aria-label="档位 3 X"/);
  store.dispatch({ type: 'edit', source: dpiTableSource(state, 'session', 'count'), raw: '3' });
  const visible = renderControls(state, props);
  assert.match(stageButtons(visible).find(button => button.includes('档位 3，')), /档位 3，1800 DPI/);
  assert.match(stageButtons(visible).find(button => button.includes('档位 3，')), />未保存<\/span>/);
  assert.equal(inputs(visible).find(input => input.includes('aria-label="档位 3 X"')), undefined, 'Re-adding a slot preserves its draft without replacing the selected editor');
  assert.doesNotMatch(visible, /hc-dpi-retained/);
});

const advancedFixture = {
  ...performanceFixture,
  motionSync: { current: false }, angleSnapping: { current: false },
  angleTuning: { current: 0, min: -30, max: 30, step: 1 },
  sleepTimeout: { current: 5, min: 1, max: 30, step: 1 },
  telemetry: { ...performanceFixture.telemetry, sleepTimeoutSeconds: 300 },
};

test('device-reported discrete controls render exact debounce and sleep choices', () => {
  const state = {
    ...advancedFixture,
    debounce: { current: 4, min: 0, max: 20, step: 1, values: [0, 1, 2, 4, 8, 15, 20] },
    sleepTimeout: { current: 0.5, min: 0, max: 30, step: 1, values: [0, 1 / 6, 0.5, 1, 5, 10, 30] },
  };
  const performance = renderControls(state);
  const debounce = choiceButtons(performance, '去抖时间');
  assert.equal(debounce.length, 7);
  assert.match(debounce[3], /aria-pressed="true"[^>]*>4 ms<\/button>/);
  assert.doesNotMatch(debounce.join(''), />3 ms<\/button>/);
  const power = renderControls(state, { initialTab: 'power' });
  const sleep = choiceButtons(power, '闲置时间');
  assert.equal(sleep.length, 7);
  for (const label of ['关闭', '10 秒', '30 秒', '1 分钟', '30 分钟']) assert.ok(sleep.some(button => button.endsWith(`>${label}</button>`)), label);
  assert.match(sleep[2], /aria-pressed="true"[^>]*>30 秒<\/button>/);
  assert.doesNotMatch(sleep.join(''), />2 分钟<\/button>/);
  const busy = renderControls(state, { busy: true, initialTab: 'power' });
  assert.ok(choiceButtons(busy, '闲置时间').every(button => button.includes('disabled=""')));
  assert.doesNotMatch(performance + power, /<select/);
});

test('mixed stage axis bindings show the target behavior and do not offer an unbound Y-only change', () => {
  const state = {
    ...performanceFixture,
    dpi: { ...performanceFixture.dpi, axes: 'xy', stageAxes: { 1: 'xy', 2: 'x', 3: 'xy' } },
    telemetry: { ...performanceFixture.telemetry, dpiStages: [{ x: 400, y: 400 }, { x: 800, y: 850 }, { x: 1600, y: 1500 }] },
  };
  const linked = renderControls(atStage(state, 3));
  assert.match(dpiSection(linked), />X \/ Y 轴<\/label>/);
  assert.match(dpiSection(linked), />Y 1,500<\/span>/);
  assert.doesNotMatch(dpiSave(linked), /disabled=""/);
  const xOnly = renderControls(atStage(state, 2));
  assert.match(dpiSection(xOnly), />X 轴<\/label>/);
  assert.match(dpiSection(xOnly), />Y 850<\/span>/);
  assert.equal(inputs(dpiSection(xOnly)).length, 1, 'An X-only operation must not invent a Y editor');
  assert.match(dpiSave(xOnly), /disabled=""/);
});

test('advanced controls preserve actual false and zero values and do not infer missing capabilities', () => {
  const html = renderControls(advancedFixture);
  const toggles = inputs(html).filter(input => input.includes('type="checkbox"'));
  assert.equal(toggles.length, 2);
  for (const toggle of toggles) { assert.match(toggle, /aria-checked="false"/); assert.doesNotMatch(toggle, /disabled=""/); }
  assert.match(html, /点击即应用/);
  const angle = inputs(html).find(input => input.includes('aria-label="调整角度"'));
  assert.match(angle, /value="0"/); assert.match(angle, /min="-30"/); assert.doesNotMatch(angle, /disabled=""/);
  assert.match(html, /应用角度/);
  const power = renderControls(advancedFixture, { initialTab: 'power' });
  const sleep = inputs(power).find(input => input.includes('aria-label="闲置时间"'));
  assert.match(sleep, /value="5"/); assert.doesNotMatch(sleep, /disabled=""/); assert.match(power, /应用休眠时间/);
  const unknown = renderControls(fixture);
  assert.ok(inputs(unknown).filter(input => input.includes('type="checkbox"')).every(input => input.includes('aria-checked="mixed"') && input.includes('disabled=""')));
  assert.equal(inputs(unknown).find(input => input.includes('aria-label="调整角度"')), undefined);
});

test('advanced controls and actions stay disabled while busy, read-only or disconnected', () => {
  for (const [state, extra] of [[advancedFixture, { busy: true }], [advancedFixture, { connected: false }], [{ ...advancedFixture, writeMode: 'read-only' }, {}]]) {
    for (const initialTab of ['performance', 'power']) {
      const html = renderControls(state, { ...extra, initialTab });
      assert.ok(inputs(html).every(input => input.includes('disabled=""')));
      const actions = buttons(html).filter(button => !button.includes('role="tab"') && !stageButtons(html).includes(button));
      assert.ok(actions.every(button => button.includes('disabled=""')));
      if (extra.busy) assert.ok(stageButtons(html).every(button => button.includes('disabled=""')));
      if (extra.connected === false) assert.doesNotMatch(html, /aria-checked="false"|value="5"/);
    }
  }
});

test('toggle guards accept only numeric zero or one and require actual boolean capability state', () => {
  for (const kind of ['motionSync', 'angleSnapping']) {
    for (const value of [0, 1]) assert.equal(canApplyHardwareValue(advancedFixture, kind, value), true);
    for (const value of [-1, 2, 0.5, NaN, Infinity, false, true, '1']) assert.equal(canApplyHardwareValue(advancedFixture, kind, value), false);
    for (const capability of [undefined, {}, { current: 0 }, { current: null }]) assert.equal(canApplyHardwareValue({ ...advancedFixture, [kind]: capability }, kind, 1), false);
    assert.equal(canApplyHardwareValue({ ...advancedFixture, writeMode: 'read-only' }, kind, 1), false);
  }
});

test('angle and sleep values obey their returned ranges and never interpret a sleep sentinel as an editable value', () => {
  for (const value of [-30, 0, 30]) assert.equal(canApplyHardwareValue(advancedFixture, 'angleTuning', value), true);
  for (const value of [-31, 31, 0.5, NaN, Infinity]) assert.equal(canApplyHardwareValue(advancedFixture, 'angleTuning', value), false);
  for (const value of [1, 5, 30]) assert.equal(canApplyHardwareValue(advancedFixture, 'sleepTimeout', value), true);
  for (const value of [0, -1, 31, 5.5, 0xff00, 0xffff, NaN, Infinity]) assert.equal(canApplyHardwareValue(advancedFixture, 'sleepTimeout', value), false);
  for (const kind of ['angleTuning', 'sleepTimeout']) {
    for (const range of [undefined, { current: 1, min: 0, max: 30, step: 0 }, { current: null, min: 0, max: 30, step: 1 }, { current: 5, min: 0, max: Infinity, step: 1 }]) {
      assert.equal(canApplyHardwareValue({ ...advancedFixture, [kind]: range }, kind, 5), false);
    }
  }
  const stepped = { ...advancedFixture, angleTuning: { current: 0, min: -30, max: 30, step: 2 } };
  assert.equal(canApplyHardwareValue(stepped, 'angleTuning', -28), true);
  assert.equal(canApplyHardwareValue(stepped, 'angleTuning', -29), false);
  const off = { ...advancedFixture, sleepTimeout: undefined, telemetry: { ...advancedFixture.telemetry, sleepTimeoutSeconds: null } };
  assert.equal(canApplyHardwareValue(off, 'sleepTimeout', 5), false);
  const power = renderControls(off, { initialTab: 'power' });
  assert.match(power, />关闭<\/span>/);
  assert.match(inputs(power).find(input => input.includes('aria-label="闲置时间"')), /disabled=""[^>]*value=""/);
  assert.doesNotMatch(power, /value="0"|value="5"/);
  const unknown = renderControls({ ...off, telemetry: {} }, { initialTab: 'power' });
  assert.doesNotMatch(unknown, />关闭<\/span>/);
});

test('advanced dispatch performs exactly one optional setter with strict boolean conversion and no fallback', async () => {
  const calls = [];
  const names = ['setMotionSync', 'setAngleSnapping', 'setAngleTuning', 'setSleepTimeout'];
  const session = Object.fromEntries(names.map(name => [name, async (...args) => { calls.push([name, ...args]); return advancedFixture; }]));
  for (const [kind, value, expected] of [
    ['motionSync', 1, ['setMotionSync', true, { confirm: true }]],
    ['motionSync', 0, ['setMotionSync', false, { confirm: true }]],
    ['angleSnapping', 1, ['setAngleSnapping', true, { confirm: true }]],
    ['angleSnapping', 0, ['setAngleSnapping', false, { confirm: true }]],
    ['angleTuning', -5, ['setAngleTuning', -5, { confirm: true }]],
    ['sleepTimeout', 6, ['setSleepTimeout', 6, { confirm: true }]],
  ]) {
    calls.length = 0;
    assert.equal(await performHardwareWrite(session, kind, value), advancedFixture);
    assert.deepEqual(calls, [expected]);
  }
  for (const kind of ['motionSync', 'angleSnapping']) {
    for (const value of [-1, 2, 0.5, NaN, Infinity, true, false, '1']) {
      calls.length = 0; await assert.rejects(performHardwareWrite(session, kind, value)); assert.equal(calls.length, 0);
    }
  }
  for (const kind of ['motionSync', 'angleSnapping', 'angleTuning', 'sleepTimeout']) {
    calls.length = 0;
    await assert.rejects(performHardwareWrite({ setDpi() { calls.push('wrong fallback'); } }, kind, 1));
    assert.equal(calls.length, 0);
  }
});

test('readback captions describe actual settings without asserting only the active DPI stage is editable', () => {
  const html = renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: advancedFixture.telemetry, readOnly: false }));
  assert.match(html, /设置显示设备回读结果/); assert.match(html, /300 秒/);
  assert.doesNotMatch(html, /修改 DPI 会更新当前活动档位/);
  const off = renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: { sleepTimeoutSeconds: null } }));
  assert.match(off, /自动休眠/); assert.match(off, /关闭/);
  const unknown = renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: {} }));
  assert.doesNotMatch(unknown, /自动休眠|关闭/);
});

const buttonFixture = {
  ...advancedFixture,
  buttonMappings: { buttons: [
    { id: 1, current: 1, options: [1] },
    { id: 2, current: 3, options: [1, 2, 3, 4, 5] },
    { id: 3, current: 2, options: [1, 2, 3, 4, 5] },
    { id: 4, current: 5, options: [1, 2, 3, 4, 5] },
    { id: 5, current: 4, options: [1, 2, 3, 4, 5] },
  ] },
};
const selectElements = html => html.match(/<select\b[^>]*>[\s\S]*?<\/select>/g) || [];

test('button mappings display each actual action independently without an unimplemented DPI button', () => {
  const html = renderControls(buttonFixture, { initialTab: 'buttons' });
  const selectors = selectElements(html);
  assert.equal(selectors.length, 5);
  const expected = [[1, '左键'], [3, '中键'], [2, '右键'], [5, '前进'], [4, '后退']];
  expected.forEach(([action, label], index) => {
    assert.match(selectors[index], new RegExp(`<option value="${action}" selected="">${label}</option>`));
    assert.doesNotMatch(selectors[index], /disabled=""/);
  });
  assert.doesNotMatch(html, /DPI 键动作/);
  assert.match(html, /应用侧后键/); assert.match(html, /应用侧前键/);
  assert.doesNotMatch(html, />键盘动作<|>执行宏</);
  assert.equal((selectors[0].match(/<option /g) || []).length, 1); // Runtime protects the sole left-click mapping.
});

test('missing, unknown, busy, read-only and disconnected button mappings never gain defaults or writable rows', () => {
  const unknown = renderControls(fixture, { initialTab: 'buttons' });
  assert.doesNotMatch(unknown, /按键映射|左键动作|侧后键动作/);
  const partial = { ...buttonFixture, buttonMappings: { buttons: buttonFixture.buttonMappings.buttons.filter(button => button.id !== 3) } };
  assert.match(selectElements(renderControls(partial, { initialTab: 'buttons' }))[2], /disabled=""[^>]*>[\s\S]*value=""/);
  for (const [state, extra] of [[buttonFixture, { busy: true }], [buttonFixture, { connected: false }], [{ ...buttonFixture, writeMode: 'read-only' }, {}]]) {
    const html = renderControls(state, { ...extra, initialTab: 'buttons' });
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    const actions = (html.match(/<button\b[^>]*>/g) || []).filter(button => !button.includes('role="tab"'));
    assert.ok(actions.every(button => button.includes('disabled=""')));
  }
});

test('button write guards require the exact physical row, its advertised action, and only basic mouse actions', () => {
  assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 4, 4), true);
  assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 2, 1), false);
  assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 1, 1), true);
  for (const button of [undefined, 0, -1, 6, 1.5, NaN]) assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 2, button), false);
  for (const action of [0, -1, 6, 0x1234, 1.5, NaN, Infinity, true]) assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', action, 4), false);
  assert.equal(canApplyHardwareValue(fixture, 'buttonMapping', 4, 4), false);
  assert.equal(canApplyHardwareValue({ ...buttonFixture, writeMode: 'read-only' }, 'buttonMapping', 4, 4), false);
  const unsupported = { ...buttonFixture, buttonMappings: { buttons: [{ id: 4, current: 99, options: [1, 2, 3, 4, 5, 99] }] } };
  assert.equal(canApplyHardwareValue(unsupported, 'buttonMapping', 4, 4), false);
  assert.match(selectElements(renderControls(unsupported, { initialTab: 'buttons' }))[3], /disabled=""[^>]*>[\s\S]*value=""/);
  const ambiguous = { ...buttonFixture, buttonMappings: { buttons: [buttonFixture.buttonMappings.buttons[3], buttonFixture.buttonMappings.buttons[3]] } };
  assert.equal(canApplyHardwareValue(ambiguous, 'buttonMapping', 4, 4), false);
});

test('per-row button Apply routes only that button and action with consent, without any fallback', async () => {
  const calls = [];
  const session = { async setButtonMapping(...args) { calls.push(args); return buttonFixture; } };
  assert.equal(await performHardwareWrite(session, 'buttonMapping', 5, 4), buttonFixture);
  assert.deepEqual(calls, [[4, 5, { confirm: true }]]);
  calls.length = 0;
  await performHardwareWrite(session, 'buttonMapping', 1, 2);
  assert.deepEqual(calls, [[2, 1, { confirm: true }]]);
  for (const [action, button] of [[5, undefined], [5, 6], [0, 4], [6, 4], [1.5, 4], [5, 0], [5, 1.5]]) {
    calls.length = 0; await assert.rejects(performHardwareWrite(session, 'buttonMapping', action, button)); assert.equal(calls.length, 0);
  }
  await assert.rejects(performHardwareWrite({ setDpi() { throw new Error('Must not fall back'); } }, 'buttonMapping', 5, 4));
});

const storedStageFixture = {
  adapterId:'endgame-op1-config',model:'Endgame',protocolVersion:'fixture',hardwareVerified:false,writeMode:'experimental-device',
  dpiStageControls:{min:50,max:19000,step:50,axes:'xy',stages:[{stage:1,value:400},{stage:2,value:800},{stage:3,value:1600},{stage:4,value:3200}]},
  telemetry:{firmware:'fixture',dpiStages:[{x:400,y:400},{x:800,y:850},{x:1600,y:1600},{x:3200,y:3200}]},
};
test('stored DPI stages remain editable without inventing a current stage or scalar DPI',()=>{
  const html=renderControls(storedStageFixture);
  assert.match(html,/档位切换暂不可用/);
  assert.match(dpiSection(html),/>X \/ Y 轴<\/label>/);
  assert.doesNotMatch(html,/type="radio"|>当前<\/span>/);
  const stages=stageButtons(html);
  assert.equal(stages.length,4);
  assert.match(stages[0],/aria-pressed="true"/);
  assert.ok(stages.every(button=>!button.includes('disabled=""')));
  for(const stage of [1,2,3,4]) {
    assert.match(stages[stage-1],new RegExp(`aria-label="档位 ${stage}，`));
    assert.equal(canApplyHardwareValue(storedStageFixture,'dpiStage',850,stage),true);
  }
  const fields=inputs(html).filter(input=>input.includes('type="number"')&&input.includes('DPI'));
  assert.equal(fields.length,1);assert.ok(fields.every(input=>!input.includes('disabled=""')));
  assert.match(fields[0],/aria-label="档位 1 DPI"[^>]*value="400"/);
  assert.equal(canApplyHardwareValue(storedStageFixture,'dpi',850),false);
  assert.equal(canApplyHardwareValue(storedStageFixture,'activeDpiStage',2),false);
  for(const stage of [undefined,0,5,1.5,NaN]) assert.equal(canApplyHardwareValue(storedStageFixture,'dpiStage',850,stage),false);
  for(const value of [0,825,19050,NaN]) assert.equal(canApplyHardwareValue(storedStageFixture,'dpiStage',value,2),false);
  assert.equal(canApplyHardwareValue({...storedStageFixture,writeMode:'read-only'},'dpiStage',850,2),false);
  const duplicate={...storedStageFixture,dpiStageControls:{...storedStageFixture.dpiStageControls,stages:[{stage:2,value:800},{stage:2,value:1600}]}};
  assert.equal(canApplyHardwareValue(duplicate,'dpiStage',850,2),false);
  const sparseValues={...storedStageFixture,dpiStageControls:{...storedStageFixture.dpiStageControls,values:[400,800,1600]}};
  assert.equal(canApplyHardwareValue(sparseValues,'dpiStage',850,2),false);
  assert.equal(canApplyHardwareValue(sparseValues,'dpiStage',1600,2),true);
});

test('stored editable stages retain explicitly reported stage switching when the current DPI is outside writable steps',()=>{
  const state={...storedStageFixture,adapterId:'future-mouse-driver',
    dpiStageControls:{...storedStageFixture.dpiStageControls,axes:'x',stages:[{stage:1,value:400},{stage:3,value:1600}]},
    activeDpiStage:{current:2,options:[1,2,3]},
    telemetry:{...storedStageFixture.telemetry,activeStage:2,dpiX:653,dpiY:850,dpiStages:[{x:400,y:400},{x:653,y:850},{x:1600,y:1600}]}};
  const html=renderControls(state);
  const stages=stageButtons(html);
  assert.equal(stages.length,3,'The observed active slot must not disappear behind the editable subset');
  assert.match(stages[1],/aria-pressed="true"/);
  assert.match(stages[1],/>当前<\/span>/);
  assert.doesNotMatch(html,/档位切换暂不可用/);
  assert.ok(stages.every(button=>!button.includes('disabled=""')));
  assert.match(inputs(html).find(input=>input.includes('aria-label="档位 2 DPI"')),/disabled=""[^>]*value="653"/);
  for(const stage of [1,3])assert.equal(canApplyHardwareValue(state,'dpiStage',850,stage),true);
  assert.equal(canApplyHardwareValue(state,'dpiStage',800,2),false);
  assert.equal(canApplyHardwareValue(state,'activeDpiStage',1),true);
  assert.equal(canApplyHardwareValue(state,'dpi',800),false);
});
