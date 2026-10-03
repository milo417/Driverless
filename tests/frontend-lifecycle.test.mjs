import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mount } from './helpers/component-hook-harness.mjs';
import { createAliasedTestServer } from './helpers/vite.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const readbackLabels = await vite.ssrLoadModule('/lib/keyboard-readback-label.ts');

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

function catalogData(name) {
  const device = {
    fingerprint: name,
    display_name: `Fixture ${name}`,
    vendor_id: 1,
    product_id: 2,
    status: 'new',
    reports_count: 1,
    first_seen: '2026-09-21',
    last_seen: '2026-09-21',
    protocol: '',
    tested_firmware: '',
    tested_connection: 'unknown',
    descriptor_json: '{"vendorId":1}',
    version: 1
  };
  return { devices: [device], stats: { devices: 1, reports: 1, pending: 1, validated: 0 }, limit: 100 };
}
async function admin() {
  let data = catalogData('A'),
    handler;
  const calls = [],
    downloads = [];
  const api = async (path, options = {}) => {
    calls.push({ path, options });
    if (handler) {
      const result = handler(path, options);
      if (result !== undefined) return result;
    }
    if (path.startsWith('/admin/devices/'))
      return { device: data.devices[0], reports: [], history: [], featureEvidence: [] };
    return data;
  };
  const h = await mount(
    'components/catalog.tsx',
    'Catalog',
    { admin: true },
    {
      '@/lib/hid': { api, downloadJson: (...args) => downloads.push(args) },
      '@/shared/device-schema.mjs': {
        STATUSES: { new: 'New' },
        CONNECTIONS: { unknown: 'Unknown' },
        hex: value => value.toString(16)
      }
    }
  );
  return Object.assign(h, {
    calls,
    downloads,
    setHandler(value) {
      handler = value;
    },
    async login(name = 'A') {
      data = catalogData(name);
      h.find(node => node.props?.id === 'admin-token').props.onChange({ target: { value: name.repeat(32) } });
      h.flush();
      await h.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
      await h.settle();
    },
    logout() {
      h.find(node => node.props?.['aria-label'] === '退出支持后台').props.onClick();
      h.flush();
    }
  });
}

test('ordinary admin export downloads once, and cannot download after logout', async () => {
  const h = await admin();
  await h.login();
  await h.find(node => node.props?.['aria-label'] === '导出设备记录').props.onClick();
  assert.equal(h.downloads.length, 1);
  const pending = deferred();
  h.setHandler(path => (path === '/admin/export' ? pending.promise : undefined));
  const exporting = h.find(node => node.props?.['aria-label'] === '导出设备记录').props.onClick();
  h.flush();
  h.logout();
  pending.resolve({ privateReview: 'old session' });
  await exporting;
  await h.settle();
  assert.equal(h.downloads.length, 1);
  h.unmount();
});

test('research export cannot download after component unmount', async () => {
  const h = await admin();
  await h.login();
  const pending = deferred();
  h.setHandler(path => (path.startsWith('/admin/research-queue') ? pending.promise : undefined));
  const exporting = h
    .find(node => node.props?.['aria-label'] === 'Export redacted research queue')
    .props.onClick();
  h.unmount();
  pending.resolve({ devices: [], pagination: { total: 0, hasMore: false } });
  await exporting;
  assert.equal(h.downloads.length, 0);
});

test('an old refresh cannot overwrite a newly authenticated catalog', async () => {
  const h = await admin();
  await h.login();
  const pending = deferred();
  let hold = true;
  h.setHandler(path => (path === '/admin/devices' && hold ? ((hold = false), pending.promise) : undefined));
  const refreshing = h.find(node => node.props?.['aria-label'] === '刷新设备库').props.onClick();
  h.flush();
  h.logout();
  await h.login('B');
  pending.resolve(catalogData('A'));
  await refreshing;
  await h.settle();
  assert.ok(h.nodes().some(node => node.props?.['aria-label'] === '审核 Fixture B'));
  assert.ok(!h.nodes().some(node => node.props?.['aria-label'] === '审核 Fixture A'));
  h.unmount();
});

