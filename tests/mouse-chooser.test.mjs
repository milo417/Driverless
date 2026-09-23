// The Connect mouse chooser filters: built from the driver registry, never a
// hand list, and wide enough that every device a driver accepts is offered.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { mouseChooserFilters, DESCRIPTOR_CHOOSER_RULES } = await vite.ssrLoadModule('/lib/mouse-chooser.ts');
const { ADAPTER_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
const { MOUSE_DRIVERS, matchRuntimeAdapter } = await vite.ssrLoadModule('/lib/protocols/registry.ts');

// What Chrome checks: IDs on the device, usages on any top-level collection.
const offers = (filter, device) => filter.vendorId === device.vendorId
  && (filter.productId === undefined || filter.productId === device.productId)
  && (filter.usagePage === undefined && filter.usage === undefined || device.collections.some(collection =>
    (filter.usagePage === undefined || collection.usagePage === filter.usagePage) && (filter.usage === undefined || collection.usage === filter.usage)));
const offered = device => mouseChooserFilters().some(filter => offers(filter, device));
const report = (reportId, bytes) => ({ reportId, items: [{ reportSize: 8, reportCount: bytes }] });
const collection = fields => ({ usagePage: 0xff00, usage: 1, children: [], inputReports: [], outputReports: [], featureReports: [], ...fields });
const listed = (vendorId, productId) => ADAPTER_CANDIDATES.some(row => row.vendorId === vendorId && row.productId === productId);

test('every USB ID a driver lists is one exact filter, followed by the descriptor rules', () => {
  const filters = mouseChooserFilters();
  const ids = [...new Map(ADAPTER_CANDIDATES.map(row => [`${row.vendorId}:${row.productId}`, { vendorId: row.vendorId, productId: row.productId }])).values()];
  assert.deepEqual(filters, [...ids, ...DESCRIPTOR_CHOOSER_RULES]);
  assert.ok(ids.length > 400, `${ids.length} USB IDs`);
  // Every registered driver is reachable through at least one of them.
  for (const driver of MOUSE_DRIVERS) assert.ok(ADAPTER_CANDIDATES.some(row => driver.adapterIds.includes(row.adapterId)), driver.id);
  // Each filter names a vendor: nothing lets every HID device through.
  assert.ok(filters.every(filter => Number.isInteger(filter.vendorId) && filter.vendorId > 0 && filter.vendorId <= 0xffff));
  // A fresh copy each time, so a caller cannot change the next chooser.
  filters[0].vendorId = 0;
  assert.notEqual(mouseChooserFilters()[0].vendorId, 0);
});

test('devices that drivers accept by descriptor alone are offered too', () => {
  // A Logitech product outside every list, with the long HID++ channel.
  const hidpp = { vendorId: 0x046d, productId: 0xc0fe, productName: 'Future Logitech mouse', collections: [collection({ usagePage: 0xff00, usage: 2, inputReports: [report(0x11, 19)], outputReports: [report(0x11, 19)] })] };
  // An MCHOSE product outside the model table, with its configuration channel.
  const mchose = { vendorId: 0x3837, productId: 0x7777, productName: 'Future MCHOSE mouse', collections: [collection({ usagePage: 0xff01, usage: 1, featureReports: [report(0x11, 32), report(0x12, 64)] })] };
  for (const [device, adapterId] of [[hidpp, 'logitech-hidpp20-discovered'], [mchose, 'mchose-mhub-config']]) {
    assert.equal(listed(device.vendorId, device.productId), false, 'not a listed USB ID');
    assert.equal(matchRuntimeAdapter(device)?.adapterId, adapterId);
    assert.equal(offered(device), true, adapterId);
  }
});

test('a device no driver knows is not offered, and a listed ID is offered whatever its interfaces', () => {
  const unknown = { vendorId: 0x1209, productId: 0x0001, collections: [collection({ usagePage: 0xff00, usage: 2 })] };
  assert.equal(offered(unknown), false);
  // Same vendor as the HID++ rule, but only a keyboard collection: not offered.
  assert.equal(offered({ vendorId: 0x046d, productId: 0xc0fe, collections: [collection({ usagePage: 1, usage: 6 })] }), false);
  // A listed ID is offered with every interface, so the page can still pick
  // the configuration interface among a receiver's keyboard and mouse ones.
  const scyrox = ADAPTER_CANDIDATES.find(row => row.adapterId === 'scyrox-config');
  assert.equal(offered({ vendorId: scyrox.vendorId, productId: scyrox.productId, collections: [collection({ usagePage: 1, usage: 2 })] }), true);
});
