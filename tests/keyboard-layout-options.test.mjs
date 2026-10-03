import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { mount } from './helpers/component-hook-harness.mjs';
import { ReviewKeyboard } from './helpers/keyboard-draft-review-fixture.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const layoutLib = await vite.ssrLoadModule('/lib/keyboard-layout.ts');
const protocol = await vite.ssrLoadModule('/lib/protocols/via-session.ts');
const labels = await vite.ssrLoadModule('/lib/keyboard-readback-label.ts');
const definition = JSON.parse(
  await readFile(new URL('./fixtures/planck-rev6.1-9e3e9f4.json', import.meta.url), 'utf8')
);
const deferred = () => {
  let resolve;
  const promise = new Promise(yes => {
    resolve = yes;
  });
  return { promise, resolve };
};
async function keyboard({ vial = false } = {}) {
  const device = new ReviewKeyboard();
  device.vendorId = Number(definition.vendorId);
  device.productId = Number(definition.productId);
  device.keymap = Array.from({ length: 2 }, () => Array.from({ length: 8 }, () => Array(6).fill(4)));
  device.keymap[0][7][5] = 5;
  const hid = Object.assign(new EventTarget(), { requestDevice: async () => [device] });
  const closing = new Set();
  const sessions = [];
  class Vial extends EventTarget {
    current = {
      adapterId: 'vial-keyboard',
      model: 'Synthetic Planck',
      definition,
      matrix: definition.matrix,
      layerCount: 2,
      protocolVersion: 9,
      keymap: structuredClone(device.keymap)
    };
    nextRead = null;
    closes = 0;
    async connect() {
      return structuredClone(this.current);
    }
    async read() {
      return this.nextRead ? await this.nextRead.promise : structuredClone(this.current);
    }
    async disconnect() {
      this.closes++;
    }
    cancel() {}
  }
  const h = await mount(
    'components/keyboard-workbench.tsx',
    'KeyboardContent',
    {},
    {
      '@/lib/keyboard-layout': layoutLib,
      '@/lib/keyboard-readback-label': labels,
      '@/lib/keyboard-snapshot': {},
      '@/lib/hid': { getHid: () => hid, downloadJson() {} },
      '@/lib/protocols/via-session': {
        ...protocol,
        createViaSession: (...args) => {
          const session = protocol.createViaSession(...args);
          sessions.push(session);
          return session;
        },
        createVialSession: () => {
          const session = new Vial();
          sessions.push(session);
          return session;
        }
      },
      '@/lib/protocols/keyboard-session-cleanup': {
        retainedKeyboardSessions: () => closing,
        closeRetainedKeyboardSessions: async set => {
          for (const session of set) {
            await session.disconnect();
            set.delete(session);
          }
        }
      }
    }
  );
  const button = label => h.find(node => node.props?.children?.includes?.(label));
  const canvas = () => h.find(node => node.type?.name === 'KeyboardCanvas');
  const control = name => h.find(node => node.type === 'select' && node.props?.['aria-label'] === name);
  const change = (name, value) => {
    control(name).props.onChange({ currentTarget: { value: String(value) } });
    h.flush();
  };
  const display = value => change('Local display view', value);
  const choice = value => change('Local display layout: Layout', value);
  const select = (row, col) => {
    const key = canvas().props.layout.keys.find(key => key.row === row && key.col === col);
    assert.ok(key);
    canvas().props.onSelect(key);
    h.flush();
  };
  const choose = name => {
    h.find(node => node.props?.title === name).props.onClick();
    h.flush();
  };
  const recoveries = () => h.nodes().filter(node => node.type?.name === 'KeyboardDraftRecovery');
  const importFile = async (raw = definition) => {
    const input = { files: [{ size: 2000, text: async () => JSON.stringify(raw) }], value: 'chosen' };
    h.find(node => node.props?.['aria-label'] === 'Import VIA definition').props.onChange({
      target: input,
      currentTarget: input
    });
    await h.settle();
  };
  if (!vial) await importFile();
  button(vial ? 'Connect Vial' : 'Connect and read').props.onClick();
  for (let attempt = 0; attempt < 100; attempt++) {
    await h.settle();
    if (h.nodes().some(node => node.type?.name === 'KeyboardCanvas' && node.props.keymap)) break;
  }
  assert.ok(canvas().props.keymap, 'connection readback completes');
  return Object.assign(h, {
    device,
    sessions,
    closing,
    button,
    canvas,
    control,
    display,
    choice,
    select,
    choose,
    recoveries,
    importFile
  });
}
const selected = h => ({ ...h.canvas().props.selected });
const staged = h => h.find(node => node.props?.title === 'KC_C').props['aria-pressed'];

