import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { mount } from './helpers/component-hook-harness.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const labels = await vite.ssrLoadModule('/lib/keyboard-readback-label.ts');
const layoutLib = await vite.ssrLoadModule('/lib/keyboard-layout.ts');
const snapshotLib = await vite.ssrLoadModule('/lib/keyboard-snapshot.ts');
const { KeyboardCanvas, KeyboardDraftRecovery } = await vite.ssrLoadModule(
  '/components/keyboard-workbench.tsx'
);
const { KeyboardSnapshotComparison } = await vite.ssrLoadModule(
  '/components/keyboard-snapshot-comparison.tsx'
);
const { KeyboardAssignmentSearch } = await vite.ssrLoadModule('/components/keyboard-assignment-search.tsx');
const context = { adapterId: 'vial-keyboard', vial: { protocolVersion: 6 }, layerCount: 32 };
const raw = code => layoutLib.keycodeLabel(code);
const display = (code, state) => labels.vial6LayerAction(code, state)?.label ?? raw(code);

test('Vial 6 recognizes the exact MO/TG endpoints and examples, never neighboring operations', () => {
  for (const [code, expected] of [
    [0x521f, '0x521F'],
    [0x5220, 'MO(0)'],
    [0x5221, 'MO(1)'],
    [0x523f, 'MO(31)'],
    [0x5240, '0x5240'],
    [0x525f, '0x525F'],
    [0x5260, 'TG(0)'],
    [0x5262, 'TG(2)'],
    [0x527f, 'TG(31)'],
    [0x5280, '0x5280']
  ])
    assert.equal(display(code, context), expected);
  assert.deepEqual(labels.vial6LayerAction(0x5262, context), {
    label: 'TG(2)',
    hex: '0x5262',
    action: 'toggle',
    layer: 2
  });
  for (const code of [undefined, 4, 224, 0, 1, 0x5101, 0x5301, 0x7c00])
    assert.equal(display(code, context), raw(code));
  for (const code of [NaN, Infinity, -1, 0x5221 + 0.5, 65536])
    assert.equal(labels.vial6LayerAction(code, context), null);
  assert.equal(raw(0x5221), '0x5221', 'Default formatter remains context-free');
});

test('only nested Vial 6 on the Vial adapter interprets values within the read layer count', () => {
  for (const state of [
    undefined,
    null,
    {},
    { ...context, adapterId: 'via-keyboard', protocolVersion: 6 },
    { ...context, adapterId: 'demo' },
    { ...context, vial: undefined, protocolVersion: 6 },
    ...[0, 1, 2, 3, 4, 5, 7, 99, undefined, '6'].map(protocolVersion => ({
      ...context,
      vial: { protocolVersion }
    })),
    ...[undefined, 0, -1, 2.5, NaN].map(layerCount => ({ ...context, layerCount }))
  ]) {
    assert.equal(display(0x5221, state), '0x5221');
    assert.equal(display(0x5262, state), '0x5262');
    assert.equal(display(4, state), 'A');
  }
  for (const protocolVersion of [6, 9, 13, 99])
    assert.equal(
      display(0x5221, { ...context, protocolVersion }),
      'MO(1)',
      'Top-level VIA version is ignored'
    );
  assert.equal(display(0x5220, { ...context, layerCount: 1 }), 'MO(0)');
  assert.equal(display(0x5221, { ...context, layerCount: 1 }), '0x5221');
  assert.equal(display(0x5262, { ...context, layerCount: 2 }), '0x5262');
  assert.equal(display(0x5262, { ...context, layerCount: 3 }), 'TG(2)');
});

