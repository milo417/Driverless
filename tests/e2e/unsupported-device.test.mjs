import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMousePage, readVirtualDevice, scyroxHook, waitForStatus } from './helpers.mjs';

test('a device with unknown USB IDs shows the unsupported result', { timeout: 15_000 }, async t => {
  // The same virtual device model, but with USB IDs no Driverless adapter knows.
  const { page, pageErrors } = await openMousePage(t, scyroxHook({ vendorId: 0x1234, productId: 0x5678 }));
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Interface not adapted');

  await page.getByRole('heading', { name: 'No settings adapter is available for this interface' }).waitFor();
  await page.getByText('Connect a mouse to view settings.').waitFor();
  assert.equal(await page.getByRole('group', { name: 'DPI stages' }).count(), 0);
  // The page still works: another device can be connected.
  await page.getByRole('button', { name: 'Connect another device', disabled: false }).waitFor();

  // The page never opened the unknown device or sent it anything.
  const device = await readVirtualDevice(page);
  assert.equal(device.opens, 0);
  assert.deepEqual(device.trace, []);
  assert.deepEqual(pageErrors, []);
});
