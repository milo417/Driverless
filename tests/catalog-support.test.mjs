import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { mount } from './helpers/component-hook-harness.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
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
const { RAZER_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/razer-candidates.ts');
const { ADAPTER_CANDIDATES, catalogSupport, adapterFunctions } = await vite.ssrLoadModule(
  '/lib/protocols/adapter-metadata.ts'
);
const { MOUSE_DRIVERS, resolveMouseDriver, createMouseSession, matchRuntimeAdapter } =
  await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { matchRuntimeAdapter: matchPublicAdapter } = await vite.ssrLoadModule('/lib/hid.ts');
const catalogView = await vite.ssrLoadModule('/lib/catalog-view.ts');
const { groupCatalogEntries, buildCatalogView, filterCatalog, loadCompleteCatalog, EMPTY_CATALOG_FILTERS } =
  catalogView;
const supportView = await vite.ssrLoadModule('/lib/catalog-support-view.ts');
const { getCatalogFeatureCoverage } = supportView;
const { catalogFeatures, identityLabel } = await vite.ssrLoadModule('/components/compatibility-catalog.tsx');
const { loadPublicCatalog } = await vite.ssrLoadModule('/lib/catalog-lookup.ts');
const report = (reportId, reportCount) => ({ reportId, items: [{ reportSize: 8, reportCount }] });
function descriptor(adapter) {
  const collection = {
    usagePage: 0xffff,
    usage: 0,
    inputReports: [],
    outputReports: [],
    featureReports: [],
    children: []
  };
  if (adapter.adapterId === 'incott-gseries-config')
    Object.assign(collection, { usagePage: 0xff05, usage: 1, featureReports: [report(9, 8)] });
  if (adapter.adapterId === 'pwnage-stormbreaker-v2')
    Object.assign(collection, { usagePage: 0xff00, usage: 1, featureReports: [report(0, 64)] });
  if (adapter.adapterId === 'aula-native-eeprom')
    Object.assign(collection, {
      usagePage: 0xff02,
      usage: 2,
      inputReports: [report(8, 16)],
      outputReports: [report(8, 16)]
    });
  if (adapter.adapterId === 'steelseries-aerox3')
    Object.assign(collection, {
      usagePage: 0xffc0,
      usage: 1,
      inputReports: [report(0, 64)],
      outputReports: [report(0, 64)],
      featureReports: [report(0, 514)]
    });
  if (adapter.adapterId.startsWith('logitech-hidpp20-'))
    Object.assign(collection, {
      usagePage: 0xff00,
      usage: 2,
      inputReports: [report(17, 19)],
      outputReports: [report(17, 19)]
    });
  if (adapter.adapterId === 'corsair-nxp-config')
    Object.assign(collection, { usagePage: 0xffc2, usage: 4, featureReports: [report(0, 64)] });
  if (adapter.adapterId === 'rapoo-vt-config')
    Object.assign(collection, {
      usagePage: 0xff00,
      usage: 0x0e,
      outputReports: [report(6, 64)],
      featureReports: [report(8, 64)]
    });
  if (adapter.adapterId === 'asus-wired-config')
    Object.assign(collection, {
      usagePage: 0xff01,
      usage: 1,
      inputReports: [report(0, 64)],
      outputReports: [report(0, 64)]
    });
  if (adapter.adapterId === 'roccat-kone-emp-config')
    Object.assign(collection, {
      usagePage: 0xff00,
      usage: 1,
      featureReports: [report(4, 2), report(5, 2), report(6, 40)]
    });
  if (adapter.adapterId === 'valkyrie-m5-config')
    Object.assign(collection, { usagePage: 0xffff, usage: 2, featureReports: [report(0, 64)] });
  if (adapter.adapterId === 'scyrox-config')
    Object.assign(collection, {
      usagePage: 0xff02,
      usage: 2,
      inputReports: [report(8, 16)],
      outputReports: [report(8, 16)]
    });
  if (adapter.adapterId === 'darmoshark-config')
    Object.assign(collection, {
      usagePage: 0xff0a,
      usage: 1,
      inputReports: [report(0, 64)],
      outputReports: [report(0, 64)]
    });
  if (adapter.adapterId === 'mchose-mhub-config')
    Object.assign(collection, {
      usagePage: 0xff01,
      usage: 1,
      featureReports: [report(0x11, 20), report(0x12, 64)]
    });
  if (adapter.adapterId === 'pulsar-cmouse-config')
    Object.assign(collection, {
      usagePage: 0xff02,
      usage: 2,
      inputReports: [report(8, 16)],
      outputReports: [report(8, 16)]
    });
  if (['compx-page-config', 'koone-wired-config', 'koone-receiver-config'].includes(adapter.adapterId))
    collection.featureReports = [report(0, 64)];
  if (adapter.adapterId === 'finalmouse-xpanel-config')
    Object.assign(collection, {
      usagePage: 0xff00,
      inputReports: [report(adapter.productId === 0x100 ? 5 : 2, 63)],
      outputReports: [report(adapter.productId === 0x100 ? 4 : 1, 63)]
    });
  if (['razer-viper-v4-config', 'razer-mouse-config'].includes(adapter.adapterId))
    Object.assign(collection, {
      usagePage: 0xc,
      usage: 1,
      featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90, usages: [0xff000002] }] }]
    });
  if (adapter.adapterId === 'pulsar-vmouse-config')
    Object.assign(collection, { usagePage: 0xff05, usage: 1, featureReports: [report(14, 63)] });
  if (['atk-eeprom-config', 'vgn-eeprom-config'].includes(adapter.adapterId))
    Object.assign(collection, {
      usagePage: 0xff02,
      usage: 2,
      inputReports: [report(8, 16)],
      outputReports: [report(8, 16)]
    });
  if (adapter.adapterId === 'ninjutso-sora-v2') collection.featureReports = [report(5, 31), report(4, 73)];
  if (adapter.adapterId === 'endgame-op1-config')
    Object.assign(collection, {
      usagePage: 0xff01,
      usage: 2,
      featureReports: [report(0xa0, 1040), report(0xa1, 63)]
    });
  if (adapter.adapterId === 'endgame-profile-config')
    Object.assign(collection, { usagePage: 0xffa1, usage: 0xa5, featureReports: [report(0, 64)] });
  if (adapter.adapterId === 'keychron-m6-config')
    Object.assign(collection, {
      usagePage: 0xffc1,
      usage: 1,
      inputReports: [report(0xb4, 63), report(0xb6, 20)],
      outputReports: [report(0xb3, 63), report(0xb5, 20)]
    });
  if (adapter.adapterId === 'gwolves-htx-config')
    Object.assign(collection, {
      usagePage: 0xff02,
      usage: 2,
      inputReports: [report(8, 16)],
      outputReports: [report(8, 16)]
    });
  if (adapter.adapterId === 'steelseries-rival3')
    Object.assign(collection, {
      usagePage: 0xffc0,
      usage: 1,
      inputReports: [report(0, 32)],
      outputReports: [report(0, 32)],
      featureReports: [report(0, 514)]
    });
  if (adapter.adapterId === 'keychron-nape-pro')
    Object.assign(collection, {
      usagePage: 0xff60,
      usage: 0x61,
      inputReports: [report(0, 32)],
      outputReports: [report(0, 32)]
    });
  if (adapter.adapterId === 'zaunkoenig-m2k-m3k-config')
    Object.assign(collection, { usagePage: 0xff00, usage: 1, featureReports: [report(2, 48), report(3, 4)] });
  if (adapter.adapterId === 'ksnake-x11-config')
    Object.assign(collection, {
      usagePage: 0xff01,
      usage: 0x10,
      inputReports: [report(0, 64)],
      outputReports: [report(0, 64)]
    });
  if (adapter.adapterId === 'gwolves-htm-readback')
    return {
      vendorId: adapter.vendorId,
      productId: adapter.productId,
      collections: [
        { ...collection, usagePage: 0xff00, usage: 1, featureReports: [report(6, 519)] },
        { ...collection, usagePage: 0xff00, usage: 1, featureReports: [report(5, 5)] }
      ]
    };
  if (adapter.adapterId === 'glorious-eternal-config')
    return {
      vendorId: adapter.vendorId,
      productId: adapter.productId,
      collections: [
        { ...collection, usagePage: 0xff01, usage: 1, featureReports: [report(4, 519)] },
        { ...collection, usagePage: 0xff00, usage: 1, featureReports: [report(5, 5)] }
      ]
    };
  return { vendorId: adapter.vendorId, productId: adapter.productId, collections: [collection] };
}
const record = (vendorId, productId, extra = {}) => ({
  id: 'fixture',
  brand: 'Fixture',
  model: 'Fixture mouse',
  protocol: 'source',
  identifiers: [{ vendorId, productId }],
  identityKind: 'usb-product',
  sourceUrl: 'https://example.com/source',
  upstreamStatus: 'verified',
  upstreamVerified: true,
  mouseLabStatus: 'not-validated',
  ...extra
});
test('all catalog adapter candidates match the runtime without expanding descriptor acceptance', () => {
  assert.ok(ADAPTER_CANDIDATES.length > 19);
  assert.equal(
    new Set(ADAPTER_CANDIDATES.map(a => `${a.vendorId}:${a.productId}`)).size,
    ADAPTER_CANDIDATES.length
  );
  for (const adapter of ADAPTER_CANDIDATES) {
    const device = descriptor(adapter);
    const match = matchRuntimeAdapter(device);
    assert.ok(match, `${adapter.adapterId} ${adapter.productId}`);
    assert.equal(match.adapterId, adapter.adapterId);
    assert.equal(match.connection, adapter.connection);
    // A descriptor-only handshake candidate stays read-only until actual GETs
    // establish its mouse identity and capabilities. Metadata describes the
    // reviewed driver's potential, not the initial connection state.
    if (match.writeMode !== adapter.writeMode) {
      assert.equal(match.discovery, 'protocol-handshake');
      assert.equal(match.writeMode, 'read-only');
    }
    assert.equal(match.hardwareVerified, false);
    assert.equal(matchRuntimeAdapter({ ...device, collections: [] }), null);
  }
});
test('every model uses its registered driver factory without sending I/O during selection', async () => {
  assert.equal(new Set(MOUSE_DRIVERS.map(driver => driver.id)).size, MOUSE_DRIVERS.length);
  const registered = MOUSE_DRIVERS.flatMap(driver => driver.adapterIds);
  assert.equal(new Set(registered).size, registered.length);
  for (const adapter of ADAPTER_CANDIDATES) {
    assert.equal(registered.filter(id => id === adapter.adapterId).length, 1);
    const device = Object.assign(new EventTarget(), descriptor(adapter), {
      productName: 'A label must not select the driver',
      opened: false,
      open: async () => {
        throw new Error('Driver selection opened hardware');
      },
      close: async () => {
        throw new Error('Driver selection closed hardware');
      },
      sendReport: async () => {
        throw new Error('Driver selection sent a report');
      },
      sendFeatureReport: async () => {
        throw new Error('Driver selection sent a feature report');
      },
      receiveFeatureReport: async () => {
        throw new Error('Driver selection read a report');
      }
    });
    const resolved = resolveMouseDriver(device);
    assert.ok(resolved?.driver.adapterIds.includes(adapter.adapterId));
    assert.equal(resolved.match.adapterId, adapter.adapterId);
    const session = createMouseSession(device, { timeoutMs: 1000 });
    for (const action of ['connect', 'read', 'setDpi', 'setPollingRate', 'cancel', 'disconnect'])
      assert.equal(typeof session[action], 'function');
    await session.disconnect();
  }
});
test('unknown IDs never fall back to another driver even with a known product label', () => {
  const device = {
    ...descriptor(ADAPTER_CANDIDATES[0]),
    vendorId: 0xabcd,
    productId: 0xffff,
    productName: 'Logitech G203'
  };
  assert.equal(resolveMouseDriver(device), null);
  assert.throws(() => createMouseSession(device), /未匹配/);
  assert.equal(resolveMouseDriver({ ...device, vendorId: '1133' }), null);
});
test('Sora V2 fixed-rate connections stay out of change-polling results', () => {
  for (const productId of [0xae11, 0xae12, 0xae13, 0xae14, 0xae15, 0xae16, 0xae1c, 0xae8c, 0xae8a]) {
    const view = buildCatalogView([record(0x1915, productId)], false);
    const option = groupCatalogEntries(view)[0].options[0];
    assert.equal(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, feature: 'polling' }).length, 1);
    assert.equal(getCatalogFeatureCoverage([option], 'dpi'), 'conditional');
    assert.equal(getCatalogFeatureCoverage([option], 'polling'), 'conditional');
    assert.equal(
      option.matches[0].readOnlyFeatures.includes('polling'),
      ![0xae8c, 0xae8a].includes(productId)
    );
  }
});

