import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { AulaMemoryDevice } from './helpers/aula-memory-device.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { createAulaSession } = await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');

for (const readOnly of [false, true])
  test(`AULA stage-only control renders in Performance, ${readOnly ? 'disabled without profile' : 'editable with profile'}`, async () => {
    const d = new AulaMemoryDevice();
    d.scalar(2, 6);
    d.scalar(4, 2);
    d.failedProfile = readOnly;
    const s = createAulaSession(d, { timeoutMs: 100 });
    try {
      const state = await s.connect();
      const dom = new JSDOM(
        renderToStaticMarkup(
          React.createElement(HardwareControls, {
            ...hardwareControlsProps(),
            state,
            connected: true,
            initialTab: 'performance'
          })
        )
      );
      const section = [...dom.window.document.querySelectorAll('.mc-section')].find(node =>
        node.textContent.includes('当前 DPI 档位')
      );
      assert.ok(section, 'actual session group must render in Performance');
      const choices = [...section.querySelectorAll('button[aria-pressed]')];
      assert.deepEqual(
        choices.map(button => button.textContent),
        ['1', '2', '3', '4', '5', '6']
      );
      assert.equal(choices[2].getAttribute('aria-pressed'), 'true');
      assert.ok(choices.every(button => button.disabled === readOnly));
      assert.equal(state.dpi, undefined);
      assert.equal(state.telemetry.dpiStages, undefined);
      assert.equal(d.writes().length, 0);
      dom.window.close();
    } finally {
      await s.disconnect();
    }
  });
