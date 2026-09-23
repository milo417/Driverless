// What a first-time user meets between clicking Connect mouse and seeing
// settings, or learning the device is not supported: which devices the browser
// chooser is asked for, and the result card an unsupported device ends in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { button, device, openMousePage, section, startAppAndBrowser, status, virtualScyroxScript } from './helpers/mouse-page.mjs';

const setup = startAppAndBrowser();

// Every options object the page passed to navigator.hid.requestDevice(), in order.
const requests = 'window.DriverlessVirtualHid.requests';
// pid.codes test IDs, which no adapter claims.
const unknownMouse = (options = {}) => virtualScyroxScript({ vendorId: 0x1209, productId: 0x0001 }, { productName: 'Unknown virtual mouse', ...options });
const card = `document.querySelector('[data-unsupported-device]')`;
const notice = `document.querySelector('.device-notice')`;
const dialog = `document.querySelector('[role=dialog]')`;

test('Connect mouse asks the chooser for configurable mice only, and a supported mouse ends in its settings', { timeout: 15000 }, async t => {
  const page = await openMousePage(t, { ...setup, deviceScript: virtualScyroxScript() });

  // Before connecting, the page says what the list shows and how to see everything.
  assert.equal(await page.evaluate(`document.querySelector('.device-welcome__chooser').innerText.replace(/\\s+/g, ' ')`), 'The list only shows mice Driverless can set up. Show all HID devices');
  assert.equal(await page.evaluate(`${button('Show all HID devices')}.disabled`), false);

  await page.recordStatus();
  await page.click(button('Connect mouse'));
  await page.waitFor(`${status} === 'Settings ready'`, 'the settings to be read');

  // One chooser, filtered: an exact USB ID for every registered candidate,
  // this mouse's among them, then the descriptor rules for drivers that
  // accept any product of a vendor (Logitech HID++, MCHOSE).
  const chooserCalls = await page.evaluate(requests);
  assert.equal(chooserCalls.length, 1);
  const { filters } = chooserCalls[0];
  assert.ok(filters.length > 100, `${filters.length} filters`);
  assert.ok(filters.every(filter => Number.isInteger(filter.vendorId)), 'no filter lets every vendor through');
  const ids = await page.evaluate(`({ vendorId: ${device}.vendorId, productId: ${device}.productId })`);
  assert.deepEqual(filters.filter(filter => filter.vendorId === ids.vendorId && filter.productId === ids.productId), [ids]);
  assert.deepEqual(filters.filter(filter => filter.productId === undefined), [
    { vendorId: 0x046d, usagePage: 0xff00, usage: 0x0002 },
    { vendorId: 0x3837, usagePage: 0xff01, usage: 0x0001 },
    { vendorId: 0x5253, usagePage: 0xff01, usage: 0x0001 },
  ]);

  // The settings, and nothing on screen that contradicts them.
  assert.deepEqual(await page.statusHistory(), ['USB selected', 'Reading settings', 'Settings ready']);
  assert.equal(await page.evaluate(`!!${section('DPI')}`), true);
  assert.equal(await page.evaluate(`document.querySelector('.device-session-header').innerText.replace(/\\s+/g, ' ')`), 'Scyrox virtual protocol device Settings ready Connect another device');
  assert.doesNotMatch(await page.evaluate('document.body.innerText'), /Connect a mouse|Connect your mouse|not supported|No device|disconnected|Available settings appear/i);
  assert.equal(await page.evaluate(`!!${notice}`), false, 'no leftover notice');
  assert.deepEqual(page.exceptions(), []);
});

test('a mouse the filtered list leaves out is reached through Show all HID devices', { timeout: 15000 }, async t => {
  const page = await openMousePage(t, { ...setup, deviceScript: unknownMouse() });
  await page.click(button('Connect mouse'));

  // Its USB ID matches no filter, so the chooser has nothing to pick and the
  // user closes it. The page says why and offers the unfiltered chooser.
  await page.waitFor(`${notice}?.textContent.startsWith('No device was selected.')`, 'the nothing-selected notice');
  assert.equal(await page.evaluate(`${notice}.innerText.replace(/\\s+/g, ' ')`), 'No device was selected. If your mouse was not in the list, show all HID devices and pick it there. Show all HID devices');
  assert.equal(await page.evaluate(`!!document.querySelector('.device-session')`), false, 'still on the welcome page');

  await page.click(button('Show all HID devices', notice));
  await page.waitFor(`${status} === 'Interface not adapted'`, 'the unsupported result');
  // First the filtered chooser, then the one with no filters.
  const [filtered, all] = await page.evaluate(requests);
  assert.ok(filtered.filters.length > 100);
  assert.deepEqual(all, { filters: [] });
  assert.equal(await page.evaluate(`!!${notice}`), false, 'the notice is gone once a device is shown');
  assert.deepEqual(page.exceptions(), []);
});

