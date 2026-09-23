import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialScyrox, openMousePage, readVirtualDevice, scyroxHook, scyroxSeed, waitForStatus, waitForText } from './helpers.mjs';

test('connecting shows the device with the DPI and polling rate it reports', { timeout: 15_000 }, async t => {
  // The official Scyrox web app showed this same device memory as
  // 800 DPI (Y 1000) at 1000 Hz. The page must show the same.
  assert.deepEqual(officialScyrox.initial, { dpiX: 800, dpiY: 1000, pollingHz: 1000, settingsWrites: 0, configHex: scyroxSeed.configHex });

  const { page, pageErrors } = await openMousePage(t, scyroxHook());
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Settings ready');

  await page.getByRole('heading', { name: 'Scyrox virtual protocol device' }).waitFor();
  await page.getByRole('button', { name: 'Stage 1, 400 DPI' }).waitFor();
  await page.getByRole('button', { name: 'Stage 2, 800 DPI' }).waitFor();
  await page.getByRole('button', { name: 'Stage 3, 1600 DPI' }).waitFor();
  await waitForText(page.locator('.mc-stage-tile[data-stage="2"] .mc-stage-state'), 'Active');
  await page.getByText('Y 1,000', { exact: true }).waitFor();
  await waitForText(page.getByRole('group', { name: 'Polling rate' }).getByRole('button', { pressed: true }), '1,000 Hz');

  // Connecting only reads: the device was opened once and got no SET frame.
  const device = await readVirtualDevice(page);
  assert.equal(device.opens, 1);
  assert.ok(device.trace.some(row => row.kind === 'send' && row.bytes[0] === 8), 'the page read the device memory');
  assert.deepEqual(device.writes, []);
  assert.deepEqual(pageErrors, []);
});