test('two same-turn save invocations send only one PATCH', async () => {
  const h = await admin();
  await h.login();
  await h.find(node => node.props?.['aria-label'] === '审核 Fixture A').props.onClick();
  await h.settle();
  const pending = deferred();
  h.setHandler((_path, options) => (options.method === 'PATCH' ? pending.promise : undefined));
  const save = h.find(
    node => typeof node.props?.onClick === 'function' && node.props?.children?.includes?.('保存审核')
  ).props.onClick;
  const first = save(),
    second = save();
  assert.equal(h.calls.filter(call => call.options.method === 'PATCH').length, 1);
  pending.resolve({ ok: true, version: 2 });
  await Promise.all([first, second]);
  h.unmount();
});

const saveReview = h =>
  h.find(node => typeof node.props?.onClick === 'function' && node.props?.children?.includes?.('保存审核'));
const reviewDialog = h => h.find(node => node.type === 'Dialog');
const editReview = (h, id, value) =>
  h.find(node => node.props?.id === id).props.onChange({ target: { value } });
async function openReview(h, name = 'A') {
  await h.find(node => node.props?.['aria-label'] === `审核 Fixture ${name}`).props.onClick();
  await h.settle();
}

test('review save retains newer form input and uses the acknowledged version on the next save', async () => {
  const h = await admin();
  await h.login();
  await openReview(h);
  editReview(h, 'display-name', 'Submitted A');
  h.flush();
  const pending = deferred();
  let writes = 0;
  h.setHandler((_path, options) =>
    options.method === 'PATCH' ? (++writes === 1 ? pending.promise : { ok: true, version: 3 }) : undefined
  );
  const first = saveReview(h).props.onClick();
  h.flush();
  editReview(h, 'display-name', 'Unsaved B');
  h.flush();
  editReview(h, 'evidence', 'New evidence after submit');
  h.flush();
  const submitted = h.calls.filter(call => call.options.method === 'PATCH')[0];
  assert.equal(JSON.parse(submitted.options.body).displayName, 'Submitted A');
  assert.equal(JSON.parse(submitted.options.body).evidence, '');
  pending.resolve({ ok: true, version: 2 });
  await first;
  await h.settle();
  assert.equal(reviewDialog(h).props.open, true, 'later input keeps the review open');
  assert.equal(h.find(node => node.props?.id === 'display-name').props.value, 'Unsaved B');
  assert.equal(h.find(node => node.props?.id === 'evidence').props.value, 'New evidence after submit');
  assert.ok(
    h
      .nodes()
      .some(node => node.props?.role === 'status' && /remain unsaved|仍未保存/.test(node.props.children))
  );
  await saveReview(h).props.onClick();
  await h.settle();
  const second = h.calls.filter(call => call.options.method === 'PATCH')[1];
  assert.equal(second.path, submitted.path);
  assert.equal(JSON.parse(second.options.body).version, 2);
  assert.equal(JSON.parse(second.options.body).displayName, 'Unsaved B');
  assert.equal(JSON.parse(second.options.body).evidence, 'New evidence after submit');
  assert.equal(reviewDialog(h).props.open, false);
  h.unmount();
});

test('failed review saves retain newer input and do not advance its version', async () => {
  const h = await admin();
  await h.login();
  await openReview(h);
  const pending = deferred();
  h.setHandler((_path, options) => (options.method === 'PATCH' ? pending.promise : undefined));
  const saving = saveReview(h).props.onClick();
  h.flush();
  editReview(h, 'display-name', 'Keep after failure');
  h.flush();
  pending.reject(new Error('write refused'));
  await saving;
  await h.settle();
  assert.equal(reviewDialog(h).props.open, true);
  assert.equal(h.find(node => node.props?.id === 'display-name').props.value, 'Keep after failure');
  h.setHandler((_path, options) => (options.method === 'PATCH' ? { ok: true, version: 2 } : undefined));
  await saveReview(h).props.onClick();
  await h.settle();
  const payload = JSON.parse(h.calls.filter(call => call.options.method === 'PATCH')[1].options.body);
  assert.equal(payload.version, 1);
  assert.equal(payload.displayName, 'Keep after failure');
  h.unmount();
});

