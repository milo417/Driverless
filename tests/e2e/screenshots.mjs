// Screenshots of the connect flow, for review: every state a first-time user
// passes through, in Chinese and English, at desktop and phone width.
//
//   node tests/e2e/screenshots.mjs [output folder]     (default outputs/screenshots)
//
// Uses the same harness as the browser tests: the real /mouse page, the virtual
// Scyrox mouse and a one-record fixture catalog. Prints each file and how far
// the page is wider than the window (0 means no horizontal scrolling); exits
// with an error if any state overflows.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  button,
  catalogFixture,
  input,
  noWebHidScript,
  openMousePage,
  section,
  startApp,
  startBrowser,
  status,
  virtualScyroxScript
} from './helpers/mouse-page.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = resolve(process.argv[2] ?? join(root, 'outputs/screenshots'));
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
const text = {
  en: {
    connect: 'Connect mouse',
    showAll: 'Show all HID devices',
    save: 'Save',
    stage2: 'Stage 2 DPI',
    ready: 'Settings ready',
    unsupported: 'Interface not adapted',
    disconnected: 'Disconnected',
    writesQuestion: 'When are changes written to my mouse?'
  },
  zh: {
    connect: '连接鼠标',
    showAll: '显示全部 HID 设备',
    save: '保存',
    stage2: '档位 2 DPI',
    ready: '设置读取成功',
    unsupported: '当前接口未适配',
    disconnected: '已断开',
    writesQuestion: '修改什么时候写入鼠标？'
  }
};
// pid.codes test IDs, which no driver claims, listed in the fixture catalog.
const unknownMouse = { vendorId: 0x1209, productId: 0x0001 };
const unknownMouseRecord = {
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
};

const app = await startApp();
const browser = await startBrowser();
const results = [];
// openMousePage wants a test context: it closes the page in `after`.
const context = () => {
  const cleanups = [];
  return {
    name: 'screenshot',
    passed: true,
    after: fn => cleanups.push(fn),
    close: () => Promise.all(cleanups.map(fn => fn()))
  };
};

async function capture(
  locale,
  size,
  name,
  steps,
  { deviceScript = virtualScyroxScript(), scripts = [], ready } = {}
) {
  const t = context();
  try {
    const page = await openMousePage(t, {
      app,
      browser,
      deviceScript,
      scripts,
      locale,
      viewport: sizes[size],
      catalog: catalogFixture([unknownMouseRecord]),
      ...(ready ? { ready } : {})
    });
    await steps(page, text[locale]);
    // Let the showcase image and fonts settle before the capture.
    await page.evaluate('document.fonts.ready.then(() => true)');
    const file = join(out, `${locale}-${size}-${name}.png`);
    await page.screenshot(file);
    results.push({ file, overflow: await page.overflow() });
  } finally {
    await t.close();
  }
}

const states = {
  initial: async () => {},
  supported: async (page, s) => {
    await page.click(button(s.connect));
    await page.waitFor(`${status} === ${JSON.stringify(s.ready)}`, 'the settings');
  },
  'not-listed': async (page, s) => {
    await page.click(button(s.connect));
    await page.waitFor(`document.querySelector('.device-notice')`, 'the not-listed notice');
  },
  unsupported: async (page, s) => {
    await page.click(button(s.connect));
    await page.waitFor(button(s.showAll, `document.querySelector('.device-notice')`), 'the show-all action');
    await page.click(button(s.showAll, `document.querySelector('.device-notice')`));
    await page.waitFor(
      `${status} === ${JSON.stringify(s.unsupported)} && document.querySelector('[data-catalog-state=loaded]')`,
      'the result card'
    );
  },
  'unplugged-mid-write': async (page, s) => {
    await states.supported(page, s);
    await page.evaluate(`window.DriverlessVirtualHid.inject({ kind: 'disconnect-after-write', opcode: 7 })`);
    await page.fill(input(s.stage2, section('DPI')), '1200');
    await page.click(button(s.save, section('DPI')));
    await page.waitFor(`${status} === ${JSON.stringify(s.disconnected)}`, 'the disconnect');
  },
  // The guide, with the answer about when changes are written opened.
  guide: async (page, s) => {
    await page.evaluate(`location.hash = '#guide'`);
    await page.waitFor(`document.getElementById('guide-title')?.checkVisibility()`, 'the guide');
    await page.click(button(s.writesQuestion));
    await page.waitFor(
      `document.querySelector('[data-state=open] [role=region]') && document.getAnimations().every(animation => animation.playState !== 'running')`,
      'the answer to open'
    );
  }
};

await mkdir(out, { recursive: true });
try {
  for (const locale of ['zh', 'en'])
    for (const size of Object.keys(sizes)) {
      for (const [name, steps] of Object.entries(states)) {
        const deviceScript =
          name === 'not-listed' || name === 'unsupported'
            ? virtualScyroxScript(unknownMouse, { productName: 'Unknown virtual mouse' })
            : undefined;
        await capture(locale, size, name, steps, deviceScript ? { deviceScript } : {});
      }
      await capture(locale, size, 'no-webhid', async () => {}, {
        deviceScript: null,
        scripts: [noWebHidScript],
        ready: `document.querySelector('.device-notice')`
      });
    }
} finally {
  await browser.close();
  await app.close();
}
for (const { file, overflow } of results)
  console.log(`${overflow ? `OVERFLOW ${overflow}px` : 'ok'}  ${file}`);
if (results.some(result => result.overflow)) process.exitCode = 1;