test('same name or non-USB identifiers never imply adapter support', () => {
  assert.equal(catalogSupport(record(0x046d, 0xc089, { model: 'Logitech G102' })).matches.length, 0);
  for (const identityKind of [
    'keyboard',
    'interface-family',
    'protocol-identity',
    'upstream-demo',
    'unknown'
  ])
    assert.equal(catalogSupport(record(0x361d, 0x0100, { identityKind })).matches.length, 0);
  assert.equal(
    catalogSupport(record(0x361d, 0x0100, { identityKind: 'receiver-or-accessory' })).matches.length,
    1
  );
});
test('Rival 3 and Nape catalog controls expose only established telemetry and exact interfaces', () => {
  for (const adapter of ADAPTER_CANDIDATES.filter(row =>
    ['steelseries-rival3', 'keychron-nape-pro'].includes(row.adapterId)
  )) {
    const device = descriptor(adapter);
    assert.equal(matchPublicAdapter(device)?.adapterId, adapter.adapterId);
    const view = buildCatalogView([record(adapter.vendorId, adapter.productId)], false);
    assert.equal(view[0].status, adapter.knownIssues?.length ? 'experimental-support' : 'supported');
    assert.equal(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, feature: 'firmware' }).length, 1);
    assert.equal(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, feature: 'battery' }).length, 0);
    assert.equal(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, status: view[0].status }).length, 1);
    const description = adapterFunctions(adapter, true);
    if (adapter.adapterId === 'steelseries-rival3') assert.match(description, /firmware 0\.81 only/);
    else assert.match(description, /trackball.*exactly one active Nape Pro/);
  }
  const receiver = ADAPTER_CANDIDATES.find(
    row => row.adapterId === 'keychron-nape-pro' && row.connection === 'receiver'
  );
  assert.equal(receiver.productId, 0xd026);
  assert.equal(matchPublicAdapter({ ...descriptor(receiver), productId: 0xd029 }), null);
  const wired = ADAPTER_CANDIDATES.find(
    row => row.adapterId === 'keychron-nape-pro' && row.connection === 'wired'
  );
  const wrongChannel = descriptor(wired);
  wrongChannel.collections[0].usagePage = 0xffc1;
  wrongChannel.collections[0].usage = 1;
  assert.equal(matchPublicAdapter(wrongChannel), null);
});
test('multiple USB IDs preserve partial coverage and deduplicate identities', () => {
  const item = record(0x37b0, 9);
  item.identifiers.push({ vendorId: 0x37b0, productId: 0xffff }, { vendorId: 0x37b0, productId: 9 });
  const result = catalogSupport(item);
  assert.equal(result.partial, true);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].productId, 9);
});
test('catalog rows show scoped feature coverage and keep USB identifiers in the connection selector', async () => {
  const devices = [
    record(0x361d, 0x0100, {
      id: 'ulx',
      model: 'ULX',
      identityKind: 'receiver-or-accessory',
      identifiers: [
        { vendorId: 0x361d, productId: 0x0100 },
        { vendorId: 0x361d, productId: 0x0101 }
      ]
    }),
    record(0x046d, 0xc084, { id: 'g102', model: 'G102' }),
    record(0x258a, 0x0027, { id: 'readonly', model: 'Read only fixture' }),
    record(0x33e4, 0x5618, { id: 'supported', model: 'Supported fixture' }),
    record(0x1532, 0xffff, { id: 'unknown', model: 'Unadapted' })
  ];
  const h = await mount(
    'components/compatibility-catalog.tsx',
    'CompatibilityCatalog',
    {
      onConnect: () => {},
      initialData: {
        devices,
        stats: { devices: devices.length, sources: 1, upstreamVerified: devices.length },
        pagination: { offset: 0, limit: 40, total: devices.length, hasMore: false }
      }
    },
    {
      '@/lib/i18n': { useI18n: () => ({ locale: 'zh', t: value => value }) },
      '@/lib/catalog-lookup': {
        loadPublicCatalog() {
          throw new Error('No network expected');
        }
      },
      '@/lib/protocols/adapter-metadata': { adapterFunctions },
      '@/lib/catalog-view': catalogView,
      '@/lib/catalog-support-view': supportView,
      '@/shared/device-schema.mjs': await vite.ssrLoadModule('/shared/device-schema.mjs'),
      'lucide-react': await import('lucide-react')
    }
  );
  try {
    assert.deepEqual(h.stubbedComponentImports, []);
    const collapsedHtml = renderToStaticMarkup(h.flush());
    assert.doesNotMatch(collapsedHtml, /<tr class="compatibility-record"/);
    h.find(node => node.type === 'details' && node.key === 'fixture').props.onToggle({
      currentTarget: { open: true }
    });
    const html = renderToStaticMarkup(h.flush());
    const rows = [...html.matchAll(/<tr class="compatibility-record"[^>]*>([\s\S]*?)<\/tr>/g)].map(
      match => match[1]
    );
    const ulx = rows.find(row => row.includes('<span>ULX</span>'));
    const g102 = rows.find(row => row.includes('<span>G102</span>'));
    const readonly = rows.find(row => row.includes('<span>Read only fixture</span>'));
    const supported = rows.find(row => row.includes('<span>Supported fixture</span>'));
    const unknown = rows.find(row => row.includes('<span>Unadapted</span>'));
    assert.match(ulx, /data-status="supported"/);
    assert.equal((ulx.match(/data-coverage="conditional"/g) || []).length, 4);
    assert.equal((ulx.match(/data-coverage="none"/g) || []).length, catalogFeatures.length - 4);
    assert.match(ulx, /仅部分连接/);
    assert.match(g102, /data-status="supported"/);
    assert.equal((g102.match(/data-coverage="conditional"/g) || []).length, 2);
    assert.equal((g102.match(/data-coverage="none"/g) || []).length, catalogFeatures.length - 2);
    assert.match(readonly, /data-status="read-only"/);
    assert.equal((readonly.match(/data-coverage="read-only"/g) || []).length, 2);
    assert.match(supported, /data-status="supported"/);
    assert.equal((supported.match(/data-coverage="adjustable"/g) || []).length, 2);
    assert.equal((unknown.match(/data-coverage="none"/g) || []).length, catalogFeatures.length);
    assert.match(unknown, /aria-label="尝试识别 Unadapted"/);
    assert.match(g102, /title="DPI · 依型号或连接方式而异"/);
    assert.match(readonly, /title="DPI · 只读"/);
    assert.match(supported, /title="DPI · 可调节"/);
    assert.match(ulx, /<option value=""[^>]*>[^<]*2 个编号<\/option>/);
    assert.match(ulx, /<option[^>]+>接收器 · 361D:0100<\/option>/);
    assert.doesNotMatch(g102, /<select/);
    assert.match(g102, /class="compatibility-connection-label"/);
    assert.equal((g102.match(/<td[ >]/g) || []).length, 4);
    assert.match(g102, /aria-label="连接 G102"/);
    assert.doesNotMatch(g102, /class="compatibility-(?:connect|status)"/);
    assert.doesNotMatch(ulx, /class="compatibility-usb"|读取和修改 DPI、回报率/);
    assert.doesNotMatch(html, /<strong>0<\/strong><span>已验证支持<\/span>|已验证可用/);
    assert.match(html, /<details class="compatibility-brand-group"/);
    assert.equal((collapsedHtml.match(/<details class="compatibility-brand-group" open/g) || []).length, 0);
    assert.match(html, /个型号与配件 · \d+ 个品牌/);
    assert.match(html, /可调节/);
    assert.match(html, /依型号或连接方式而异/);
    assert.doesNotMatch(g102, /需连接确认/);
    assert.doesNotMatch(html, /已有真机验证记录/);
  } finally {
    h.unmount();
  }
});