test('actual component keeps coordinate-owned drafts across local choices and only explicit Save sends GET/SET/GET', async () => {
  const h = await keyboard();
  try {
    assert.equal(h.device.sent.length, 98);
    assert.equal(h.canvas().props.layout.keys.length, 47);
    const accepted = h.canvas().props.keymap;
    h.select(7, 0);
    h.choose('KC_C');
    assert.equal(h.canvas().props.layout.keys.find(key => key.id === '7,0').x, 5);
    h.choice(1);
    assert.deepEqual(selected(h), { row: 7, col: 0 });
    assert.equal(staged(h), true);
    assert.equal(h.canvas().props.layout.keys.find(key => key.id === '7,0').x, 6);
    h.display('matrix');
    h.display('physical');
    assert.equal(h.control('Local display layout: Layout').props.value, 1);
    assert.equal(staged(h), true);
    h.select(7, 5);
    h.choose('KC_C');
    const oldCanvas = h.canvas().props.onSelect;
    const hiddenKey = h.canvas().props.layout.keys.find(key => key.row === 7 && key.col === 5);
    const oldPalette = h.find(node => node.props?.title === 'KC_C').props.onClick;
    const oldSave = h.button('Save to keyboard').props.onClick;
    const oldSearch = h.find(node => node.type === 'KeyboardAssignmentSearch').props.onShow;
    const oldReview = h.recoveries()[0].props.onReview;
    h.choice(0);
    assert.equal(h.recoveries().find(node => node.props.draft.col === 5).props.reviewStatus, 'unavailable');
    assert.equal(staged(h), false);
    assert.notDeepEqual(selected(h), { row: 7, col: 5 });
    const fallback = selected(h);
    oldCanvas(hiddenKey);
    oldPalette();
    await oldSave();
    h.flush();
    assert.deepEqual(selected(h), fallback, 'stale Canvas cannot select a now-hidden key');
    assert.equal(staged(h), false, 'stale palette cannot stage a now-hidden edit');
    assert.equal(h.device.sent.length, 98, 'stale Save cannot write a hidden target');
    oldSearch({ layer: 0, row: 7, col: 5, value: 5 });
    oldSearch({ layer: 0, row: 7, col: 0, value: 4 });
    oldReview();
    h.flush();
    assert.deepEqual(
      selected(h),
      fallback,
      'stale callbacks cannot navigate even to still-visible coordinates'
    );
    h.display('matrix');
    assert.equal(h.recoveries().find(node => node.props.draft.col === 5).props.reviewStatus, 'ready');
    assert.equal(staged(h), false, 'switching views never automatically reopens a draft');
    h.recoveries()
      .find(node => node.props.draft.col === 5)
      .props.onReview();
    h.flush();
    assert.deepEqual(selected(h), { row: 7, col: 5 });
    assert.equal(staged(h), true);
    assert.strictEqual(h.canvas().props.keymap, accepted, 'view changes retain accepted keymap identity');
    for (const value of [0, 1, 2, 3]) {
      h.display('physical');
      h.choice(value);
      assert.equal(h.canvas().props.layout.keys.length, [47, 48, 46, 44][value]);
    }
    assert.equal(h.device.sent.length, 98, 'all view, selection and Review changes send zero reports');
    h.display('matrix');
    h.recoveries()
      .find(node => node.props.draft.col === 5)
      .props.onReview();
    h.flush();
    h.button('Save to keyboard').props.onClick();
    await h.settle();
    assert.deepEqual(
      h.device.sent.slice(98).map(frame => frame[0]),
      [4, 5, 4]
    );
    assert.ok(h.device.sent.slice(98).every(frame => frame[1] === 0 && frame[2] === 7 && frame[3] === 5));
    assert.equal(h.device.keymap[0][7][5], 6);
    assert.equal(
      h.recoveries().some(node => node.props.draft.col === 5),
      false
    );
  } finally {
    h.unmount();
  }
});