test('a prior login save cannot close or unlock a newer login review', async () => {
  const h = await admin();
  await h.login();
  await openReview(h);
  const old = deferred(),
    next = deferred();
  h.setHandler((path, options) =>
    options.method === 'PATCH' ? (path.endsWith('/A') ? old.promise : next.promise) : undefined
  );
  const savingOld = saveReview(h).props.onClick();
  h.flush();
  h.logout();
  await h.login('B');
  await openReview(h, 'B');
  editReview(h, 'display-name', 'New login input');
  h.flush();
  const saveNew = saveReview(h).props.onClick,
    savingNew = saveNew();
  h.flush();
  old.resolve({ ok: true, version: 2 });
  await savingOld;
  await h.settle();
  assert.equal(reviewDialog(h).props.open, true);
  assert.equal(h.find(node => node.props?.id === 'display-name').props.value, 'New login input');
  assert.equal(saveReview(h).props.disabled, true);
  await saveNew();
  assert.equal(h.calls.filter(call => call.options.method === 'PATCH').length, 2);
  next.resolve({ ok: true, version: 2 });
  await savingNew;
  await h.settle();
  assert.equal(reviewDialog(h).props.open, false);
  h.unmount();
});

test('same-turn form updates belong to the exact submitted review draft', async () => {
  const h = await admin();
  await h.login();
  await openReview(h);
  const name = h.find(node => node.props?.id === 'display-name').props.onChange;
  const evidence = h.find(node => node.props?.id === 'evidence').props.onChange;
  const save = saveReview(h).props.onClick;
  h.setHandler((_path, options) => (options.method === 'PATCH' ? { ok: true, version: 2 } : undefined));
  name({ target: { value: 'Same turn name' } });
  evidence({ target: { value: 'Same turn evidence' } });
  await save();
  await h.settle();
  const payload = JSON.parse(h.calls.find(call => call.options.method === 'PATCH').options.body);
  assert.equal(payload.displayName, 'Same turn name');
  assert.equal(payload.evidence, 'Same turn evidence');
  h.unmount();
});

