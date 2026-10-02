import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const { canApplyHardwareValue } = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');

const renderSleep = seconds => {
  // koone-session.ts preserves raw seconds but supplies editable minutes only
  // when seconds is a 60-second multiple in [60,1800]. 37 is a read-only value.
  const state = {
    adapterId: 'koone-wired-config',
    model: 'KO-ONE',
    protocolVersion: 'CompX',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    telemetry: { sleepTimeoutSeconds: seconds }
  };
  const html = renderToStaticMarkup(
    React.createElement(HardwareControls, {
      ...hardwareControlsProps(),
      state,
      connected: true,
      initialTab: 'power',
      onApply() {
        throw new Error('SSR cannot write');
      }
    })
  );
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
