import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { mount } from './helpers/component-hook-harness.mjs';
const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const snapshotLib = await vite.ssrLoadModule('/lib/keyboard-snapshot.ts');
const readbackLabels = await vite.ssrLoadModule('/lib/keyboard-readback-label.ts');
const { compareKeyboardSnapshot: compare } = snapshotLib;
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const savedFile = (name = 'saved.json', changes = {}) => {
  const value = {
    schemaVersion: 1,
    kind: 'vial-keymap-readback',
    definition: { name: 'Saved', matrix: { rows: 1, cols: 2 } },
    layerCount: 2,
    keymap: [[[4, 5]], [[1, 0xffff]]],
    ...changes
  };
  return { name, size: 200, text: async () => JSON.stringify(value) };
};
async function keyboard() {
  const calls = [],
    sessions = [],
    closing = new Set();
  const definition = { name: 'Fixture', vendorId: 1, productId: 2, matrix: { rows: 1, cols: 2 } };
  const geometry = {
    kind: 'physical',
    width: 2,
    height: 1,
    keys: [
      { id: '0,0', row: 0, col: 0, x: 0, y: 0, w: 1, h: 1 },
      { id: '0,1', row: 0, col: 1, x: 1, y: 0, w: 1, h: 1 }
    ]
  };
  const state = () => ({
    adapterId: 'vial-keyboard',
    model: 'Fixture Vial',
    definition,
    matrix: definition.matrix,
    layerCount: 2,
    protocolVersion: 9,
    keymap: [[[4, 5]], [[1, 6]]]
  });
  class Session extends EventTarget {
    current = state();
    nextRead = null;
    nextWrite = null;
    async connect() {
      calls.push('connect');
      return this.current;
    }
    async read() {
      calls.push('read');
      return this.nextRead ? await this.nextRead.promise : this.current;
    }
    async setKeycode(layer, row, col, code) {
      calls.push('write');
      if (this.nextWrite) return await this.nextWrite.promise;
      const next = structuredClone(this.current);
      next.keymap[layer][row][col] = code;
      this.current = next;
      return next;
    }
    async disconnect() {
      calls.push('disconnect');
    }
    cancel() {
      calls.push('cancel');
    }
  }
  const h = await mount(
    'components/keyboard-workbench.tsx',
    'KeyboardContent',
    {},
    {
      '@/lib/keyboard-snapshot': snapshotLib,
      '@/lib/keyboard-readback-label': readbackLabels,
      '@/lib/hid': {
        getHid: () => ({
          requestDevice: async () => {
            calls.push('requestDevice');
            return [{}];
          }
        }),
        downloadJson() {}
      },
      '@/lib/protocols/via-session': {
        parseViaDefinition: raw => raw,
        matchViaDevice: () => true,
        matchVialDevice: () => true,
        createViaSession: () => {
          const s = new Session();
          sessions.push(s);
          return s;
        },
        createVialSession: () => {
          const s = new Session();
          sessions.push(s);
          return s;
        }
      },
      '@/lib/keyboard-layout': {
        createDemoKeymap: () => [[[4, 5]], [[1, 6]]],
        DEMO_KEYBOARD_DEFINITION: definition,
        KEYCODE_OPTIONS: [4, 5, 6, 7, 8].map(value => ({
          value,
          label: String(value),
          name: String(value),
          group: 'letters'
        })),
        keycodeLabel: String,
        parseKeyboardLayout: () => ({
          matrix: definition.matrix,
          identity: 'fixture',
          physical: { width: geometry.width, height: geometry.height, fixedKeys: geometry.keys, groups: [] }
        }),
        resolveKeyboardLayout: () => geometry
      },
      '@/lib/protocols/keyboard-session-cleanup': {
        retainedKeyboardSessions: () => closing,
        closeRetainedKeyboardSessions: async set => {
          for (const s of set) {
            await s.disconnect();
            set.delete(s);
          }
        }
      }
    }
  );
  const button = label => h.find(node => node.props?.children?.includes?.(label));
  return Object.assign(h, {
    calls,
    sessions,
    state,
    geometry,
    button,
    panel: () => h.nodes().find(node => node.type === 'KeyboardSnapshotComparison'),
    async connect() {
      button('Connect Vial').props.onClick();
      await h.settle();
    },
    async import(file) {
      const target = { files: [file], value: 'chosen' };
      h.find(
        node => node.props?.type === 'file' && node.props['aria-label'] === 'Compare saved file'
      ).props.onChange({ target });
      assert.equal(target.value, '', 'file input resets synchronously for every attempt');
      await h.settle();
    },
    choose(value) {
      h.find(node => node.props?.title === String(value)).props.onClick();
      h.flush();
    },
    canvas: () => h.find(node => node.type?.name === 'KeyboardCanvas')
  });
}
function drafts(h) {
  return h
    .nodes()
    .filter(node => node.type?.name === 'KeyboardDraftRecovery')
    .map(node => structuredClone(node.props.draft));
}
function editor(h) {
  return {
    selected: h.canvas().props.selected,
    layer: h.canvas().props.keymap,
    draft: h.find(node => node.props?.title === '7').props['aria-pressed'],
    retained: drafts(h)
  };
}