test('an unsupported device ends in one result card with its identity, catalog status and next steps', { timeout: 15000 }, async t => {
  const page = await openMousePage(t, { ...setup, deviceScript: unknownMouse({ extraInterfaces: 1 }) });
  await page.recordStatus();
  await page.click(button('Show all HID devices'));
  await page.waitFor(`${status} === 'Interface not adapted'`, 'the unsupported result');

  // One card: the device, its USB ID and interface, and the catalog's status.
  assert.equal(await page.evaluate(`document.querySelectorAll('[data-unsupported-device]').length`), 1);
  assert.equal(await page.evaluate(`${card}.querySelector('h3').textContent`), 'This device is not supported yet');
  const facts = await page.evaluate(`[...${card}.querySelectorAll('dl > div')].map(row => row.innerText.replace(/\\s+/g, ' '))`);
  assert.deepEqual(facts, ['Device Unknown virtual mouse', 'USB ID 1209:0001 Interface 1 of 2', 'Catalog status Not yet supported No adapter in the catalog uses this USB ID']);

  // Its actions are in the card, not only inside the research details.
  for (const label of ['Share device details', 'Try another interface', 'Browse supported mice']) {
    assert.equal(await page.evaluate(`${button(label, card)}?.disabled`), false, label);
  }
  // The research details are still there, folded away.
  assert.equal(await page.evaluate(`[...document.querySelectorAll('details.device-technical > summary')].some(el => el.textContent.includes('Device research details'))`), true);
  // Nothing asks to connect a mouse while one is connected.
  assert.doesNotMatch(await page.evaluate('document.body.innerText'), /Connect a mouse|Connect your mouse|Connect mouse|No settings adapter/);

  // Try another interface: the card now describes interface 2.
  await page.click(button('Try another interface', card));
  await page.waitFor(`${card}?.innerText.includes('Interface 2 of 2')`, 'the second interface');
  assert.equal(await page.evaluate(status), 'Interface not adapted');

  // Share device details opens the existing consent and preview dialog.
  await page.click(button('Share device details', card));
  await page.waitFor(`${dialog}?.checkVisibility()`, 'the share dialog');
  const shareDialog = await page.evaluate(`${dialog}.innerText`);
  assert.match(shareDialog, /^Share device details/);
  assert.match(shareDialog, /View full report payload/);
  assert.match(shareDialog, /I have reviewed these details and agree to share them/);
  assert.equal(await page.evaluate(`${button('Submit report', dialog)}.disabled`), true, 'nothing is sent before consent');
  await page.click(button('Cancel', dialog));
  // Its overlay fades out after the dialog itself is gone, covering the page until then.
  await page.waitFor(`!${dialog} && !document.querySelector('[data-slot=dialog-overlay]')`, 'the dialog and its overlay to close');

  // Browse supported mice opens the device catalog.
  await page.click(button('Browse supported mice', card));
  await page.waitFor(`location.hash === '#catalog'`, 'the catalog');
  assert.equal(await page.evaluate(`[...document.querySelectorAll('.workspace-heading h2')].find(el => el.checkVisibility())?.textContent`), 'Device support');

  // The device was never opened: no interface, no traffic.
  assert.deepEqual(await page.evaluate(`${device}.trace`), []);
  assert.equal(await page.evaluate(`window.DriverlessVirtualHid.extraInterfaces[0].opens`), 0);
  assert.deepEqual(page.exceptions(), []);
});

test('the demo still opens without a device and hands back to Connect mouse', { timeout: 15000 }, async t => {
  const page = await openMousePage(t, { ...setup, deviceScript: virtualScyroxScript() });
  await page.click(button('Try demo'));
  await page.waitFor(`document.querySelector('.device-session-header h2')?.textContent === 'Configuration demo'`, 'the demo');
  assert.equal(await page.evaluate(status), 'Demo · browser only');
  assert.equal(await page.evaluate(`!!${section('DPI')}`), true);
  await page.click(button('Exit demo'));
  await page.click(button('Connect mouse'));
  await page.waitFor(`${status} === 'Settings ready'`, 'the real mouse after the demo');
  // The demo never touched the device; connecting it only read it.
  assert.deepEqual(await page.evaluate(`${device}.writes`), []);
  assert.equal(await page.evaluate(`${requests}.length`), 1);
  assert.deepEqual(page.exceptions(), []);
});

test('the result card is in Chinese when the page is', { timeout: 15000 }, async t => {
  const page = await openMousePage(t, { ...setup, deviceScript: unknownMouse({ extraInterfaces: 1 }), locale: 'zh' });
  await page.click(button('显示所有 HID 设备'));
  await page.waitFor(`${status} === '当前接口未适配'`, 'the unsupported result');
  assert.equal(await page.evaluate(`${card}.querySelector('h3').textContent`), '这台设备暂未支持');
  const facts = await page.evaluate(`[...${card}.querySelectorAll('dl > div')].map(row => row.innerText.replace(/\\s+/g, ' '))`);
  assert.deepEqual(facts, ['设备 Unknown virtual mouse', 'USB 编号 1209:0001 接口 1 / 2', '目录状态 暂未支持 目录中没有适配器使用这个 USB 编号']);
  for (const label of ['贡献设备资料', '尝试其他接口', '查看已支持的鼠标']) assert.equal(await page.evaluate(`${button(label, card)}?.disabled`), false, label);
  assert.match(await page.evaluate(`${card}.querySelector('.unsupported-device__lead').textContent`), /^Driverless 没有向设备发送任何数据。/);
  assert.deepEqual(page.exceptions(), []);
});
