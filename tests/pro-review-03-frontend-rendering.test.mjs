import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile: false, appType: 'custom', resolve: {alias: {'@': root}}, esbuild: {jsx: 'automatic'}, optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {CompatibilityCatalog} = await vite.ssrLoadModule('/components/compatibility-catalog.tsx');
const {HardwareControls, canApplyHardwareValue} = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const records = (await Promise.all(['openmouse-catalog', 'vendor-catalog'].map(async name => {
  const source = JSON.parse(await readFile(new URL(`../data/upstream/${name}.json`, import.meta.url), 'utf8'));
  return source.records.map(record => ({...record, sourceId: source.id}));
}))).flat();
const initialData = {devices: records, stats: {devices: records.length, sources: 2, upstreamVerified: 0, mouseLabValidated: 0}, pagination: {offset: 0, limit: records.length, total: records.length, hasMore: false}, hardwareControlAvailable: false};

test('collapsed catalog retains brand summaries without rendering hidden model matrices', () => {
  const start = performance.now();
  const html = renderToStaticMarkup(React.createElement(CompatibilityCatalog, {initialData}));
  const metrics = {sourceRecords: records.length, brands: (html.match(/class="compatibility-brand-group"/g) ?? []).length, modelRows: (html.match(/class="compatibility-record"/g) ?? []).length, bytes: Buffer.byteLength(html), renderMilliseconds: +(performance.now() - start).toFixed(3)};
  console.log('FRONTEND_CATALOG_METRICS', JSON.stringify(metrics));
  assert.ok(metrics.brands > 10, 'real offline catalog fixture');
  assert.equal(metrics.modelRows, 0);
  assert.equal((html.match(/class="compatibility-table"/g) ?? []).length, 0);
  assert.match(html, /compatibility-search/);
});

const renderSleep = seconds => {
  // koone-session.ts preserves raw seconds but supplies editable minutes only
  // when seconds is a 60-second multiple in [60,1800]. 37 is a read-only value.
  const state = {adapterId: 'koone-wired-config', model: 'KO-ONE', protocolVersion: 'CompX', hardwareVerified: false, writeMode: 'experimental-device', telemetry: {sleepTimeoutSeconds: seconds}};
  const html = renderToStaticMarkup(React.createElement(HardwareControls, {state, connected: true, initialTab: 'power', onApply() {throw new Error('SSR cannot write');}}));
  assert.equal(canApplyHardwareValue(state, 'sleepTimeout', 1), false);
  return html;
};

test('observed non-minute sleep seconds remain visible without granting a setter', () => {
  const html = renderSleep(37);
  assert.match(html, /37 (?:秒|sec)/);
  assert.match(html, /只读|Read-only/);
  assert.doesNotMatch(html, /type="number"[^>]*value="37"/);
});

test('observed disabled sleep is distinct from an unread value', () => {
  assert.match(renderSleep(null), /关闭|Off/);
  const unread = renderSleep(undefined);
  assert.doesNotMatch(unread, /自动休眠|Automatic sleep/);
});
