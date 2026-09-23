// Screenshots of the connect flow for review, in Chinese and English:
//   node tests/e2e/screenshots.mjs [output folder]      (default outputs/e2e-screenshots)
// Desktop shots are 1280x800. Each state is also opened at 390x844, where the
// script checks that nothing is wider than the screen; it exits with an error
// naming the state and the widest element if something is. The phone states
// include the notice a browser without WebHID shows.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { button, connectScyrox, input, openMousePage, section, startApp, startBrowser, status, virtualScyroxScript } from './helpers/mouse-page.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = resolve(process.argv[2] ?? join(root, 'outputs/e2e-screenshots'));
const desktop = { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false };
const phone = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const text = {
  en: { showAll: 'Show all HID devices', stage2: 'Stage 2 DPI', save: 'Save', unsupported: 'Interface not adapted', disconnected: 'Disconnected' },
  zh: { showAll: '显示所有 HID 设备', stage2: '档位 2 DPI', save: '保存', unsupported: '当前接口未适配', disconnected: '已断开' },
};
const unknownMouse = () => virtualScyroxScript({ vendorId: 0x1209, productId: 0x0001 }, { productName: 'Unknown virtual mouse', extraInterfaces: 1 });
const withoutWebHid = `Object.defineProperty(navigator, 'hid', { configurable: true, value: undefined });`;

// Each state opens its own page and brings it to the state to capture.
const states = {
  initial: (t, setup, locale) => openMousePage(t, { ...setup, locale, deviceScript: virtualScyroxScript() }),
  connected: (t, setup, locale) => connectScyrox(t, { ...setup, locale }),
  unsupported: async (t, setup, locale) => {
    const page = await openMousePage(t, { ...setup, locale, deviceScript: unknownMouse() });
    await page.click(button(text[locale].showAll));
    await page.waitFor(`${status} === ${JSON.stringify(text[locale].unsupported)}`, 'the unsupported result');
    return page;
  },
  'unplug-mid-write': async (t, setup, locale) => {
    const page = await connectScyrox(t, { ...setup, locale });
    await page.evaluate(`window.DriverlessVirtualHid.inject({ kind: 'disconnect-after-write', opcode: 7 })`);
    await page.fill(input(text[locale].stage2, section('DPI')), '1200');
    await page.click(button(text[locale].save, section('DPI')));
    await page.waitFor(`${status} === ${JSON.stringify(text[locale].disconnected)} && !!document.querySelector('.hs-statusbar [role=alert]')`, 'the interrupted-write warning');
    return page;
  },
};

async function capture(page, metrics, file) {
  await page.send('Emulation.setDeviceMetricsOverride', metrics);
  await page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  await page.evaluate('window.scrollTo(0, 0)');
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(out, file), Buffer.from(data, 'base64'));
}

// The widest element that sticks out past the right edge of the screen, if any.
function overflow(page) {
  return page.evaluate(`(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return null;
    const wide = [...document.body.querySelectorAll('*')].filter(el => el.checkVisibility() && el.getBoundingClientRect().right > width + 0.5)
      .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0];
    return { scrollWidth: document.documentElement.scrollWidth, width, element: wide?.outerHTML.slice(0, 160) };
  })()`);
}

await mkdir(out, { recursive: true });
const setup = { app: await startApp(), browser: await startBrowser() };
const problems = [];
try {
  for (const locale of ['zh', 'en']) {
    for (const [name, open] of Object.entries(states)) {
      for (const [size, metrics] of [['', desktop], ['phone-', phone]]) {
        const cleanups = [];
        const t = { name: `${name}-${locale}`, passed: true, after: fn => cleanups.push(fn) };
        try {
          const page = await open(t, setup, locale);
          await capture(page, metrics, `${size}${name}-${locale}.png`);
          const wide = size ? await overflow(page) : null;
          if (wide) problems.push({ state: `${size}${name}-${locale}`, ...wide });
        } finally { for (const cleanup of cleanups) await cleanup(); }
      }
    }
    // A phone browser has no WebHID: Connect is disabled and a notice says why.
    const cleanups = [];
    const t = { name: `phone-no-webhid-${locale}`, passed: true, after: fn => cleanups.push(fn) };
    try {
      const page = await openMousePage(t, { ...setup, locale, deviceScript: withoutWebHid, connectDisabled: true });
      await capture(page, phone, `phone-no-webhid-${locale}.png`);
      const wide = await overflow(page);
      if (wide) problems.push({ state: `phone-no-webhid-${locale}`, ...wide });
    } finally { for (const cleanup of cleanups) await cleanup(); }
  }
} finally {
  await setup.browser.close();
  await setup.app.close();
}
console.log(`Screenshots in ${out}`);
if (problems.length) {
  console.error('Wider than the screen:', JSON.stringify(problems, null, 2));
  process.exitCode = 1;
}
