import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { requestCatalogDevices, CatalogDeviceMismatchError } = await vite.ssrLoadModule('/lib/catalog-connection.ts');
const target = { name: 'Catalog model', identifiers: [{ vendorId: 0x373e, productId: 0x006b }] };
const actual = { vendorId: 0x373e, productId: 0x006b, productName: 'Actual shared receiver', collections: [] };

test('catalog selection requests only the target USB IDs within the original click', async () => {
  let clicking = true;
  let calls = 0;
  const selection = requestCatalogDevices({ requestDevice(options) {
    assert.equal(clicking, true);
    calls += 1;
    assert.deepEqual(options, { filters: [{ vendorId: 0x373e, productId: 0x006b }] });
    return Promise.resolve([actual]);
  } }, { ...target, identifiers: [...target.identifiers, ...target.identifiers] });
  clicking = false;
  assert.equal(calls, 1);
  const result = await selection;
  assert.equal(result.devices[0], actual);
  assert.equal(result.devices[0].productName, 'Actual shared receiver');
  assert.equal(result.identificationOnly, false);
});

test('a target without USB IDs opens a generic chooser for identification only', async () => {
  const result = await requestCatalogDevices({ requestDevice(options) {
    assert.deepEqual(options, { filters: [] });
    return Promise.resolve([actual]);
  } }, { name: 'Model with no IDs', identifiers: [] });
  assert.equal(result.devices[0], actual);
  assert.equal(result.identificationOnly, true);
});

test('an empty selection and browser cancellation do not supply a replacement device', async () => {
  const result = await requestCatalogDevices({ requestDevice: async () => [] }, target);
  assert.deepEqual(result.devices, []);
  const cancelled = Object.assign(new Error('Cancelled'), { name: 'NotFoundError' });
  await assert.rejects(requestCatalogDevices({ requestDevice: async () => { throw cancelled; } }, target), error => error === cancelled);
});

test('a mismatched device cannot be selected for the requested catalog product', async () => {
  const other = { ...actual, vendorId: 0x1234 };
  await assert.rejects(requestCatalogDevices({ requestDevice: async () => [other] }, target), CatalogDeviceMismatchError);
  const result = await requestCatalogDevices({ requestDevice: async () => [other, actual] }, target);
  assert.deepEqual(result.devices, [actual]);
});

test('invalid USB IDs cannot accidentally widen the chooser', async () => {
  for (const identifiers of [[{ vendorId: '14142', productId: 107 }], [{ vendorId: 0x373e, productId: -1 }], [{ vendorId: 0x373e, productId: 0x10000 }], [{ vendorId: 0x373e, productId: 1.5 }], [{ vendorId: NaN, productId: 107 }]]) {
    await assert.rejects(requestCatalogDevices({ requestDevice() { assert.fail('Invalid IDs must not open a chooser'); } }, { ...target, identifiers }), /Invalid catalog USB identifier/);
  }
});