test('a protocol-identity source record names its identity as a protocol reply ID', () => {
  const device = record(0x3710, 0x9604, { identityKind: 'protocol-identity', identifiers: [] });
  assert.equal(identityLabel(device, false), '协议内型号');
  assert.equal(identityLabel(device, true), 'Protocol reply ID');
});

const sourceRecords = (
  await Promise.all(
    ['openmouse-catalog', 'vendor-catalog'].map(async name => {
      const snapshot = JSON.parse(
        await readFile(new URL(`../data/upstream/${name}.json`, import.meta.url), 'utf8')
      );
      return snapshot.records.map(item => ({ ...item, sourceId: snapshot.id }));
    })
  )
).flat();
test('complete source catalog preserves rows and adds exactly missing runtime USB candidates', () => {
  const view = buildCatalogView(sourceRecords);
  const supplemental = view.filter(item => item.record.sourceId === 'driverless-adapters');
  assert.equal(view.length, sourceRecords.length + supplemental.length);
  const sourceUsb = new Set(
    sourceRecords
      .filter(row =>
        ['usb-product', 'receiver-or-accessory', 'vendor-declared-transport'].includes(row.identityKind)
      )
      .flatMap(row => row.identifiers.map(id => `${id.vendorId}:${id.productId}`))
  );
  const expected = ADAPTER_CANDIDATES.filter(
    candidate => !sourceUsb.has(`${candidate.vendorId}:${candidate.productId}`)
  );
  assert.deepEqual(
    [
      ...new Set(
        supplemental.flatMap(row => row.record.identifiers.map(id => `${id.vendorId}:${id.productId}`))
      )
    ].sort(),
    expected.map(id => `${id.vendorId}:${id.productId}`).sort()
  );
  assert.equal(
    view.filter(item => item.status === 'supported' || item.status === 'experimental-support').length,
    view.filter(item => item.support.matches.some(adapter => adapter.writeMode !== 'read-only')).length
  );
  assert.equal(
    new Set(
      view.flatMap(item => item.support.matches.map(adapter => `${adapter.vendorId}:${adapter.productId}`))
    ).size,
    ADAPTER_CANDIDATES.length
  );
});
test('non-USB records do not suppress missing adapters and duplicate source identities remain separate', () => {
  const records = [
    record(0x046d, 0xc084, { id: 'one', sourceId: 'source-a' }),
    record(0x046d, 0xc084, { id: 'one', sourceId: 'source-b' }),
    record(0x3710, 0x9604, { id: 'protocol', identityKind: 'protocol-identity' })
  ];
  const view = buildCatalogView(records);
  assert.equal(view.filter(item => item.record.id === 'one').length, 2);
  assert.equal(
    view.filter(
      item =>
        item.record.sourceId === 'driverless-adapters' && item.record.identifiers[0].productId === 0x9604
    ).length,
    1
  );
});
test('filters cover late-page brands and USB formats with all conditions applied before pagination', () => {
  const view = buildCatalogView(sourceRecords);
  for (const query of ['046D:C084', '0x046D:0xC084', '046D / C084']) {
    const result = filterCatalog(view, {
      ...EMPTY_CATALOG_FILTERS,
      query,
      brand: 'logitech',
      feature: 'dpi',
      connection: 'wired'
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].record.identifiers[0].productId, 0xc084);
  }
  const lamzu = filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, brand: 'LaMzU' });
  assert.ok(lamzu.length > 40);
  assert.ok(lamzu.every(item => item.brandKey === 'lamzu'));
  assert.ok(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, query: 'Zaunkoenig' }).length > 0);
  assert.ok(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, query: '0x3710:0x9604' }).length > 0);
});
test('source verification, declared specifications and missing connection claims never invent runtime support', () => {
  const records = [
    record(1, 1, {
      id: 'verified',
      upstreamVerified: true,
      capabilities: { maxDpi: 30000, pollingRate: 8000 }
    }),
    record(1, 2, { id: 'unverified', upstreamVerified: false }),
    record(1, 3, { id: 'unmarked', upstreamVerified: null })
  ];
  const view = buildCatalogView(records, false);
  assert.equal(filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, status: 'supported' }).length, 0);
  assert.deepEqual(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, source: 'unverified' }).map(item => item.record.id),
    ['unverified']
  );
  assert.deepEqual(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, source: 'unmarked' }).map(item => item.record.id),
    ['unmarked']
  );
  assert.equal(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, source: 'verified', feature: 'dpi' }).length,
    0
  );
  assert.equal(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, source: 'verified', connection: 'wired' }).length,
    0
  );
  assert.equal(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, source: 'verified', connection: 'unknown' }).length,
    1
  );
});
test('USB, connection and function filters cannot combine capabilities from two different candidates', () => {
  const mixed = record(0x046d, 0xc084, {
    identifiers: [
      { vendorId: 0x046d, productId: 0xc084 },
      { vendorId: 0x1532, productId: 0x00e6 },
      { vendorId: 1, productId: 2 }
    ]
  });
  const view = buildCatalogView([mixed], false);
  assert.equal(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, query: '1532:00E6', feature: 'dpi' }).length,
    1
  );
  assert.equal(
    filterCatalog(view, {
      ...EMPTY_CATALOG_FILTERS,
      query: '046D:C084',
      connection: 'receiver',
      feature: 'dpi'
    }).length,
    0
  );
  const read = filterCatalog(view, {
    ...EMPTY_CATALOG_FILTERS,
    query: '1532:00E6',
    connection: 'receiver',
    feature: 'battery'
  });
  assert.equal(read.length, 1);
  assert.equal(read[0].status, 'supported');
  assert.equal(read[0].support.matches.length, 1);
  assert.equal(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, query: '0001:0002', status: 'not-adapted' }).length,
    1
  );
});
const revision = `sha256:${'a'.repeat(64)}`;
const paged = (offset, records = sourceRecords, extra = {}) => ({
  devices: records.slice(offset, offset + 200),
  catalogRevision: revision,
  stats: { devices: records.length, sources: 1, upstreamVerified: 0 },
  pagination: { offset, limit: 200, total: records.length, hasMore: offset + 200 < records.length },
  ...extra
});
test('loader obtains every unfiltered source page before returning a complete snapshot', async () => {
  const requests = [];
  const full = await loadCompleteCatalog(async params => {
    requests.push(params.toString());
    return paged(Number(params.get('offset')));
  });
  const pinned = new URLSearchParams({ catalogRevision: revision });
  assert.deepEqual(requests, [
    'limit=200&offset=0',
    `limit=200&offset=200&${pinned}`,
    `limit=200&offset=400&${pinned}`
  ]);
  assert.equal(full.devices.length, 594);
  assert.equal(full.pagination.hasMore, false);
});
test('loader rejects failed, duplicate, incomplete or cross-revision pages', async () => {
  await assert.rejects(
    loadCompleteCatalog(async params => {
      const offset = Number(params.get('offset'));
      if (offset === 400) throw new Error('fixture failure');
      return paged(offset);
    }),
    /fixture failure/
  );
  await assert.rejects(
    loadCompleteCatalog(async params => {
      const offset = Number(params.get('offset'));
      const result = paged(offset);
      if (offset === 200) result.devices[0] = sourceRecords[0];
      return result;
    }),
    /Incomplete catalog snapshot/
  );
  await assert.rejects(
    loadCompleteCatalog(async params => {
      const offset = Number(params.get('offset'));
      return paged(
        offset,
        sourceRecords,
        offset === 200 ? { catalogRevision: `sha256:${'b'.repeat(64)}` } : {}
      );
    }),
    /Catalog changed/
  );
  await assert.rejects(
    loadCompleteCatalog(async params => {
      const offset = Number(params.get('offset'));
      const result = paged(offset);
      if (offset === 400) result.devices = [];
      return result;
    }),
    /Incomplete catalog snapshot/
  );
});
test('the public catalog downloads once for the support tab and the device result card, and retries after a failure', async () => {
  const original = globalThis.fetch,
    requests = [];
  let outage = true;
  globalThis.fetch = async url => {
    requests.push(String(url));
    if (outage) return Response.json({ error: 'fixture outage' }, { status: 503 });
    return Response.json(paged(Number(new URL(url, 'http://fixture.test').searchParams.get('offset'))));
  };
  try {
    await assert.rejects(loadPublicCatalog(), /fixture outage/);
    outage = false;
    requests.length = 0;
    const [tab, card] = await Promise.all([loadPublicCatalog(), loadPublicCatalog()]);
    assert.equal(tab, card);
    assert.equal(await loadPublicCatalog(), tab);
    assert.equal(tab.devices.length, sourceRecords.length);
    assert.deepEqual(
      requests.map(url => new URL(url, 'http://fixture.test').searchParams.get('offset')),
      ['0', '200', '400']
    );
  } finally {
    globalThis.fetch = original;
  }
});
test('the Device support tab renders the shared public catalog', async () => {
  let loads = 0;
  const devices = [
    record(0x1234, 0x5678, { id: 'shared', brand: 'Sharedfixture', model: 'Shared fixture mouse' })
  ];
  const h = await mount(
    'components/compatibility-catalog.tsx',
    'CompatibilityCatalog',
    { onConnect: () => {}, initialData: null },
    {
      '@/lib/i18n': { useI18n: () => ({ locale: 'zh', t: value => value }) },
      '@/lib/catalog-lookup': {
        loadPublicCatalog() {
          loads++;
          return Promise.resolve(paged(0, devices));
        }
      },
      '@/lib/protocols/adapter-metadata': { adapterFunctions },
      '@/lib/catalog-view': catalogView,
      '@/lib/catalog-support-view': supportView,
      '@/shared/device-schema.mjs': await import('../shared/device-schema.mjs'),
      'lucide-react': await import('lucide-react')
    }
  );
  try {
    assert.deepEqual(h.stubbedComponentImports, []);
    await h.settle();
    assert.equal(loads, 1);
    assert.match(
      renderToStaticMarkup(h.flush()),
      /<span class="compatibility-brand-name">Sharedfixture<\/span>/
    );
  } finally {
    h.unmount();
  }
});

