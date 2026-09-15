import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile: false, appType: 'custom', resolve: {alias: {'@': root}}, optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {SiteHeader, handleWorkspaceNavigation: handlePanelCatalogNavigation} = await vite.ssrLoadModule('/components/site/site-header.tsx');
const {KeyboardWorkbench} = await vite.ssrLoadModule('/components/keyboard-workbench.tsx');
const {Workbench} = await vite.ssrLoadModule('/components/workbench.tsx');

function click(overrides = {}) {
  return {
    button: 0, detail: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false,
    currentTarget: {target: '', hasAttribute: () => false},
    preventDefault() { this.defaultPrevented = true; },
    ...overrides,
  };
}

test('the demo has its own content scope and an always-visible catalog link in the header', () => {
  const html = renderToStaticMarkup(React.createElement(Workbench, {initialDemo: true}));
  const header = html.split('</header>')[0];
  assert.match(header, /href="\/support"/);
  assert.match(html, /配置演示/);
  for (const path of ['mouse', 'support', 'keyboard', 'docs']) assert.match(header, new RegExp(`href="/${path}"`));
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
  const html = renderToStaticMarkup(React.createElement(SiteHeader));
  assert.match(html.split('</header>')[0], /href="\/support"/);
});

test('mouse and keyboard retain the same complete primary navigation', () => {
  for (const Component of [Workbench, KeyboardWorkbench]) {
    const html = renderToStaticMarkup(React.createElement(Component));
    const header = html.split('</header>')[0];
    for (const path of ['mouse', 'support', 'keyboard', 'docs']) assert.match(header, new RegExp(`href="/${path}"`));
    assert.equal((html.match(/class="site-header"/g) || []).length, 1);
    assert.doesNotMatch(html, /class="panel-shell"/);
  }
});
