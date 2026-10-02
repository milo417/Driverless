import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { visibleMarkup } from './helpers/visible-markup.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { createEndgameSession } = await vite.ssrLoadModule('/lib/protocols/endgame-session.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const channel = () => ({
  usagePage: 0xff01,
  usage: 2,
  inputReports: [],
  outputReports: [],
  children: [],
  featureReports: [
    { reportId: 0xa0, items: [{ reportSize: 8, reportCount: 1040 }] },
    { reportId: 0xa1, items: [{ reportSize: 8, reportCount: 63 }] }
  ]
});
class ReadFixture extends EventTarget {
  vendorId = 0x3367;
  productId = 0x1978;
  collections = [channel()];
  opened = false;
  sends = 0;
  tuning = 0;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 0xa1);
    assert.equal(bytes[0], 0x12);
    this.sends++;
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0xa0);
    const bytes = new Uint8Array(1040);
    bytes[0] = 1;
    const body = bytes.subarray(15, 1039);
    body[5] = 8;
    body[9] = 1;
    body[11] = this.tuning;
    body[14] = 1;
    new DataView(body.buffer, body.byteOffset, body.byteLength).setUint16(36, 800, true);
    new DataView(body.buffer, body.byteOffset, body.byteLength).setUint16(38, 800, true);
    return new DataView(bytes.buffer);
  }
}
const neverWrite = () => assert.fail('Rendering a setting group must not write');
const render = (state, extra = {}) =>
  visibleMarkup(
    renderToStaticMarkup(
      React.createElement(HardwareControls, {
        ...hardwareControlsProps(),
        state,
        connected: true,
        initialTab: 'performance',
        onApply: neverWrite,
        onApplyCommand: neverWrite,
        ...extra
      })
    )
  );
test('native v2 session groups render through the unified panel with the observed enum selection', async () => {
  const d = new ReadFixture();
  d.tuning = 0xa9;
  const s = createEndgameSession(d, { timeoutMs: 1000 });
  try {
    const state = await s.connect(),
      sends = d.sends,
      html = render(state);
    assert.match(html, /CPI 降档调节/);
    assert.match(html, /平滑调节/);
    for (const text of ['强制关闭', '仅轻度计时', '仅中度计时', '默认', '关闭波纹抑制', '开启波纹抑制'])
      assert.ok(html.includes(text), text);
    assert.match(html, /aria-pressed="true"[^>]*>强制关闭<\/button>/);
    assert.match(html, /aria-pressed="true"[^>]*>开启波纹抑制<\/button>/);
    assert.doesNotMatch(html, /tab-macros|tab-buttons|NaN|undefined/);
    assert.equal(d.sends, sends);
  } finally {
    await s.disconnect();
  }
});
test('unknown smoothing hides only that group and read-only mode locks the remaining choices', async () => {
  const d = new ReadFixture();
  d.tuning = 0xb3;
  const s = createEndgameSession(d, { timeoutMs: 1000 });
  try {
    const state = await s.connect(),
      html = render(state);
    assert.match(html, /CPI 降档调节/);
    assert.doesNotMatch(html, /平滑调节/);
    const locked = render({ ...state, writeMode: 'read-only' });
    const modeButtons = (locked.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || []).filter(button =>
      /仅轻度计时|仅中度计时|>默认<|>强制关闭</.test(button)
    );
    assert.equal(modeButtons.length, 4);
    assert.ok(modeButtons.every(button => button.includes('disabled=""')));
    assert.equal(d.sends, 2);
  } finally {
    await s.disconnect();
  }
});
