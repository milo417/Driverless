// What a first-time user sees between clicking Connect mouse and seeing their
// mouse's settings, or learning it is not supported yet: the chooser filters,
// the show-all path, the result card and its actions, both languages, and
// the layout at desktop and phone width.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  button,
  catalogFixture,
  connectScyrox,
  device,
  extraInterfaceScript,
  input,
  mainText,
  noWebHidScript,
  openMousePage,
  requestDeviceCalls,
  section,
  startAppAndBrowser,
  status,
  virtualScyroxScript
} from './helpers/mouse-page.mjs';

// The registry's own chooser filters, to compare with what the page asked for.
const root = fileURLToPath(new URL('../../', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  logLevel: 'error',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
const { MOUSE_CHOOSER_FILTERS } = await vite.ssrLoadModule('/lib/chooser-filters.ts');
const { ADAPTER_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');
await vite.close();

const setup = startAppAndBrowser();

// pid.codes test IDs, which no driver claims, and the catalog's record for them.
const unknownMouse = virtualScyroxScript(
  { vendorId: 0x1209, productId: 0x0001 },
  { productName: 'Unknown virtual mouse' }
);
const catalog = catalogFixture([
  {
    id: 'fixture-1209-0001',
    sourceId: 'fixture',
    brand: 'pid.codes',
    model: 'pid.codes Test mouse',
    protocol: 'not-declared',
    identifiers: [{ vendorId: 0x1209, productId: 0x0001 }],
    identityKind: 'usb-product',
    sourceUrl: 'https://pid.codes/1209/0001/',
    upstreamStatus: 'not-stated',
    upstreamVerified: null,
    mouseLabStatus: 'catalog-only'
  }
]);

const han = /\p{Script=Han}/u;
const notice = `document.querySelector('.device-notice')`;
const card = `document.querySelector('.device-result')`;
const stepStates = `[...document.querySelectorAll('.connect-step')].map(step => step.dataset.step + ':' + step.dataset.state)`;
const stepNames = `[...document.querySelectorAll('.connect-step__name')].map(el => el.firstChild.textContent)`;
// What has keyboard focus: its tag and text.
const focused = `document.activeElement.tagName + ' ' + document.activeElement.textContent`;
const stepDetail = id =>
  `document.querySelector('.connect-step[data-step=${id}] .connect-step__detail')?.textContent`;
const visibleButtons = label =>
  `[...document.querySelectorAll('button')].filter(el => el.checkVisibility() && el.textContent.trim() === ${JSON.stringify(label)}).length`;

// Opens /mouse with the unknown device, clicks Connect mouse (the supported
// devices are listed, so it is not), then Show all HID devices, and waits for
// the result card with the catalog's answer.
async function showUnknownDevice(t, options = {}) {
  const zh = options.locale === 'zh';
  const page = await openMousePage(t, { ...setup, deviceScript: unknownMouse, catalog, ...options });
  await page.recordStatus();
  await page.click(button(zh ? '连接鼠标' : 'Connect mouse'));
  const showAll = button(zh ? '显示全部 HID 设备' : 'Show all HID devices', notice);
  await page.waitFor(showAll, 'the not-listed notice');
  await page.click(showAll);
  await page.waitFor(
    `${status} === ${JSON.stringify(zh ? '当前接口未适配' : 'Interface not adapted')} && document.querySelector('[data-catalog-state=loaded]')`,
    'the result card with the catalog status'
  );
  return page;
}

test(
  'Connect mouse asks the browser for all Driverless mouse discovery filters',
  { timeout: 15000 },
  async t => {
    const page = await connectScyrox(t, setup);

    // What the browser was asked for: the registry's filters, nothing else.
    const calls = await page.evaluate(requestDeviceCalls);
    assert.deepEqual(calls, [{ filters: JSON.parse(JSON.stringify(MOUSE_CHOOSER_FILTERS)) }]);
    const { filters } = calls[0];
    for (const row of ADAPTER_CANDIDATES)
      assert.ok(
        filters.some(filter => filter.vendorId === row.vendorId && filter.productId === row.productId),
        `${row.model} is listed`
      );
    assert.ok(
      filters.some(
        filter => filter.vendorId === 0x046d && filter.usagePage === 0xff00 && filter.usage === 0x0002
      ),
      'HID++ devices are listed by descriptor'
    );
    assert.ok(
      filters.every(filter => Object.keys(filter).length > 0),
      'no filter lists every device'
    );

    // What the user sees: all three steps done, and nothing contradicting them.
    assert.deepEqual(await page.evaluate(stepStates), ['choose:done', 'recognize:done', 'settings:done']);
    assert.deepEqual(await page.evaluate(stepNames), [
      'Choose device',
      'Recognize device',
      'Adjust settings'
    ]);
    assert.equal(await page.evaluate(stepDetail('choose')), 'USB 3554:F5F6');
    assert.equal(await page.evaluate(stepDetail('settings')), 'Settings ready');
    // The Connect mouse button is gone; focus continues from the device name.
    assert.equal(await page.evaluate(focused), 'H2 Scyrox virtual protocol device');
    assert.equal(
      await page.evaluate(
        `document.querySelector('.device-session-header .device-text-action').innerText.trim()`
      ),
      'Connect another device'
    );
    const text = await page.evaluate(mainText);
    assert.doesNotMatch(
      text,
      /Connect (a|your) mouse|not supported|disconnected|No device|Details retained/i
    );
    assert.equal(await page.evaluate(`!!${notice}`), false);
    assert.doesNotMatch(text, han, 'English page, English text');

    // The page loaded nothing from the production site.
    assert.deepEqual(
      page.requests().filter(url => url.includes('driverless.click')),
      []
    );
    assert.deepEqual(page.exceptions(), []);
  }
);

test(
  'a mouse missing from the list can be identified through Show all HID devices',
  { timeout: 15000 },
  async t => {
    const page = await openMousePage(t, { ...setup, deviceScript: unknownMouse, catalog });
    await page.click(button('Connect mouse'));
    await page.waitFor(button('Show all HID devices', notice), 'the not-listed notice');

    // The supported-devices chooser had nothing to offer: the page says why and
    // offers the full list, once, instead of the link under the button.
    assert.match(
      await page.evaluate(`${notice}.textContent`),
      /^No device chosen\. If your mouse was not in the list, Driverless cannot configure it yet\./
    );
    assert.equal(await page.evaluate(visibleButtons('Show all HID devices')), 1);
    assert.equal(
      await page.evaluate(`!!document.getElementById('connect-title')`),
      true,
      'still on the first step'
    );
    assert.deepEqual(await page.evaluate(`${device}.trace`), []);

    await page.recordStatus();
    await page.click(button('Show all HID devices', notice));
    await page.waitFor(`${status} === 'Interface not adapted'`, 'the result');

    // The second request asked for every HID device.
    const calls = await page.evaluate(requestDeviceCalls);
    assert.equal(calls.length, 2);
    assert.ok(calls[0].filters.length > 0);
    assert.deepEqual(calls[1], { filters: [] });
    assert.ok(!(await page.statusHistory()).includes('Reading settings'));
    assert.deepEqual(await page.evaluate(`${device}.trace`), [], 'an unrecognized device is never opened');
    assert.deepEqual(page.exceptions(), []);
  }
);

test(
  'an unsupported device ends in one result card with what is known and what to do',
  { timeout: 15000 },
  async t => {
    const page = await showUnknownDevice(t);

    // Where the user is: chosen, not recognized, at the result.
    assert.deepEqual(await page.evaluate(stepStates), [
      'choose:done',
      'recognize:attention',
      'result:active'
    ]);
    assert.equal(await page.evaluate(stepDetail('recognize')), 'No driver for this interface');
    assert.equal(await page.evaluate(`document.querySelectorAll('.device-result').length`), 1);
    // The Show all HID devices button is gone; focus continues from the result.
    assert.equal(await page.evaluate(focused), 'H3 Driverless cannot configure this device yet');

    // The card: name, USB ID, the catalog's status, and the actions.
    assert.equal(
      await page.evaluate(`${card}.querySelector('h3').textContent`),
      'Driverless cannot configure this device yet'
    );
    assert.equal(
      await page.evaluate(`${card}.querySelector('.device-result__eyebrow').textContent`),
      'Not supported yet'
    );
    assert.deepEqual(await page.evaluate(`[...${card}.querySelectorAll('dt')].map(el => el.textContent)`), [
      'Device',
      'USB ID',
      'Catalog'
    ]);
    assert.equal(
      await page.evaluate(`${card}.querySelectorAll('dd')[0].textContent`),
      'Unknown virtual mouse'
    );
    assert.equal(await page.evaluate(`${card}.querySelectorAll('dd')[1].textContent`), '1209:0001');
    assert.deepEqual(
      await page.evaluate(
        `[...${card}.querySelectorAll('.device-result__listings li > span')].map(el => el.textContent)`
      ),
      ['pid.codes Test mouse', 'Not yet supported']
    );
    assert.equal(await page.evaluate(`${button('Share device details', card)}.disabled`), false);
    assert.ok(await page.evaluate(`!!${button('Browse supported mice', card)}`));
    assert.equal(
      await page.evaluate(`!!${card}.querySelector('.device-result__interfaces')`),
      false,
      'one interface, nothing to switch to'
    );
    // The research details stay below the card.
    assert.equal(
      await page.evaluate(
        `document.querySelector('.device-result + .device-technical > summary').textContent`
      ),
      'Device research details'
    );

    // No "connect a mouse" text while a device is connected, and no leftovers.
    const text = await page.evaluate(mainText);
    assert.doesNotMatch(text, /Connect (a|your) mouse|Available settings appear|No device chosen/);
    assert.equal(await page.evaluate(`!!${notice}`), false);
    assert.doesNotMatch(text, han);
    // The catalog request carried nothing about the device.
    const catalogRequests = page.requests().filter(url => url.includes('/api/v1/compatibility'));
    assert.ok(catalogRequests.length > 0);
    for (const url of catalogRequests) assert.doesNotMatch(url, /1209|0001|Unknown/i);

    // Share device details opens the existing preview and consent dialog.
    await page.click(button('Share device details', card));
    const dialog = `document.querySelector('[role=dialog]')`;
    await page.waitFor(dialog, 'the report dialog');
    assert.equal(await page.evaluate(`${dialog}.querySelector('h2').textContent`), 'Share device details');
    assert.equal(
      await page.evaluate(`${dialog}.querySelector('.report-device strong').textContent`),
      'Unknown virtual mouse'
    );
    assert.equal(
      await page.evaluate(`${dialog}.querySelector('.report-device code').textContent`),
      '1209:0001'
    );
    assert.equal(
      await page.evaluate(`${button('Submit report', dialog)}.disabled`),
      true,
      'nothing is sent before consent'
    );
    await page.click(`${dialog}.querySelector('#consent')`);
    await page.waitFor(
      `${button('Submit report', dialog)}?.disabled === false`,
      'consent to enable submitting'
    );
    await page.click(button('Cancel', dialog));
    await page.waitFor(
      `!${dialog} && !document.querySelector('[data-slot=dialog-overlay]')`,
      'the dialog to close'
    );

    // Browse supported mice goes to the device catalog.
    await page.click(button('Browse supported mice', card));
    await page.waitFor(`location.hash === '#catalog'`, 'the catalog tab');

    assert.deepEqual(await page.evaluate(`${device}.trace`), [], 'nothing was ever sent to the device');
    assert.deepEqual(page.exceptions(), []);
  }
);

test(
  'a device with several interfaces lets the user try each one from the result card',
  { timeout: 15000 },
  async t => {
    const page = await showUnknownDevice(t, { scripts: [extraInterfaceScript] });
    const interfaces = `[...${card}.querySelectorAll('.device-result__interfaces button')].map(el => [el.firstChild.textContent, el.querySelector('code').textContent, el.getAttribute('aria-pressed')])`;

    assert.deepEqual(await page.evaluate(interfaces), [
      ['Interface 1', '0001:0002', 'true'],
      ['Interface 2', 'FF02:0002', 'false']
    ]);
    assert.equal(await page.evaluate(stepDetail('choose')), 'USB 1209:0001 · interface 1 of 2');

    await page.click(button('Interface 2FF02:0002', card));
    await page.waitFor(
      `${stepDetail('choose')} === 'USB 1209:0001 · interface 2 of 2'`,
      'the second interface'
    );
    assert.deepEqual(await page.evaluate(interfaces), [
      ['Interface 1', '0001:0002', 'false'],
      ['Interface 2', 'FF02:0002', 'true']
    ]);
    assert.equal(await page.evaluate(status), 'Interface not adapted');
    assert.deepEqual(
      await page.evaluate(`[${device}.trace.length, window.DriverlessExtraInterface.opened]`),
      [0, false]
    );
    assert.deepEqual(page.exceptions(), []);
  }
);

test(
  "a receiver's input interface is passed over for its configuration interface",
  { timeout: 15000 },
  async t => {
    const page = await connectScyrox(t, { ...setup, scripts: [extraInterfaceScript] });
    assert.deepEqual(await page.evaluate(stepStates), ['choose:done', 'recognize:done', 'settings:done']);
    assert.equal(await page.evaluate(stepDetail('choose')), 'USB 3554:F5F6 · interface 2 of 2');
    assert.equal(await page.evaluate('window.DriverlessExtraInterface.opened'), false);
    assert.equal(await page.evaluate(`${device}.opens`), 1);
    assert.deepEqual(page.exceptions(), []);
  }
);

test(
  'a device the browser shows no collections for says to try a cable or receiver',
  { timeout: 15000 },
  async t => {
    const hidden = `Object.defineProperty(window.DriverlessVirtualHid.device, 'collections', { value: [] });`;
    const page = await openMousePage(t, { ...setup, deviceScript: unknownMouse, scripts: [hidden] });
    await page.click(button('Show all HID devices'));
    await page.waitFor(notice, 'the notice');
    assert.match(
      await page.evaluate(`${notice}.textContent`),
      /^No accessible HID collections\. Try a cable or USB receiver\./
    );
    assert.equal(
      await page.evaluate(`!!document.getElementById('connect-title')`),
      true,
      'nothing half-shown'
    );
    assert.deepEqual(page.exceptions(), []);
  }
);

test('the connect flow reads in Chinese', { timeout: 15000 }, async t => {
  const page = await showUnknownDevice(t, { locale: 'zh' });
  assert.deepEqual(
    await page.evaluate(
      `[...document.querySelectorAll('.connect-step__name')].map(el => el.firstChild.textContent)`
    ),
    ['选择设备', '识别设备', '查看结果']
  );
  assert.equal(
    await page.evaluate(`${card}.querySelector('h3').textContent`),
    'Driverless 暂时无法设置这个设备'
  );
  assert.deepEqual(
    await page.evaluate(
      `[...${card}.querySelectorAll('.device-result__listings li > span')].map(el => el.textContent)`
    ),
    ['pid.codes Test mouse', '暂未支持']
  );
  assert.ok(await page.evaluate(`!!${button('贡献设备资料', card)}`));
  assert.ok(await page.evaluate(`!!${button('浏览支持的鼠标', card)}`));
  // No English UI text left behind; device, catalog and unit names stay as they are.
  const text = await page.evaluate(mainText);
  assert.doesNotMatch(
    text,
    /Share device details|Browse supported mice|Not supported|Choose device|Recognize|Result|Catalog|interface|No driver|Device research/
  );
  assert.deepEqual(page.exceptions(), []);
});

test(
  'without WebHID the page says to use desktop Chrome or Edge, at phone width',
  { timeout: 15000 },
  async t => {
    const page = await openMousePage(t, {
      ...setup,
      scripts: [noWebHidScript],
      viewport: { width: 390, height: 844 },
      ready: `document.querySelector('.device-welcome .device-notice')`
    });
    assert.equal(
      await page.evaluate(`document.querySelector('.device-welcome .device-notice').textContent`),
      'Use desktop Chrome or Edge to connect. You can browse the library or try the demo here.'
    );
    assert.equal(await page.evaluate(`${button('Connect mouse')}.disabled`), true);
    // No steps describing a device chooser this browser cannot open.
    assert.equal(await page.evaluate(`!!document.querySelector('.connect-steps')`), false);
    assert.doesNotMatch(await page.evaluate(mainText), /The browser lists only devices/);
    // The notice is on the first screen, not below the showcase.
    assert.ok(
      await page.evaluate(
        `document.querySelector('.device-welcome .device-notice').getBoundingClientRect().bottom <= window.innerHeight`
      )
    );
    assert.equal(await page.overflow(), 0);
    await page.click(button('Try demo'));
    await page.waitFor(
      `document.querySelector('.device-session-header h2')?.textContent === 'Configuration demo'`,
      'the demo'
    );
    assert.equal(await page.overflow(), 0);
    assert.deepEqual(page.exceptions(), []);
  }
);

test('nothing overflows at desktop or phone width', { timeout: 30000 }, async t => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 }
  ]) {
    const supported = await connectScyrox(t, { ...setup, viewport });
    assert.equal(await supported.overflow(), 0, `settings at ${viewport.width}px`);
    assert.equal(
      await supported.evaluate(
        `document.querySelector('.device-session-header .device-text-action').innerText.trim()`
      ),
      viewport.width < 560 ? 'Change device' : 'Connect another device'
    );
    await supported.evaluate(
      `window.DriverlessVirtualHid.inject({ kind: 'disconnect-after-write', opcode: 7 })`
    );
    await supported.fill(input('Stage 2 DPI', section('DPI')), '1200');
    await supported.click(button('Save', section('DPI')));
    await supported.waitFor(`${status} === 'Disconnected'`, 'the unplug');
    assert.equal(await supported.overflow(), 0, `unplugged at ${viewport.width}px`);

    const unknown = await showUnknownDevice(t, { viewport, scripts: [extraInterfaceScript] });
    assert.equal(await unknown.overflow(), 0, `result card at ${viewport.width}px`);
    const first = await openMousePage(t, { ...setup, deviceScript: unknownMouse, viewport });
    await first.click(button('Connect mouse'));
    await first.waitFor(notice, 'the not-listed notice');
    assert.equal(await first.overflow(), 0, `welcome with notice at ${viewport.width}px`);
    for (const page of [supported, unknown, first]) assert.deepEqual(page.exceptions(), []);
  }
});
