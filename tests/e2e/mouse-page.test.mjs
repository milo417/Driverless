// The /mouse page in a real browser, driven against a virtual Scyrox mouse.
// Every test checks both what the user sees and what the device received.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  activeStage, button, connectScyrox, device, input, openMousePage, pressedPollingRate, section, startAppAndBrowser, status, virtualScyroxScript,
} from './helpers/mouse-page.mjs';

// The official Scyrox web app was run against this same virtual device. It
// read 800 x 1000 DPI and 1000 Hz from it, and sent this one frame to set
// 1200 DPI: SET (7) at address 16 (stage 2), 4 bytes: 23 23 0 39.
const official = JSON.parse(await readFile(new URL('../../research/artifacts/vendor-virtual-hid-scyrox-20260909.json', import.meta.url), 'utf8'));
const officialSetDpi1200 = official.actions.find(action => action.name === 'Set DPI 1200').writes;

const setup = startAppAndBrowser();

test('connecting shows the device and the DPI and polling rate it holds', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, setup);

  // The device model holds exactly the memory the official app read, so the
  // page must show what the official app showed: 800 x 1000 DPI and 1000 Hz.
  const config = await page.evaluate(`${device}.snapshot().config`);
  assert.equal(Buffer.from(config).toString('hex'), official.initial.configHex);
  const { dpiX, dpiY, pollingHz } = official.initial;

  // What the user sees.
  assert.equal(await page.evaluate(`document.querySelector('.device-session-header h2').textContent`), 'Scyrox virtual protocol device');
  assert.deepEqual(await page.statusHistory(), ['USB selected', 'Reading settings', 'Settings ready']);
  assert.equal(await page.evaluate(`${activeStage}.getAttribute('aria-label')`), `Stage 2, ${dpiX} DPI`);
  assert.equal(await page.evaluate(`${input('Stage 2 DPI')}.value`), String(dpiX));
  assert.match(await page.evaluate(`${section('DPI')}.innerText`), new RegExp(`Y ${dpiY.toLocaleString('en-US')}`));
  assert.deepEqual(await page.evaluate(pressedPollingRate), [`${pollingHz.toLocaleString('en-US')} Hz`]);

  // What the device received: it was opened once and only read.
  assert.equal(await page.evaluate(`${device}.opens`), 1);
  assert.deepEqual(await page.evaluate(`${device}.writes`), []);
  assert.ok(await page.evaluate(`${device}.trace.some(row => row.kind === 'send' && row.bytes[0] === 8)`), 'the page read the configuration memory');
  assert.deepEqual(page.exceptions(), []);
});

test('saving a new DPI sends one SET frame and shows the value read back', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, setup);
  const traceBeforeEdit = await page.evaluate(`${device}.trace.length`);
  await page.fill(input('Stage 2 DPI', section('DPI')), '1200');
  await page.waitFor(`${button('Save', section('DPI'))}?.disabled === false && ${activeStage}?.textContent.includes('Unsaved')`, 'the edit to show as unsaved');

  // Editing alone sends nothing. The page shows the edit as unsaved, so it has
  // handled it, and nothing has reached the device since the settings were
  // read. An autosave that fires before the Save readback finishes would show
  // up below as a second SET frame.
  assert.deepEqual(await page.evaluate(`${device}.trace.slice(${traceBeforeEdit})`), []);
  assert.deepEqual(await page.evaluate(`${device}.writes`), []);

  await page.click(button('Save', section('DPI')));
  await page.waitFor(`${device}.writes.length === 1 && ${status} === 'Settings ready'`, 'the write and its readback to finish');

  // What the device received: the same single frame the official app sends,
  // then reads of the stage 2 bytes to confirm it.
  assert.deepEqual(await page.evaluate(`${device}.writes`), officialSetDpi1200);
  assert.deepEqual(await page.evaluate(`${device}.snapshot().config.slice(16, 20)`), [23, 23, 0, 39]);
  // A GET frame is opcode 8, address in bytes 2-3, length in byte 4.
  const trace = await page.evaluate(`${device}.trace`);
  const set = trace.findIndex(row => row.kind === 'send' && row.bytes[0] === 7);
  const readsStage2 = ({ kind, bytes }) => kind === 'send' && bytes[0] === 8 && bytes[2] * 256 + bytes[3] <= 16 && bytes[2] * 256 + bytes[3] + bytes[4] >= 20;
  assert.ok(trace.slice(set + 1).some(readsStage2), 'the page read stage 2 back after the SET');

  // What the user sees: the write phase, then the value read back.
  assert.deepEqual(await page.statusHistory(), ['USB selected', 'Reading settings', 'Settings ready', 'Applying settings', 'Settings ready']);
  assert.equal(await page.evaluate(`${activeStage}.getAttribute('aria-label')`), 'Stage 2, 1200 DPI');
  assert.doesNotMatch(await page.evaluate(`${activeStage}.textContent`), /Unsaved/);
  assert.equal(await page.evaluate(`${input('Stage 2 DPI')}.value`), '1200');
  assert.equal(await page.evaluate(`${button('Save', section('DPI'))}.disabled`), true, 'nothing left to save');
  assert.deepEqual(page.exceptions(), []);
});