test('unspecified wireless is never inferred to mean Bluetooth', () => {
  const view = buildCatalogView(
    [
      record(1, 1, { id: 'wireless', declaredConnection: 'wireless' }),
      record(1, 2, { id: 'high-rate', declaredConnection: 'wireless-high-rate' }),
      record(1, 3, { id: 'bluetooth', declaredConnection: 'bluetooth' }),
      record(1, 4, { id: 'unknown', model: 'Bluetooth mouse' })
    ],
    false
  );
  assert.deepEqual(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, connection: 'bluetooth' }).map(item => item.record.id),
    ['bluetooth']
  );
  assert.deepEqual(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, connection: 'wireless' })
      .map(item => item.record.id)
      .sort(),
    ['high-rate', 'wireless']
  );
  assert.deepEqual(
    filterCatalog(view, { ...EMPTY_CATALOG_FILTERS, connection: 'unknown' }).map(item => item.record.id),
    ['unknown']
  );
});

test('Razer overall brightness catalog metadata belongs only to the two exact candidate flags', async () => {
  assert.deepEqual(
    RAZER_CANDIDATES.filter(row => row.overallBrightness).map(row => row.productId),
    [0x99, 0xcb]
  );
  for (const row of RAZER_CANDIDATES) {
    const metadata = ADAPTER_CANDIDATES.find(
      adapter => adapter.vendorId === row.vendorId && adapter.productId === row.productId
    );
    if (row.profile.format === 'openrazer')
      assert.equal(metadata.conditionalFeatures.includes('lighting'), row.overallBrightness);
    const description = adapterFunctions(metadata, true);
    assert.equal(description.includes('overall brightness'), row.overallBrightness);
    if (row.overallBrightness) {
      assert.match(description, /No hardware verification/);
      assert.ok(row.evidence.some(url => url.includes('eea6927e6620a402b3120097baba5077826f8144')));
      assert.ok(row.evidence.some(url => url.includes('6820f9da169d354bc7e6e93a0aa8683a6bb75792')));
    }
  }
});
