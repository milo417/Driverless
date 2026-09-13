import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile: false, appType: 'custom', resolve: {alias: {'@': root}}, optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {PanelShell, handlePanelCatalogNavigation} = await vite.ssrLoadModule('/components/panel/panel-shell.tsx');
const {DevicePanel} = await vite.ssrLoadModule('/components/device-panel.tsx');

function click(overrides = {}) {
  return {
    button: 0, detail: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false,
    currentTarget: {target: '', hasAttribute: () => false},
    preventDefault() { this.defaultPrevented = true; },
    ...overrides,
  };
}

test('the demo has its own content scope and an always-visible catalog link in the header', () => {
  const html = renderToStaticMarkup(React.createElement(DevicePanel, {initialDemo: true, active: true, onNavigate() {}, onSubmitted() {throw Error('Rendering must not submit');}}));
  const header = html.split('</header>')[0];
  assert.match(header, /class="panel-shell__catalog-link" href="\/devices"[^>]*>设备支持<\/a>/);
  assert.match(header, /配置演示/);
  assert.doesNotMatch(header, />Panel</);
  assert.match(html, /class="device-workspace device-workspace--configured device-workspace--demo"/);
  assert.equal((html.match(/演示 · 仅当前页面/g) || []).length, 1);
  assert.doesNotMatch(html, /data-hardware-controls="true"/);
});

test('ordinary mouse clicks and keyboard link activation use the state-preserving catalog callback', () => {
  for (const overrides of [{}, {detail: 0}, {currentTarget: {target: '_self', hasAttribute: () => false}}]) {
    const event = click(overrides);
    let navigations = 0;
    handlePanelCatalogNavigation(event, () => {navigations++;});
    assert.equal(event.defaultPrevented, true);
    assert.equal(navigations, 1);
  }
});

test('modified clicks, nonprimary buttons and native link targets are not intercepted', () => {
  for (const overrides of [
    {metaKey: true}, {ctrlKey: true}, {shiftKey: true}, {altKey: true}, {button: 1}, {button: 2},
    {defaultPrevented: true}, {currentTarget: {target: '_blank', hasAttribute: () => false}},
    {currentTarget: {target: '', hasAttribute: name => name === 'download'}},
  ]) {
    const event = click(overrides);
    const wasPrevented = event.defaultPrevented;
    handlePanelCatalogNavigation(event, () => {throw Error('Native navigation must be preserved');});
    assert.equal(event.defaultPrevented, wasPrevented);
  }
});

test('without a workspace callback the catalog entry remains an ordinary working link', () => {
  const event = click();
  handlePanelCatalogNavigation(event);
  assert.equal(event.defaultPrevented, false);
  const html = renderToStaticMarkup(React.createElement(PanelShell, {title: 'Standalone panel'}, 'Settings'));
  assert.match(html.split('</header>')[0], /class="panel-shell__catalog-link" href="\/devices"/);
});