test('actual import, replacement, failure, independent filter and removal preserve both drafts and make zero IO calls', async () => {
  const h = await keyboard();
  await h.connect();
  h.choose(8);
  h.canvas().props.onSelect(h.geometry.keys[1]);
  h.flush();
  h.choose(7);
  const before = editor(h);
  assert.equal(before.retained.length, 1);
  h.calls.length = 0;
  await h.import(savedFile());
  assert.equal(compare(h.panel().props.snapshot, h.panel().props.readback).count, 1);
  const renderedPanel = await mount(
    'components/keyboard-snapshot-comparison.tsx',
    'KeyboardSnapshotComparison',
    h.panel().props,
    { '@/lib/keyboard-snapshot': snapshotLib, '@/lib/keyboard-layout': { keycodeLabel: String } }
  );
  renderedPanel.find(node => node.type === 'select').props.onChange({ target: { value: '1' } });
  h.flush();
  assert.equal(h.panel().props.layer, 1);
  assert.deepEqual(editor(h), before);
  await h.import(savedFile('other-shape.json', { layerCount: 1, keymap: [[[4, 5]]] }));
  assert.equal(compare(h.panel().props.snapshot, h.panel().props.readback), null);
  await h.import(savedFile('replacement.json', { kind: 'local-keyboard-demo' }));
  assert.equal(h.panel().props.filename, 'replacement.json');
  await h.import(savedFile('invalid.json', { schemaVersion: 2 }));
  assert.equal(h.panel().props.filename, 'replacement.json');
  assert.ok(h.nodes().some(node => node.props?.role === 'alert'));
  renderedPanel.find(node => node.props?.children === 'Remove comparison').props.onClick();
  h.flush();
  assert.equal(h.panel(), undefined);
  assert.deepEqual(editor(h), before);
  assert.deepEqual(h.calls, []);
  h.button('Refresh').props.onClick();
  await h.settle();
  assert.deepEqual(editor(h), before, 'local actions also preserved the draft ref used by refresh');
  renderedPanel.unmount();
  h.unmount();
});

test('4 MiB bound is checked before text; malformed JSON stays local and prior file survives', async () => {
  const h = await keyboard();
  await h.connect();
  await h.import(savedFile());
  h.calls.length = 0;
  let reads = 0;
  await h.import({
    name: 'large',
    size: 4194305,
    text: async () => {
      reads++;
      return '';
    }
  });
  assert.equal(reads, 0);
  assert.ok(h.nodes().some(node => node.props?.children === 'Comparison files must be 4 MiB or smaller.'));
  await h.import({
    name: 'limit',
    size: 4194304,
    text: async () => {
      reads++;
      return await savedFile().text();
    }
  });
  assert.equal(reads, 1);
  await h.import({ name: 'invalid', size: 1, text: async () => '{secret' });
  assert.equal(h.panel().props.filename, 'limit');
  assert.ok(h.nodes().some(node => node.props?.children === 'Comparison file must contain valid JSON.'));
  assert.deepEqual(h.calls, []);
  h.unmount();
});

test('overlapping file reads are ordered and removal invalidates replacement reads', async () => {
  const h = await keyboard();
  await h.connect();
  const older = deferred(),
    later = deferred();
  await h.import({ name: 'older', size: 100, text: () => older.promise });
  await h.import({ name: 'later', size: 100, text: () => later.promise });
  later.resolve(await savedFile().text());
  await h.settle();
  older.resolve(await savedFile().text());
  await h.settle();
  assert.equal(h.panel().props.filename, 'later');
  const pending = deferred();
  await h.import({ name: 'removed', size: 100, text: () => pending.promise });
  h.panel().props.onRemove();
  h.flush();
  pending.resolve(await savedFile().text());
  await h.settle();
  assert.equal(h.panel(), undefined);
  h.unmount();
});