async function keyboard() {
  const sessions = [],
    closing = new Set();
  const definition = { name: 'Imported VIA', vendorId: 1, productId: 2, matrix: { rows: 1, cols: 1 } };
  const geometry = {
    kind: 'matrix',
    width: 1,
    height: 1,
    keys: [{ id: '0,0', row: 0, col: 0, x: 0, y: 0, w: 1, h: 1 }]
  };
  class Session extends EventTarget {
    closes = 0;
    async connect() {
      return {
        adapterId: 'vial-keyboard',
        model: 'Fixture Vial',
        definition,
        matrix: definition.matrix,
        layerCount: 1,
        protocolVersion: 9,
        keymap: [[[4]]]
      };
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
      '@/lib/keyboard-readback-label': readbackLabels,
      '@/lib/keyboard-snapshot': {},
      '@/lib/hid': { getHid: () => ({ requestDevice: async () => [{}] }), downloadJson() {} },
      '@/lib/protocols/via-session': {
        parseViaDefinition: raw => raw,
        matchViaDevice: () => true,
        matchVialDevice: () => true,
        createVialSession: () => {
          const s = new Session();
          sessions.push(s);
          return s;
        }
      },
      '@/lib/keyboard-layout': {
        createDemoKeymap: () => [[[4]]],
        DEMO_KEYBOARD_DEFINITION: definition,
        KEYCODE_OPTIONS: [],
        keycodeLabel: String,
        parseKeyboardLayout: () => ({
          matrix: definition.matrix,
          identity: 'fixture',
          physical: null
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
  return Object.assign(h, {
    sessions,
    definition,
    async connect() {
      h.find(node => node.props?.children?.includes?.('Connect Vial')).props.onClick();
      await h.settle();
    },
    import(file) {
      const input = { files: [file], value: 'C:\\fakepath\\definition.json' };
      h.find(node => node.props?.type === 'file').props.onChange({ target: input, currentTarget: input });
      h.flush();
      return input;
    }
  });
}

test('a definition selection clears synchronously and a stale import preserves the replacement session', async () => {
  const h = await keyboard();
  await h.connect();
  assert.equal(h.sessions.length, 1);
  const pending = deferred();
  const input = h.import({ size: 100, text: () => pending.promise });
  assert.equal(
    input.value,
    '',
    'clear the native selection before File.text completes to allow same-file retry'
  );
  h.sessions[0].dispatchEvent(new CustomEvent('disconnect', { detail: new Error('unplugged') }));
  await h.settle();
  await h.connect();
  assert.equal(h.sessions.length, 2);
  pending.resolve(JSON.stringify(h.definition));
  await h.settle();
  assert.equal(h.sessions[1].closes, 0, 'late File.text must not close the new connection');
  assert.ok(h.nodes().some(node => node.props?.className === 'kw-editor'));
  h.unmount();
});

test('a current definition import still releases its prior session', async () => {
  const h = await keyboard();
  await h.connect();
  h.import({ size: 100, text: async () => JSON.stringify(h.definition) });
  await h.settle();
  assert.equal(h.sessions[0].closes, 1);
  assert.ok(h.nodes().some(node => node.props?.children?.includes?.('Connect and read')));
  h.unmount();
});

test('lazy brand tables open, paginate and close without requesting a device', async () => {
  const filters = {
    query: '',
    brand: 'all',
    status: 'all',
    connection: 'all',
    feature: 'all',
    source: 'all'
  };
  const groups = Array.from({ length: 13 }, (_, i) => ({
    key: `g${i}`,
    name: `Mouse ${i}`,
    brand: 'Fixture',
    brandKey: 'fixture',
    entries: [],
    options: [
      {
        key: `o${i}`,
        connection: 'wired',
        identifier: { vendorId: 1, productId: i },
        matches: [],
        entries: [],
        status: 'not-adapted'
      }
    ]
  }));
  let connects = 0;
  const h = await mount(
    'components/compatibility-catalog.tsx',
    'CompatibilityCatalog',
    {
      initialData: { devices: [] },
      onConnect() {
        connects++;
      }
    },
    {
      '@/lib/catalog-lookup': {
        loadPublicCatalog() {
          throw new Error('No network expected');
        }
      },
      '@/lib/protocols/adapter-metadata': { adapterFunctions: () => '' },
      '@/lib/catalog-view': {
        EMPTY_CATALOG_FILTERS: filters,
        isCompleteCatalog: () => true,
        buildCatalogView: () => [],
        groupCatalogEntries: () => groups,
        filterCatalogGroups: value => value
      },
      '@/shared/device-schema.mjs': { hex: String },
      '@/lib/catalog-support-view': {
        getCatalogSupportCounts: () => ({}),
        getCatalogOptionStatus: () => 'not-adapted'
      }
    }
  );
  assert.equal(h.nodes().filter(node => node.type === 'table').length, 0);
  h.find(node => node.type === 'details').props.onToggle({ currentTarget: { open: true } });
  h.flush();
  assert.equal(h.nodes().filter(node => node.type === 'table').length, 1);
  assert.equal(h.nodes().filter(node => node.props?.className === 'compatibility-record').length, 12);
  h.find(node => node.props?.['aria-label'] === 'Fixture: next page').props.onClick();
  h.flush();
  assert.equal(h.nodes().filter(node => node.props?.className === 'compatibility-record').length, 1);
  h.find(node => node.type === 'details').props.onToggle({ currentTarget: { open: false } });
  h.flush();
  assert.equal(h.nodes().filter(node => node.type === 'table').length, 0);
  assert.equal(connects, 0);
  h.unmount();
});