test('board buttons retain accessible raw hex and default context leaves advanced values raw', () => {
  const layout = layoutLib.resolveKeyboardLayout(layoutLib.parseKeyboardLayout({}, { rows: 1, cols: 3 }), {
    kind: 'matrix',
    choices: []
  });
  for (const en of [false, true]) {
    const props = {
      layout,
      keymap: [[0x5221, 0x5262, 0x523f]],
      selected: { row: 0, col: 0 },
      onSelect() {},
      en
    };
    const document = new JSDOM(
      renderToStaticMarkup(
        React.createElement(KeyboardCanvas, {
          ...props,
          readbackContext: { ...context, layerCount: 3 }
        })
      )
    ).window.document;
    const keys = [...document.querySelectorAll('button')];
    assert.deepEqual(
      keys.map(key => key.textContent),
      ['MO(1)', 'TG(2)', '0x523F']
    );
    assert.match(keys[0].getAttribute('aria-label'), /MO\(1\) · 0x5221 · Vial 6/);
    assert.match(keys[1].getAttribute('aria-label'), /TG\(2\) · 0x5262 · Vial 6/);
    assert.equal(keys[0].getAttribute('aria-pressed'), 'true');
    assert.equal(keys[0].getAttribute('tabindex'), null, 'Native button remains keyboard focusable');
    const defaultHtml = renderToStaticMarkup(React.createElement(KeyboardCanvas, props));
    assert.doesNotMatch(defaultHtml, /MO\(|TG\(|Vial 6/);
    assert.match(defaultHtml, />0x5221<\/span>/);
  }
});

async function readbackWorkbench(en = true, changes = {}, initialDemo = false) {
  const calls = [],
    exports = [];
  const definition = { name: 'Label fixture', matrix: { rows: 1, cols: 3 } };
  const current = {
    ...context,
    layerCount: 3,
    protocolVersion: 9,
    model: definition.name,
    definition,
    matrix: definition.matrix,
    keymap: [[[0x5221, 0x5262, 0x5223]], [[1, 1, 1]], [[0, 0, 0]]],
    hardwareVerified: false,
    writeMode: 'experimental-persistent',
    ...changes
  };
  class Session extends EventTarget {
    async connect() {
      calls.push('connect');
      return current;
    }
    async read() {
      calls.push('read');
      return current;
    }
    async setKeycode(...args) {
      calls.push(['write', ...args]);
      return current;
    }
    async disconnect() {
      calls.push('disconnect');
    }
    cancel() {
      calls.push('cancel');
    }
  }
  const closing = new Set();
  const icon = () => React.createElement('svg');
  const h = await mount(
    'components/keyboard-workbench.tsx',
    'KeyboardContent',
    { initialDemo },
    {
      '@/lib/keyboard-readback-label': labels,
      '@/lib/keyboard-layout': {
        ...layoutLib,
        ...(initialDemo ? { createDemoKeymap: () => current.keymap } : {})
      },
      '@/lib/keyboard-snapshot': snapshotLib,
      '@/lib/i18n': { useI18n: () => ({ locale: en ? 'en' : 'zh' }) },
      '@/lib/hid': {
        getHid: () => ({
          requestDevice: async () => {
            calls.push('requestDevice');
            return [{}];
          }
        }),
        downloadJson: value => exports.push(value)
      },
      '@/lib/protocols/via-session': {
        parseViaDefinition: raw => raw,
        matchViaDevice: () => true,
        matchVialDevice: () => true,
        createViaSession: () => new Session(),
        createVialSession: () => new Session()
      },
      '@/lib/protocols/keyboard-session-cleanup': {
        retainedKeyboardSessions: () => closing,
        closeRetainedKeyboardSessions: async () => {}
      },
      '@/components/site/site-header': { SiteHeader: () => null },
      '@/components/ui/button': {
        Button: ({ children, ...props }) => React.createElement('button', props, children)
      },
      '@/components/keyboard-snapshot-comparison': { KeyboardSnapshotComparison },
      '@/components/keyboard-assignment-search': { KeyboardAssignmentSearch },
      'lucide-react': new Proxy({}, { get: () => icon })
    }
  );
  assert.deepEqual(h.stubbedComponentImports, []);
  const dom = () => new JSDOM(renderToStaticMarkup(h.flush())).window.document;
  const button = text =>
    h.find(node => Array.isArray(node.props?.children) && node.props.children.includes(text));
  if (!initialDemo) {
    button(en ? 'Connect Vial' : '连接 Vial').props.onClick();
    await h.settle();
    assert.deepEqual(calls, ['requestDevice', 'connect']);
  }
  calls.length = 0;
  return Object.assign(h, { dom, button, calls, exports, current });
}

test('actual connected current preview is bilingual, raw-visible, and rendering/selection make zero session calls', async () => {
  for (const en of [true, false]) {
    const h = await readbackWorkbench(en);
    try {
      let document = h.dom();
      assert.equal(document.querySelector('.kw-change-preview strong').textContent, 'MO(1) · 0x5221');
      assert.match(
        document.querySelector('.kw-layer-action-note').textContent,
        en ? /Vial 6 interpretation: while held, enables layer 1/ : /Vial 6 编码解读：按住时启用层 1/
      );
      h.find(node => node.props?.title === 'KC_C').props.onClick();
      document = h.dom();
      assert.deepEqual(
        [...document.querySelectorAll('.kw-change-preview strong')].map(item => item.textContent),
        ['MO(1) · 0x5221', 'C'],
        'The existing basic target preview retains its original label'
      );
      const canvas = h.find(node => node.type?.name === 'KeyboardCanvas');
      canvas.props.onSelect(canvas.props.layout.keys[1]);
      document = h.dom();
      assert.equal(document.querySelector('.kw-change-preview strong').textContent, 'TG(2) · 0x5262');
      assert.match(
        document.querySelector('.kw-layer-action-note').textContent,
        en ? /toggles layer 2/ : /切换层 2/
      );
      canvas.props.onSelect(canvas.props.layout.keys[2]);
      document = h.dom();
      assert.equal(document.querySelector('.kw-change-preview strong').textContent, '0x5223');
      assert.equal(document.querySelector('.kw-layer-action-note'), null);
      assert.equal(document.querySelectorAll('.kw-options button').length, layoutLib.KEYCODE_OPTIONS.length);
      assert.ok(
        [...document.querySelectorAll('.kw-options button')].every(
          key => !/MO\(|TG\(|0x52/.test(key.textContent)
        )
      );
      assert.deepEqual(h.calls, []);
      h.button(en ? 'Export' : '导出键位').props.onClick();
      assert.deepEqual(h.exports[0].keymap, h.current.keymap);
      assert.equal(h.exports[0].keymap[0][0][0], 0x5221);
      assert.equal(h.exports[0].hardwareVerified, false);
      assert.equal(h.exports[0].schemaVersion, 1);
      assert.deepEqual(h.calls, []);
    } finally {
      h.unmount();
    }
  }
});

test('actual demo and unsupported connected context retain the original current preview', async () => {
  for (const [changes, demo] of [
    [{}, true],
    [{ vial: undefined }, false],
    [{ vial: { protocolVersion: 5 } }, false],
    [{ vial: { protocolVersion: 7 } }, false]
  ]) {
    const h = await readbackWorkbench(true, changes, demo);
    try {
      const document = h.dom();
      assert.equal(document.querySelector('.kw-change-preview strong').textContent, '0x5221');
      assert.equal(document.querySelector('.kw-layer-action-note'), null);
      assert.doesNotMatch(document.querySelector('.kw-board').textContent, /MO\(|TG\(/);
      assert.deepEqual(h.calls, []);
    } finally {
      h.unmount();
    }
  }
});

test('saved comparison columns and retained draft targets keep raw advanced values without borrowed context', () => {
  const snapshot = snapshotLib.parseKeyboardSnapshot({
    schemaVersion: 1,
    kind: 'vial-keymap-readback',
    definition: { name: 'Saved', matrix: { rows: 1, cols: 1 } },
    layerCount: 2,
    keymap: [[[0x5221]], [[1]]],
    vial: { protocolVersion: 6 }
  });
  assert.equal(snapshot.vial, undefined, 'File v1 retains no encoding provenance');
  const document = new JSDOM(
    renderToStaticMarkup(
      React.createElement(KeyboardSnapshotComparison, {
        snapshot,
        filename: 'saved.json',
        model: 'Vial 6',
        readback: { ...context, matrix: snapshot.matrix, layerCount: 2, keymap: [[[0x5261]], [[1]]] },
        layer: 0,
        onLayer() {},
        onRemove() {},
        updating: false,
        en: true
      })
    )
  ).window.document;
  const cells = [...document.querySelectorAll('tbody td')].map(cell => cell.textContent);
  assert.deepEqual(cells, ['0', '0', '0', '0x5221', '0x5261']);
  const retained = renderToStaticMarkup(
    React.createElement(KeyboardDraftRecovery, {
      draft: { model: 'Earlier Vial 6', sessionId: 1, layer: 0, row: 0, col: 0, before: 4, target: 0x5221 },
      currentSessionId: 2,
      en: true,
      onDismiss() {}
    })
  );
  assert.match(retained, /<strong>0x5221<\/strong>/);
  assert.doesNotMatch(retained, /MO\(1\)/);
});