for (const replacement of ['disconnect/reconnect', 'definition', 'demo', 'unmount']) {
  test(`pending file cannot resurrect after ${replacement}`, async () => {
    const h = await keyboard();
    await h.connect();
    await h.import(savedFile());
    const pending = deferred();
    await h.import({ name: 'stale', size: 100, text: () => pending.promise });
    if (replacement === 'unmount') h.unmount();
    else if (replacement === 'disconnect/reconnect') {
      h.sessions[0].dispatchEvent(new CustomEvent('disconnect', { detail: new Error('unplugged') }));
      await h.settle();
      await h.connect();
    } else if (replacement === 'definition') {
      const input = {
        files: [{ size: 100, text: async () => JSON.stringify(h.state().definition) }],
        value: 'C:\\fakepath\\definition.json'
      };
      h.find(
        node => node.props?.type === 'file' && node.props['aria-label'] === 'Import VIA definition'
      ).props.onChange({ target: input, currentTarget: input });
      await h.settle();
    } else {
      // Demo entry exists once a connection has been explicitly released.
      h.find(node => node.props?.['aria-label'] === 'Disconnect keyboard').props.onClick();
      await h.settle();
      h.button('Try the demo').props.onClick();
      await h.settle();
    }
    pending.resolve(await savedFile().text());
    await h.settle();
    if (replacement === 'unmount') assert.deepEqual(h.updatesAfterUnmount(), []);
    else {
      assert.equal(h.panel(), undefined);
      h.unmount();
    }
  });
}

for (const action of ['Refresh', 'Save to keyboard']) {
  for (const fail of [false, true])
    test(`${action} suspends counts and ${fail ? 'failure clears' : 'accepted readback recomputes'} comparison`, async () => {
      const h = await keyboard();
      await h.connect();
      h.choose(7);
      await h.import(savedFile());
      const fileRead = deferred();
      await h.import({ name: 'obsolete', size: 100, text: () => fileRead.promise });
      const pending = deferred();
      const s = h.sessions[0];
      if (action === 'Refresh') s.nextRead = pending;
      else s.nextWrite = pending;
      h.button(action).props.onClick();
      h.flush();
      assert.equal(h.panel().props.updating, true);
      fileRead.resolve(await savedFile().text());
      await h.settle();
      assert.equal(h.panel().props.filename, 'saved.json');
      if (fail) pending.reject(new Error('synthetic failure'));
      else {
        const next = h.state();
        next.keymap[1][0][1] = 65535;
        next.keymap[0][0][0] = 7;
        pending.resolve(next);
      }
      await h.settle();
      if (fail) assert.equal(h.panel(), undefined);
      else {
        assert.equal(h.panel().props.updating, false);
        const result = compare(h.panel().props.snapshot, h.panel().props.readback);
        assert.equal(result.count, 1);
        assert.equal(result.differences[0][0].readback, 7);
      }
      h.unmount();
    });
}

test('a new accepted readback shape makes a retained comparison incompatible', async () => {
  const h = await keyboard();
  await h.connect();
  await h.import(savedFile());
  const next = h.state();
  next.layerCount = 1;
  next.keymap = [[[4, 5]]];
  h.sessions[0].current = next;
  h.button('Refresh').props.onClick();
  await h.settle();
  assert.equal(h.panel().props.filename, 'saved.json');
  assert.equal(compare(h.panel().props.snapshot, h.panel().props.readback), null);
  h.unmount();
});

test('a comparison error cannot overwrite an existing device/definition error', async () => {
  const h = await keyboard();
  await h.connect();
  const input = { files: [{ size: 262145, text: async () => '' }], value: 'C:\\fakepath\\definition.json' };
  h.find(
    node => node.props?.type === 'file' && node.props['aria-label'] === 'Import VIA definition'
  ).props.onChange({ target: input, currentTarget: input });
  await h.settle();
  h.calls.length = 0;
  await h.import(savedFile('bad.json', { schemaVersion: 2 }));
  const errors = h
    .nodes()
    .filter(node => node.props?.role === 'alert')
    .map(node => node.props.children);
  assert.ok(errors.includes('Definition files must be 256 KB or smaller.'));
  assert.ok(errors.includes('Comparison requires a version 1 keyboard snapshot.'));
  assert.deepEqual(h.calls, []);
  h.unmount();
});
