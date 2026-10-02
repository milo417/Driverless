// The Connect mouse chooser lists only devices a registered driver can accept.
// These tests hold the filters to the registry itself: a driver that accepts a
// USB ID the filters leave out would hide a supported mouse from the list.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { MOUSE_CHOOSER_FILTERS, DESCRIPTOR_CHOOSER_RULES, chooserFilterAdmits } =
  await vite.ssrLoadModule('/lib/chooser-filters.ts');
const { ADAPTER_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const { MOUSE_DRIVERS, matchRuntimeAdapter } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { MCHOSE_VENDOR_IDS } = await vite.ssrLoadModule('/lib/protocols/mchose-candidates.ts');

const admitted = device => MOUSE_CHOOSER_FILTERS.some(filter => chooserFilterAdmits(filter, device));
const report = (reportId, bytes) => ({ reportId, items: [{ reportSize: 8, reportCount: bytes }] });
const collection = (usagePage, usage, extra = {}) => ({
  usagePage,
  usage,
  children: [],
  inputReports: [],
  outputReports: [],
  featureReports: [],
  ...extra
});

test('every USB product a driver lists is in the chooser filters, once', () => {
  const products = MOUSE_CHOOSER_FILTERS.filter(filter => filter.productId !== undefined);
  const keys = products.map(filter => `${filter.vendorId}:${filter.productId}`);
  assert.equal(new Set(keys).size, keys.length, 'no duplicate product filters');
  assert.deepEqual(new Set(keys), new Set(ADAPTER_CANDIDATES.map(row => `${row.vendorId}:${row.productId}`)));
  for (const filter of MOUSE_CHOOSER_FILTERS) {
    assert.ok(Object.keys(filter).length > 0, 'an empty filter would list every HID device');
    for (const value of Object.values(filter))
      assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffff, JSON.stringify(filter));
  }
  assert.deepEqual(MOUSE_CHOOSER_FILTERS.slice(products.length), [...DESCRIPTOR_CHOOSER_RULES]);
});

test('no driver accepts a USB ID that the filters leave out', () => {
  // Every matcher checks the USB ID before it reads the descriptor. A device
  // whose collections the matcher starts to read has passed that USB check,
  // so it must be in the list. Reading `length` alone does not count: some
  // matchers bound the collection count first. The fuzz covers every product
  // ID of every vendor a driver names.
  const dummy = collection(0xff00, 1);
  let read = false;
  const collections = new Proxy([dummy], {
    get(target, property, receiver) {
      if (property !== 'length') read = true;
      return Reflect.get(target, property, receiver);
    }
  });
  const vendors = [
    ...new Set([
      ...ADAPTER_CANDIDATES.map(row => row.vendorId),
      ...DESCRIPTOR_CHOOSER_RULES.map(rule => rule.vendorId)
    ])
  ];
  const accepted = new Map();
  for (const vendorId of vendors)
    for (let productId = 0; productId <= 0xffff; productId++) {
      const device = { vendorId, productId, productName: 'fuzz', collections };
      for (const driver of MOUSE_DRIVERS) {
        read = false;
        try {
          driver.match(device);
        } catch {
          read = true;
        }
        if (!read) continue;
        accepted.set(driver.id, (accepted.get(driver.id) ?? 0) + 1);
        // Admitted by product ID, or by vendor for a descriptor rule.
        const covered = MOUSE_CHOOSER_FILTERS.some(
          filter =>
            filter.vendorId === vendorId && (filter.productId === undefined || filter.productId === productId)
        );
        assert.ok(
          covered,
          `${driver.id} accepts ${vendorId.toString(16)}:${productId.toString(16)}, which the chooser does not list`
        );
      }
    }
  // The probe really reached every driver's descriptor check, so a silent
  // matcher cannot pass this test by never reading its collections.
  assert.deepEqual(
    MOUSE_DRIVERS.filter(driver => !accepted.get(driver.id)).map(driver => driver.id),
    []
  );
});

test('descriptor rules admit the unlisted devices their drivers recognize, and nothing else', () => {
  // A Logitech product ID no table names, with the HID++ long channel.
  const long = report(0x11, 19);
  const hidpp = {
    vendorId: 0x046d,
    productId: 0xc0ff,
    productName: 'Logitech mouse',
    collections: [collection(0xff00, 0x0002, { inputReports: [long], outputReports: [long] })]
  };
  assert.equal(
    ADAPTER_CANDIDATES.some(row => row.vendorId === hidpp.vendorId && row.productId === hidpp.productId),
    false
  );
  assert.equal(matchRuntimeAdapter(hidpp)?.adapterId, 'logitech-hidpp20-discovered');
  assert.equal(admitted(hidpp), true);
  // The same product with only its mouse input collection is not listed.
  assert.equal(admitted({ ...hidpp, collections: [collection(0x0001, 0x0002)] }), false);

  // An MCHOSE product ID no table names, with the M HUB channel.
  for (const vendorId of MCHOSE_VENDOR_IDS) {
    const mchose = {
      vendorId,
      productId: 0x7777,
      productName: 'MCHOSE mouse',
      collections: [collection(0xff01, 0x0001, { featureReports: [report(0x11, 20), report(0x12, 64)] })]
    };
    assert.equal(matchRuntimeAdapter(mchose)?.adapterId, 'mchose-mhub-config');
    assert.equal(admitted(mchose), true);
  }

  // A device no driver knows is not listed at all.
  assert.equal(
    admitted({ vendorId: 0x1209, productId: 0x0001, collections: [collection(0xff00, 0x0001)] }),
    false
  );
});

test('a filter matches the way the browser matches it', () => {
  const device = {
    vendorId: 0x3554,
    productId: 0xf5f6,
    collections: [collection(0x0001, 0x0002), collection(0xff02, 0x0002)]
  };
  assert.equal(chooserFilterAdmits({ vendorId: 0x3554, productId: 0xf5f6 }, device), true);
  assert.equal(chooserFilterAdmits({ vendorId: 0x3554, productId: 0xf5f7 }, device), false);
  assert.equal(chooserFilterAdmits({ vendorId: 0x3554, usagePage: 0xff02 }, device), true);
  assert.equal(chooserFilterAdmits({ vendorId: 0x3554, usagePage: 0xff02, usage: 1 }, device), false);
  // Only top-level collections count, as in Chrome.
  const nested = {
    ...device,
    collections: [collection(0x0001, 0x0002, { children: [collection(0xff02, 0x0002)] })]
  };
  assert.equal(chooserFilterAdmits({ usagePage: 0xff02 }, nested), false);
});
