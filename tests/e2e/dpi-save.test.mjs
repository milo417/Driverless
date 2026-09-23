import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialScyrox, openMousePage, readVirtualDevice, recordStatusHistory, scyroxHook, waitForStatus, waitForStatusHistory, waitForText } from './helpers.mjs';

// The frame the official Scyrox web app sent to set the active stage to
// 1200 DPI: SET (7), address 16 (stage 2), 4 bytes of X/Y data, checksum.
const setDpi1200 = officialScyrox.actions.find(action => action.name === 'Set DPI 1200').writes;

test('saving a DPI change sends the SET frame and shows the value read back', { timeout: 15_000 }, async t => {
  const { page, pageErrors } = await openMousePage(t, scyroxHook());
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Settings ready');
  const stage2 = page.locator('.mc-stage-tile[data-stage="2"]');

  await page.getByLabel('Stage 2 DPI').fill('1200');
  await waitForText(stage2.locator('.mc-stage-state'), 'Active · Unsaved');
  assert.deepEqual((await readVirtualDevice(page)).writes, [], 'editing alone writes nothing');

  await recordStatusHistory(page);
  await page.locator('.mc-dpi-editor').getByRole('button', { name: 'Save' }).click();
  // The Scyrox session reports one write step, "Applying settings". Only the
  // Koone and CompX sessions report the finer checking, sending and
  // verifying steps.
  await waitForStatusHistory(page, ['Settings ready', 'Applying settings', 'Settings ready']);

  // The device received exactly the official frame, once, and stored it.
  const device = await readVirtualDevice(page);
  assert.deepEqual(device.writes, setDpi1200);
  assert.deepEqual(device.config.slice(16, 20), setDpi1200[0].slice(5, 9));

  // The page shows the value read back from the device, no longer as a draft.
  await page.getByRole('button', { name: 'Stage 2, 1200 DPI' }).waitFor();
  await waitForText(stage2.locator('.mc-stage-state'), 'Active');
  // The write set Y to 1200 as well, so the separate "Y 1,000" is gone.
  assert.equal(await page.getByText('Y 1,000', { exact: true }).count(), 0);
  assert.deepEqual(pageErrors, []);
});