test('same-session cloned Vial definition retains view and draft; changed content resets and changed baseline blocks Review', async () => {
  const h = await keyboard({ vial: true });
  try {
    h.choice(1);
    h.select(7, 0);
    h.choose('KC_C');
    h.display('matrix');
    h.button('Refresh').props.onClick();
    await h.settle();
    assert.equal(h.control('Local display view').props.value, 'matrix');
    assert.equal(h.control('Local display layout: Layout').props.value, 1);
    assert.equal(staged(h), true);
    h.display('physical');
    h.select(7, 5);
    h.choose('KC_C');
    h.choice(0);
    h.sessions[0].current.keymap[0][7][5] = 7;
    h.button('Refresh').props.onClick();
    await h.settle();
    h.display('matrix');
    const hidden = h.recoveries().find(node => node.props.draft.col === 5);
    assert.equal(hidden.props.reviewStatus, 'mapping-changed');
    hidden.props.onReview();
    h.flush();
    assert.notDeepEqual(selected(h), { row: 7, col: 5 });
    h.select(7, 0);
    h.choose('KC_C');
    h.sessions[0].current.definition = structuredClone(definition);
    h.sessions[0].current.definition.layouts.labels[0][1] = 'Changed MIT label';
    h.button('Refresh').props.onClick();
    await h.settle();
    assert.equal(h.control('Local display view').props.value, 'physical');
    assert.equal(h.control('Local display layout: Layout').props.value, 0);
    assert.equal(staged(h), false);
    assert.ok(h.recoveries().some(node => node.props.draft.row === 7 && node.props.draft.col === 0));
  } finally {
    h.unmount();
  }
});

test('view changes reject malformed choices, busy/retained-close/disconnect and stale handlers; replacement import resets', async () => {
  const h = await keyboard({ vial: true });
  try {
    h.choice(1);
    const oldChoice = h.control('Local display layout: Layout').props.onChange;
    h.choice(99);
    assert.equal(h.control('Local display layout: Layout').props.value, 1);
    const held = deferred();
    h.sessions[0].nextRead = held;
    h.button('Refresh').props.onClick();
    oldChoice({ currentTarget: { value: '2' } });
    h.flush();
    assert.equal(h.control('Local display layout: Layout').props.value, 1);
    held.resolve(structuredClone(h.sessions[0].current));
    await h.settle();
    h.closing.add({ disconnect: async () => {} });
    h.choice(2);
    assert.equal(h.control('Local display layout: Layout').props.value, 1);
    h.closing.clear();
    h.sessions[0].dispatchEvent(new Event('disconnect'));
    await h.settle();
    oldChoice({ currentTarget: { value: '3' } });
    h.flush();
    assert.equal(h.control('Local display layout: Layout').props.value, 0);
    h.button('Connect Vial').props.onClick();
    await h.settle();
    assert.equal(h.control('Local display layout: Layout').props.value, 0);
    h.choice(3);
    h.display('matrix');
    await h.importFile();
    assert.equal(h.control('Local display view').props.value, 'physical');
    assert.equal(h.control('Local display layout: Layout').props.value, 0);
    oldChoice({ currentTarget: { value: '1' } });
    h.flush();
    assert.equal(h.control('Local display layout: Layout').props.value, 0);
    const oldMatrix = h.control('Local display view').props.onChange;
    const input = h.find(node => node.props?.['aria-label'] === 'Import VIA definition');
    const pending = deferred();
    const importing = { files: [{ size: 2000, text: () => pending.promise }], value: 'chosen' };
    input.props.onChange({ target: importing, currentTarget: importing });
    oldMatrix({ currentTarget: { value: 'matrix' } });
    h.flush();
    assert.equal(h.control('Local display view').props.value, 'physical');
    pending.resolve(JSON.stringify(definition));
    await h.settle();
    assert.equal(h.control('Local display view').props.value, 'physical');
    h.unmount();
    oldMatrix({ currentTarget: { value: 'matrix' } });
    assert.deepEqual(h.updatesAfterUnmount(), []);
  } finally {
    h.unmount();
  }
});
