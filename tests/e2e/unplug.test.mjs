import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialScyrox, openMousePage, readVirtualDevice, recordStatusHistory, scyroxHook, waitForStatus, waitForStatusHistory } from './helpers.mjs';

const setDpi1200 = officialScyrox.actions.find(action => action.name === 'Set DPI 1200').writes;

async function waitForDisconnectedPage(page) {
  await page.getByText('The USB device disconnected. Settings operations stopped.').waitFor();
  await page.getByText('Device disconnected. Reconnect to continue adjusting settings.').waitFor();
  // No settings are shown as current any more.
  await page.getByText('Connect a mouse to view settings.').waitFor();
  assert.equal(await page.getByRole('group', { name: 'DPI stages' }).count(), 0);
  await page.getByRole('button', { name: 'Connect another device', disabled: false }).waitFor();
}

test('unplugging the mouse during a session shows it as disconnected', { timeout: 15_000 }, async t => {
  const { page, pageErrors } = await openMousePage(t, scyroxHook());
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Settings ready');

  await recordStatusHistory(page);
  await page.evaluate(() => window.DriverlessVirtualHid.close()); // unplug
  await waitForStatusHistory(page, ['Settings ready', 'Disconnected']);
  await waitForDisconnectedPage(page);

  // The device was opened once and the page did not try to open it again.
  const device = await readVirtualDevice(page);
  assert.equal(device.connected, false);
  assert.equal(device.opens, 1);
  assert.deepEqual(device.writes, []);
  assert.deepEqual(pageErrors, []);
});

test('unplugging the mouse while a change is written shows it as disconnected', { timeout: 15_000 }, async t => {
  const { page, pageErrors } = await openMousePage(t, scyroxHook());
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Settings ready');

  // The device stores the next SET frame, then is unplugged before it answers.
  await page.evaluate(() => window.DriverlessVirtualHid.inject({ kind: 'disconnect-after-write', opcode: 7 }));
  await page.getByLabel('Stage 2 DPI').fill('1200');
  await recordStatusHistory(page);
  await page.locator('.mc-dpi-editor').getByRole('button', { name: 'Save' }).click();
  await waitForStatusHistory(page, ['Settings ready', 'Applying settings', 'Disconnected']);
  await waitForDisconnectedPage(page);

  const device = await readVirtualDevice(page);
  assert.equal(device.connected, false);
  assert.equal(device.opens, 1);
  assert.deepEqual(device.writes, setDpi1200);
  assert.deepEqual(pageErrors, []);
});
