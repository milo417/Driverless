// The first connection as a user meets it: the unsupported-device result, what
// a session shows without a driver or a device, and the translations behind
// the panel's texts.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { UnsupportedDevice } = await vite.ssrLoadModule('/components/panel/unsupported-device.tsx');
const { HardwareSession } = await vite.ssrLoadModule('/components/hardware-session.tsx');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { SUPPORT_STATUSES } = await vite.ssrLoadModule('/components/compatibility-catalog.tsx');
const { usbSupportStatus } = await vite.ssrLoadModule('/lib/catalog-view.ts');
const { snapshotDevice } = await vite.ssrLoadModule('/lib/hid.ts');
const { english } = await vite.ssrLoadModule('/lib/messages.ts');
const { SCYROX_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/scyrox-candidates.ts');

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = html => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attributes, body]) => ({ label: text(body), disabled: /\bdisabled=""/.test(attributes) }));
const channel = { usagePage: 0xff00, usage: 2, children: [], inputReports: [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }], outputReports: [], featureReports: [] };
const unknownDevice = { vendorId: 0x1209, productId: 0x0001, productName: 'Unknown mouse', collections: [channel] };
const card = (props = {}) => renderToStaticMarkup(React.createElement(UnsupportedDevice, {
  snapshot: snapshotDevice(unknownDevice), interfaceIndex: 0, interfaceCount: 1, support: null, shared: false,
  onShare() {}, onTryAnotherInterface() {}, onBrowseSupported() {}, ...props,
}));

test('an unknown device gets one card: identity, catalog status and the actions it can take', () => {
  const html = card();
  assert.equal((html.match(/data-unsupported-device="true"/g) || []).length, 1);
  assert.match(text(html), /这台设备暂未支持 Driverless 没有向设备发送任何数据。/);
  assert.match(text(html), /设备 Unknown mouse USB 编号 1209:0001 目录状态 暂未支持 目录中没有适配器使用这个 USB 编号/);
  assert.match(html, /data-status="not-adapted"/);
  // One interface: nothing to switch to.
  assert.deepEqual(buttons(html), [{ label: '贡献设备资料', disabled: false }, { label: '查看已支持的鼠标', disabled: false }]);
  assert.doesNotMatch(text(html), /接口 1|连接鼠标|连接你的鼠标/);
});

test('several interfaces add the switch and say which one is shown', () => {
  const html = card({ interfaceIndex: 1, interfaceCount: 3 });
  assert.match(text(html), /1209:0001 接口 2 \/ 3/);
  assert.deepEqual(buttons(html).map(button => button.label), ['贡献设备资料', '尝试其他接口', '查看已支持的鼠标']);
});

test('a listed USB ID on an interface without the settings channel shows the catalog entry and how to reach it', () => {
  const wired = SCYROX_CANDIDATES.find(row => row.connection === 'wired');
  const device = { ...unknownDevice, vendorId: wired.vendorId, productId: wired.productId, collections: [{ ...channel, usagePage: 1 }] };
  const catalog = usbSupportStatus(device.vendorId, device.productId);
  assert.notEqual(catalog.status, 'not-adapted');
  const html = card({ snapshot: snapshotDevice(device), interfaceCount: 2 });
  const label = SUPPORT_STATUSES.find(item => item.value === catalog.status).zh;
  assert.match(text(html), new RegExp(`^当前接口无法读取设置 目录中这个 USB 编号对应 ${catalog.matches[0].model}，但所选接口没有 Driverless 读取设置所需的通道。 可以尝试其他接口`));
  assert.match(text(html), new RegExp(`目录状态 ${label} 已收录为 ${catalog.matches[0].model}`));
  assert.match(html, new RegExp(`data-status="${catalog.status}"`));
});

test('after sharing, the card says so and the share action is done', () => {
  const support = { fingerprint: 'a'.repeat(64), status: 'catalog-candidate', knownDescriptor: false, candidates: [
    { id: '1', sourceId: 's', brand: 'Example', model: 'One', protocol: 'x', sourceUrl: 'https://example.test', upstreamStatus: 'unknown' },
    { id: '2', sourceId: 's', brand: 'Example', model: 'Two', protocol: 'x', sourceUrl: 'https://example.test', upstreamStatus: 'unknown' },
  ] };
  const html = card({ shared: true, support });
  assert.match(text(html), /目录中相同 USB 编号的记录：Example One、Example Two。这些只是研究线索，不会开启设置。/);
  assert.match(text(html), /资料已收到。后续适配进度可以在设备库中查看。/);
  assert.deepEqual(buttons(html)[0], { label: '资料已提交', disabled: true });
});

test('the session shows the given result card when no driver matches, and never asks to connect a mouse', () => {
  const session = extra => renderToStaticMarkup(React.createElement(HardwareSession, {
    device: unknownDevice, snapshot: snapshotDevice(unknownDevice), connected: true, reportedSupport: null, onStatusChange() {},
    deviceTools: React.createElement('div', { 'data-research': true }, 'research'), ...extra,
  }));
  const html = session({ unsupported: React.createElement('section', { 'data-result': true }, 'result card') });
  assert.match(html, /data-result="true"/);
  assert.doesNotMatch(html, /hs-unsupported|当前接口没有可用的设置适配器/);
  assert.doesNotMatch(html, /data-hardware-controls|连接鼠标以查看设置|读取设备后/);
  // The technical details and the research tools stay available, folded under Other settings.
  assert.match(html, /<details class="device-tools-only"><summary>其他设置<\/summary><details class="hs-technical">\s*<summary>连接帮助与型号查询<\/summary>/);
  assert.ok(html.indexOf('data-result') < html.indexOf('device-tools-only'));
  assert.match(html, /data-research="true"/);
  // Unplugged, the card goes and the status line says what happened.
  const unplugged = session({ connected: false, unsupported: React.createElement('section', { 'data-result': true }) });
  assert.doesNotMatch(unplugged, /data-result/);
  assert.match(text(unplugged), /USB 设备已断开，设置操作已停止。/);
  assert.doesNotMatch(unplugged, /role="alert"/);
});

test('settings without a live session show no request to connect a mouse', () => {
  const controls = connected => renderToStaticMarkup(React.createElement(HardwareControls, { state: null, connected, onApply() {} }));
  assert.doesNotMatch(controls(false), /连接鼠标|hc-controls-empty/);
  assert.match(controls(true), /读取设备后，将显示可用设置。/);
});

test('the device panel texts it translates with t() all have English', async () => {
  for (const file of ['components/device-panel.tsx', 'components/panel/device-research.tsx']) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    const keys = [...source.matchAll(/\bt\((?:"([^"]+)"|'([^']+)')\)/g)].map(match => match[1] ?? match[2]);
    assert.ok(keys.length > 10, file);
    for (const key of keys) assert.ok(english[key], `${file}: English for ${key}`);
  }
});