test('a write the device does not keep is reported and not shown as current', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, setup);
  // The device acknowledges the next SET frame but does not store it.
  await page.evaluate(`window.DriverlessVirtualHid.inject({ kind: 'echo-without-store', opcode: 7 })`);
  await page.fill(input('Stage 2 DPI', section('DPI')), '1200');
  await page.click(button('Save', section('DPI')));
  await page.waitFor(`${status} === 'Settings operation failed'`, 'the failed write to be reported');

  // What the device received: one SET frame, no retry, memory unchanged.
  assert.deepEqual(await page.evaluate(`${device}.writes`), officialSetDpi1200);
  assert.deepEqual(await page.evaluate(`${device}.snapshot().config.slice(16, 20)`), [15, 19, 0, 51]);

  // What the user sees: an error, the last read marked unconfirmed, and 1200
  // only as an unsaved edit, never as the stage's value.
  assert.deepEqual(await page.statusHistory(), ['USB selected', 'Reading settings', 'Settings ready', 'Applying settings', 'Settings operation failed']);
  assert.match(await page.evaluate(`document.querySelector('.hs-statusbar [role=alert]').textContent`), /^Scyrox did not retain the requested setting\./);
  assert.match(await page.evaluate(`document.querySelector('.hs-stale-readback').textContent`), /Current device values are unconfirmed/);
  assert.equal(await page.evaluate(`${activeStage}.getAttribute('aria-label')`), 'Stage 2, 800 DPI');
  assert.match(await page.evaluate(`${activeStage}.textContent`), /Active · Unsaved/);
  assert.doesNotMatch(await page.evaluate(`document.querySelector('.mc-stage-picker').innerText`), /1,200/);
  assert.equal(await page.evaluate(`${input('Stage 2 DPI')}.disabled`), true, 'no further edits until the device is read again');
  assert.deepEqual(page.exceptions(), []);
});

test('unplugging the mouse during a session shows it as disconnected', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, setup);
  const traceBeforeUnplug = await page.evaluate(`${device}.trace.length`);
  // Closes the device and fires the WebHID disconnect event, as pulling the cable does.
  await page.evaluate('window.DriverlessVirtualHid.close()');
  await page.waitFor(`${status} === 'Disconnected'`, 'the disconnected state');

  // What the user sees.
  assert.deepEqual(await page.statusHistory(), ['USB selected', 'Reading settings', 'Settings ready', 'Disconnected']);
  assert.equal(await page.evaluate(`document.querySelector('.hs-statusbar [role=status]').textContent`), 'The USB device disconnected. Settings operations stopped.');
  assert.equal(await page.evaluate(`!!document.querySelector('.hs-statusbar [role=alert]')`), false, 'no write was interrupted, so no warning');
  assert.match(await page.evaluate(`document.querySelector('.device-notice').textContent`), /^Device disconnected\. Reconnect to continue adjusting settings\./);
  assert.equal(await page.evaluate(`!!${section('DPI')}`), false, 'the settings are no longer shown');
  assert.equal(await page.evaluate(`${button('Reconnect')}.disabled`), false);

  // What the device received: reads only, and nothing after the unplug but
  // the close the unplug itself caused.
  assert.deepEqual(await page.evaluate(`${device}.writes`), []);
  assert.deepEqual(await page.evaluate(`${device}.trace.slice(${traceBeforeUnplug}).map(row => row.kind)`), ['close']);
  assert.deepEqual(page.exceptions(), []);
});

