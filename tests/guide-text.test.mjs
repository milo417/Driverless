// The guide's save rules, and that they are the rules the controls follow.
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
const { Guide } = await vite.ssrLoadModule('/components/guide.tsx');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { english } = await vite.ssrLoadModule('/lib/messages.ts');

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('the guide says switches and choices apply on click and forms need Save', async () => {
  const html = text(renderToStaticMarkup(React.createElement(Guide)));
  assert.match(html, /单独的开关和选项按钮（如回报率、当前 DPI 档位）点击后立即写入鼠标/);
  assert.match(html, /带「保存」或「应用」按钮的内容（如输入的 DPI 数值、按键动作、放在一组里的多项设置）要点这个按钮才会写入/);
  assert.match(html, /改完设置要保存吗？/);
  // The old text promised a separate confirmation for every write and no changes to the mouse.
  assert.doesNotMatch(html, /每次写入都需另行确认|不会修改鼠标设置|写入另行确认|只读取设备结构/);
  // Folded answers are rendered only once opened: read the one about saving from the source.
  const source = await readFile(new URL('../components/guide.tsx', import.meta.url), 'utf8');
  assert.match(source, /单独的开关和选项按钮点击即写入，不需要再保存；旁边有「保存」或「应用」按钮的，要点这个按钮才会写入，只改输入框不会发送任何内容。/);
  assert.doesNotMatch(source, /每次写入都需另行确认/);
  // Every text of the guide has its English.
  const keys = [...source.matchAll(/\bt\("([^"]+)"\)/g), ...source.matchAll(/(?:title|copy):'([^']+)'/g)].map(match => match[1]);
  assert.ok(keys.length > 20);
  for (const key of keys) assert.ok(english[key], `English for ${key}`);
  assert.match(english[keys.find(key => key.startsWith('连接后会自动读取'))], /A switch or a choice button on its own, such as polling rate or the active DPI stage, is written to the mouse as soon as you click it\. Anything with a Save or Apply button/);
});

test('the controls follow those rules: no Save beside a switch or a choice, Save beside a typed value', () => {
  const state = {
    adapterId: 'fixture', model: 'Fixture', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device',
    pollingRate: { current: 1000, options: [500, 1000] },
    motionSync: { current: true },
    debounce: { current: 5, min: 0, max: 30, step: 1 },
    telemetry: { pollingRateHz: 1000 },
  };
  const html = renderToStaticMarkup(React.createElement(HardwareControls, { state, connected: true, onApply() { throw new Error('SSR must not write'); } }));
  const rows = html.split('<div class="mc-row" role="group"').slice(1);
  const row = title => rows.find(markup => markup.includes(`>${title}</h4>`));
  assert.ok(row('回报率') && row('Motion Sync') && row('按键去抖'));
  assert.match(row('回报率'), />1,000 Hz<\/button>/);
  assert.doesNotMatch(row('回报率'), />保存<\/button>/);
  assert.match(row('Motion Sync'), /role="switch"/);
  assert.doesNotMatch(row('Motion Sync'), />保存<\/button>/);
  assert.match(row('按键去抖'), /type="number"/);
  assert.match(row('按键去抖'), />保存<\/button>/);
});
