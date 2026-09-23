import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialScyrox, openMousePage, readVirtualDevice, recordStatusHistory, scyroxHook, waitForStatus, waitForStatusHistory, waitForText } from './helpers.mjs';

const setDpi1200 = officialScyrox.actions.find(action => action.name === 'Set DPI 1200').writes;

test('a write the device does not keep shows an error, not the requested value', { timeout: 15_000 }, async t => {
  const { page, pageErrors } = await openMousePage(t, scyroxHook());
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Settings ready');
  const configBefore = (await readVirtualDevice(page)).config;

  // The device acknowledges the next SET frame but does not store it.
  await page.evaluate(() => window.DriverlessVirtualHid.inject({ kind: 'echo-without-store', opcode: 7 }));
  await page.getByLabel('Stage 2 DPI').fill('1200');
  await recordStatusHistory(page);
  await page.locator('.mc-dpi-editor').getByRole('button', { name: 'Save' }).click();
  await waitForStatusHistory(page, ['Settings ready', 'Applying settings', 'Settings operation failed']);

  await page.getByRole('alert').filter({ hasText: 'Scyrox did not retain the requested setting.' }).waitFor();
  await page.getByText('Current device values are unconfirmed.').waitFor();
  // The stage still shows the last value read from the device. 1200 is only
  // kept as an unsaved draft in the input, and it cannot be saved again
  // until the device is read again.
  await page.getByRole('button', { name: 'Stage 2, 800 DPI' }).waitFor();
  await waitForText(page.locator('.mc-stage-tile[data-stage="2"] .mc-stage-state'), 'Active · Unsaved');
  assert.equal(await page.getByRole('button', { name: /1200 DPI/ }).count(), 0);
  await page.locator('.mc-dpi-editor').getByRole('button', { name: 'Save', disabled: true }).waitFor();

  // The device got the frame once (no retry) and its memory did not change.
  const device = await readVirtualDevice(page);
  assert.deepEqual(device.writes, setDpi1200);
  assert.deepEqual(device.config, configBefore);
  assert.deepEqual(pageErrors, []);
});