test('unplugging the mouse while a write is in flight says the write may have reached it', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, setup);
  // The device stores the next SET frame and disconnects before it answers,
  // as pulling the cable in the middle of a write does.
  await page.evaluate(`window.DriverlessVirtualHid.inject({ kind: 'disconnect-after-write', opcode: 7 })`);
  await page.fill(input('Stage 2 DPI', section('DPI')), '1200');
  await page.click(button('Save', section('DPI')));
  await page.waitFor(`${status} === 'Disconnected'`, 'the disconnected state');

  // What the device received: the SET frame, which it kept, and after it only
  // the close the unplug caused. The new DPI is on the mouse.
  assert.deepEqual(await page.evaluate(`${device}.writes`), officialSetDpi1200);
  assert.deepEqual(await page.evaluate(`${device}.snapshot().config.slice(16, 20)`), [23, 23, 0, 39]);
  const trace = await page.evaluate(`${device}.trace`);
  const set = trace.findIndex(row => row.kind === 'send' && row.bytes[0] === 7);
  assert.deepEqual(trace.slice(set).map(row => row.kind), ['send', 'fault', 'close']);

  // What the user sees: the write phase, the disconnected state, and a warning
  // that the write may have reached the mouse, with what to do about it. The
  // session is not remounted by the unplug, so this notice survives it.
  assert.deepEqual(await page.statusHistory(), ['USB selected', 'Reading settings', 'Settings ready', 'Applying settings', 'Disconnected']);
  assert.equal(await page.evaluate(`document.querySelector('.hs-statusbar [role=alert]').textContent`),
    'The mouse disconnected while a change was being written. The change may have reached the mouse. Reconnect it and read the settings again to check.');
  assert.match(await page.evaluate(`document.querySelector('.device-notice').textContent`), /^Device disconnected\. Reconnect to continue adjusting settings\./);
  assert.equal(await page.evaluate(`!!${section('DPI')}`), false, 'the last read settings are no longer shown as the device’s');
  assert.equal(await page.evaluate(`${button('Reconnect')}.disabled`), false);
  // The 1200 edit is kept as a draft for the next connection.
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.hc-dpi-retained > summary, .hc-dpi-retained > div > span')].map(el => el.textContent)`),
    ['DPI drafts from other connections, profiles or hidden stages (1)', 'DPI 2: 1200']);
  assert.deepEqual(page.exceptions(), []);
});

test('the warning about an interrupted write is shown in Chinese too', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, { ...setup, locale: 'zh' });
  await page.evaluate(`window.DriverlessVirtualHid.inject({ kind: 'disconnect-after-write', opcode: 7 })`);
  await page.fill(input('档位 2 DPI', section('DPI')), '1200');
  await page.click(button('保存', section('DPI')));
  await page.waitFor(`${status} === '已断开'`, 'the disconnected state');
  assert.equal(await page.evaluate(`document.querySelector('.hs-statusbar [role=alert]').textContent`),
    '写入设置时鼠标断开了，这次修改可能已经写入鼠标。请重新连接，再读取设置确认当前值。');
  assert.equal(await page.evaluate(`${button('重新连接')}.disabled`), false);
  assert.deepEqual(page.exceptions(), []);
});

test('waitFor fails at once on a script error and keeps waiting while the condition is false', { timeout: 15000 }, async t => {
  const page = await openMousePage(t, { ...setup, deviceScript: virtualScyroxScript() });

  // A typo fails with the page's own error, long before the 5 second timeout.
  const typos = [
    [`statuss === 'Settings ready'`, /^Error: Failed while waiting for a typo: Page error: ReferenceError: statuss is not defined/],
    [`${device}.writs.length === 1`, /^Error: Failed while waiting for a typo: Page error: TypeError: Cannot read properties of undefined \(reading 'length'\)/],
    [`${status} === 'Settings ready`, /^Error: Failed while waiting for a typo: Page error: SyntaxError: /],
  ];
  for (const [expression, error] of typos) {
    const started = Date.now();
    await assert.rejects(page.waitFor(expression, 'a typo', 5000), error);
    assert.ok(Date.now() - started < 1000, `${expression} failed at once`);
  }

  // Not there yet: the finder returns undefined until the button is added.
  await page.evaluate(`setTimeout(() => document.body.append(Object.assign(document.createElement('button'), { textContent: 'Late button' })), 300)`);
  assert.equal(await page.waitFor(button('Late button'), 'the late button'), true);

  // Not there yet, one level up: a finder scoped to a section that is not on
  // the page returns undefined instead of throwing, so waitFor keeps waiting
  // until the section appears.
  const lateSection = section('Late section');
  assert.deepEqual(await page.evaluate(`[${input('Late value', lateSection)} === undefined, ${button('Late save', lateSection)} === undefined]`), [true, true]);
  await page.evaluate(`setTimeout(() => {
    const late = document.createElement('section');
    late.innerHTML = '<div><h3>Late section</h3></div><input aria-label="Late value" value="5"><button>Late save</button>';
    document.body.append(late);
  }, 300)`);
  assert.equal(await page.waitFor(`${input('Late value', lateSection)}?.value === '5' && ${button('Late save', lateSection)}?.disabled === false`, 'the late section'), true);

  // A condition that never comes true still times out.
  await assert.rejects(page.waitFor('false', 'something that never happens', 200), /^Error: Timed out after 200 ms waiting for something that never happens$/);
  assert.deepEqual(page.exceptions(), []);
});
