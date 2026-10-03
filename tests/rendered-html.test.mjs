import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { fileURLToPath } from 'node:url';
const env = {};
const originalFetch = globalThis.fetch;
const originalBackend = process.env.BACKEND_ORIGIN;
const originalSecret = process.env.ORIGIN_SHARED_SECRET;

const workerUrl = new URL('../dist-website/server/index.js', import.meta.url);
const workerModule = import(workerUrl.href);
const resetEnv = () => {
  for (const key of Object.keys(env)) delete env[key];
};
beforeEach(resetEnv);
afterEach(() => {
  resetEnv();
  globalThis.fetch = originalFetch;
  for (const [key, value] of [
    ['BACKEND_ORIGIN', originalBackend],
    ['ORIGIN_SHARED_SECRET', originalSecret]
  ]) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function catalogProps(html) {
  const chunks = [...html.matchAll(/self\.__VINEXT_RSC_CHUNKS__\.push\(("(?:\\.|[^"\\])*")\)/g)]
    .map(match => JSON.parse(match[1]))
    .join('');
  const found = [];
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (value.initialTab === 'catalog' && Object.hasOwn(value, 'initialCatalog')) found.push(value);
    for (const child of Object.values(value)) visit(child);
  };
  for (const line of chunks.split('\n')) {
    const match = /^[a-f0-9]+:(\[.*)$/.exec(line);
    if (match) visit(JSON.parse(match[1]));
  }
  assert.equal(found.length, 1, 'one catalog hydration payload');
  return found[0];
}
function collapsedCatalog(html) {
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.match(markup, /<details class="compatibility-brand-group"/);
  assert.doesNotMatch(markup, /<table\b|<tr class="compatibility-record"/);
  assert.doesNotMatch(markup, /<details class="compatibility-brand-group"[^>]*\bopen(?:="")?(?=\s|>)/);
}
async function expandedCatalog(data) {
  const { createServer } = await import('vite');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { mount } = await import('./helpers/component-hook-harness.mjs');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const vite = await createServer({
    root,
    configFile: false,
    appType: 'custom',
    resolve: { alias: { '@': root } },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false }
  });
  let h;
  try {
    h = await mount(
      'components/compatibility-catalog.tsx',
      'CompatibilityCatalog',
      { initialData: data },
      {
        '@/lib/i18n': { useI18n: () => ({ locale: 'zh', t: value => value }) },
        '@/lib/catalog-lookup': {
          loadPublicCatalog() {
            throw new Error('No network expected');
          }
        },
        '@/lib/catalog-view': await vite.ssrLoadModule('/lib/catalog-view.ts'),
        '@/shared/device-schema.mjs': await vite.ssrLoadModule('/shared/device-schema.mjs'),
        '@/lib/catalog-support-view': await vite.ssrLoadModule('/lib/catalog-support-view.ts'),
        '@/lib/protocols/adapter-metadata': await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts'),
        'lucide-react': await import('lucide-react')
      }
    );
    assert.deepEqual(h.stubbedComponentImports, []);
    collapsedCatalog(renderToStaticMarkup(h.flush()));
    h.find(node => node.type === 'details' && node.key === 'fixture').props.onToggle({
      currentTarget: { open: true }
    });
    return renderToStaticMarkup(h.flush());
  } finally {
    h?.unmount();
    await vite.close();
  }
}

async function render(path = '/') {
  process.env.BACKEND_ORIGIN = env.BACKEND_ORIGIN || 'http://fixture-backend.test';
  process.env.ORIGIN_SHARED_SECRET = env.ORIGIN_SHARED_SECRET || '';
  globalThis.fetch = async (input, init) => {
    if (env.BACKEND) return env.BACKEND.fetch(input, init);
    throw new Error('No fixture backend');
  };
  const { default: handler } = await workerModule;
  const request = new Request(new URL(path, 'http://localhost'), { headers: { accept: 'text/html' } });
  return typeof handler === 'function' ? handler(request) : handler.fetch(request);
}

test('icons and canonical links point at the production site only in production', async () => {
  const saved = { NODE_ENV: process.env.NODE_ENV, PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN };
  const metadataLinks = async path =>
    [
      ...(await (await render(path)).text()).matchAll(
        /<link\b[^>]*\brel="(?:icon|shortcut icon|canonical)"[^>]*>/g
      )
    ].map(match => match[0].match(/href="([^"]*)"/)[1]);
  try {
    // A local build: no origin, a loopback origin (npm run dev), or not production.
    for (const env of [
      {},
      { NODE_ENV: 'production' },
      { NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://127.0.0.1:4173' },
      { NODE_ENV: 'development', PUBLIC_ORIGIN: 'https://driverless.click' }
    ]) {
      delete process.env.NODE_ENV;
      delete process.env.PUBLIC_ORIGIN;
      Object.assign(process.env, env);
      for (const path of ['/', '/docs']) {
        const response = await render(path);
        assert.doesNotMatch(
          await response.text(),
          /driverless\.click/,
          `${path} with ${JSON.stringify(env)}`
        );
      }
      assert.deepEqual(await metadataLinks('/docs'), [
        '/favicon.svg?v=20260907-brand2',
        '/favicon.svg?v=20260907-brand2',
        '/docs'
      ]);
    }
    // The deploy sets NODE_ENV=production and the public HTTPS origin.
    Object.assign(process.env, { NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://driverless.click' });
    assert.deepEqual(await metadataLinks('/docs'), [
      'https://driverless.click/favicon.svg?v=20260907-brand2',
      'https://driverless.click/favicon.svg?v=20260907-brand2',
      'https://driverless.click/docs'
    ]);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('server-renders device rows through the configured VPS backend', async () => {
  const requests = [];
  let backendData;
  const fixtureModel = 'SSR catalog fixture 8294';
  env.BACKEND_ORIGIN = 'http://mouselab-api.test';
  env.ORIGIN_SHARED_SECRET = 'fixture-only-origin-secret-32-characters';
  env.BACKEND = {
    async fetch(input, init) {
      requests.push(new Request(input, init));
      return Response.json(
        (backendData = {
          devices: [
            {
              id: 'ssr-device',
              sourceId: 'fixture-source',
              brand: 'Fixture',
              model: fixtureModel,
              protocol: 'not-declared',
              identifiers: [{ vendorId: 4660, productId: 22136 }],
              identityKind: 'usb-product',
              sourceUrl: 'https://example.test/catalog',
              upstreamStatus: 'not-stated',
              upstreamVerified: null,
              mouseLabStatus: 'catalog-only'
            }
          ],
          stats: { devices: 1, sources: 1, upstreamVerified: 0 },
          pagination: { offset: 0, limit: 40, total: 1, hasMore: false }
        })
      );
    }
  };

  const response = await render('/support');
  assert.equal(response.status, 200);
  // The framework can render separate HTML/RSC passes. Every backend call
  // must still use the configured origin and server-only credential.
  assert.ok(requests.length > 0);
  for (const request of requests) {
    assert.equal(request.url, 'http://mouselab-api.test/api/v1/compatibility?limit=40');
    assert.equal(request.headers.get('x-mouselab-origin-token'), env.ORIGIN_SHARED_SECRET);
  }
  const html = await response.text();
  collapsedCatalog(html);
  const props = catalogProps(html);
  assert.deepEqual(props.initialCatalog, backendData);
  assert.equal(props.initialQuery, '');
  // Preserve row assertions after the actual TSX expansion handler runs.
  const expanded = await expandedCatalog(props.initialCatalog);
  const renderedRows = [...expanded.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)]
    .map(match => match[1])
    .join('');
  const renderedText = renderedRows.replace(/<[^>]*>/g, '');
  assert.ok(renderedText.includes(fixtureModel));
  const fixtureRow =
    renderedRows.match(
      /<tr\b[^>]*class="compatibility-record"[^>]*>[\s\S]*?SSR catalog fixture 8294[\s\S]*?<\/tr>/
    )?.[0] || '';
  assert.match(fixtureRow.replace(/<[^>]*>/g, ''), /SSR catalog fixture 8294连接未注明/);
  assert.doesNotMatch(fixtureRow, /1234:5678/);
  assert.doesNotMatch(html, /fixture-only-origin-secret/);
});

test('backend failure leaves a usable server-rendered device catalog shell', async () => {
  env.BACKEND_ORIGIN = 'http://mouselab-api.test';
  env.ORIGIN_SHARED_SECRET = 'fixture-only-origin-secret-32-characters';
  env.BACKEND = {
    async fetch() {
      throw new Error('fixture-backend-unavailable');
    }
  };

  const response = await render('/support');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /aria-label="设备支持目录"/);
  assert.doesNotMatch(html, /fixture-backend-unavailable|fixture-only-origin-secret/);
});

test('home, demo and documentation have distinct server-rendered entry points', async () => {
  const home = await render('/');
  const homeHtml = await home.text();
  assert.equal(home.status, 200);
  assert.match(homeHtml, /href="\/mouse"/);
  assert.match(homeHtml, /<img[^>]+src="\/images\/devices\/logitech-pro-x-superlight-2-se-white\.webp"/);
  assert.match(homeHtml, /在网页中使用的鼠标与键盘设置工具/);
  assert.doesNotMatch(homeHtml, /role="tablist" aria-label="设置分类"/);

  const demo = await render('/mouse?demo=1');
  const demoHtml = await demo.text();
  assert.equal(demo.status, 200);
  assert.match(demoHtml, /配置演示/);
  assert.match(demoHtml, /DPI/);
  const demoMarkup = demoHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const tabs = demoMarkup.match(/<button\b[^>]*role="tab"[^>]*>[\s\S]*?<\/button>/g) || [];
  assert.equal(tabs.length, 6);
  assert.match(tabs.find(tab => />性能<\/button>/.test(tab)) || '', /aria-selected="true"/);
  const configTab = tabs.find(tab => />其他设置<\/button>/.test(tab)) || '';
  assert.match(configTab, /aria-selected="false"/);
  const configPanelId = configTab.match(/aria-controls="([^"]+)"/)?.[1];
  assert.ok(configPanelId);
  const panels = demoMarkup.match(/<div\b[^>]*role="tabpanel"[^>]*>/g) || [];
  assert.match(
    panels.find(panel => panel.includes(`id="${configPanelId}"`)) || '',
    /\bhidden(?:="")?(?=\s|>)/
  );
  // The demo uses the same controls and draft UI as device settings.
  assert.match(demoMarkup, /data-mouse-demo="scyrox"/);
  assert.match(demoMarkup, /虚拟 Scyrox V8/);
  assert.doesNotMatch(demoMarkup, /应用到演示/);
  assert.match(demoMarkup, /data-hardware-controls="true"/);
  assert.doesNotMatch(demoMarkup, /device-research|提交设备资料/);
  assert.match(demoMarkup, /role="tablist"/);

  const keyboard = await render('/keyboard');
  assert.equal(keyboard.status, 200);
  const keyboardHtml = await keyboard.text();
  assert.match(keyboardHtml, /<h1>键盘<\/h1>/);
  assert.match(keyboardHtml, /VIA JSON/);
  assert.doesNotMatch(keyboardHtml, /kw-board"/);

  const keyboardDemo = await render('/keyboard?demo=1');
  assert.equal(keyboardDemo.status, 200);
  const keyboardDemoHtml = await keyboardDemo.text();
  assert.match(keyboardDemoHtml, /<h2 id="keyboard-connection-title">60% 键盘<\/h2>/);
  assert.match(keyboardDemoHtml, /role="status" aria-live="polite"[^>]*>[\s\S]*?本地演示<\/span>/);
  assert.match(keyboardDemoHtml, /aria-label="退出演示"/);
  assert.match(keyboardDemoHtml, /aria-label="选择键盘层"/);
  assert.match(keyboardDemoHtml, /应用到演示/);

  const docTitles = {
    '/docs': '使用文档 / Driverless',
    '/docs/how-it-works': '工作原理 / How it works / Driverless',
    '/docs/data-and-hosting': '数据与托管 / Data and hosting / Driverless',
    '/docs/settings': '设置说明 / Mouse settings / Driverless',
    '/docs/keyboard': 'VIA / Vial 键盘 / VIA / Vial keyboards / Driverless',
    '/docs/compatibility': '兼容性与硬件 / Compatibility / Driverless',
    '/docs/privacy': '隐私说明 / Privacy / Driverless',
    '/docs/contributing': '参与适配 / Contributing / Driverless',
    '/docs/about': '关于与来源 / About and sources / Driverless'
  };
  for (const [path, title] of Object.entries(docTitles)) {
    const page = await render(path);
    assert.equal(page.status, 200, path);
    const html = await page.text();
    assert.match(html, /<article\b/, path);
    assert.ok(html.includes(`<title>${title}</title>`), path);
  }
  const missing = await render('/docs/no-such-chapter');
  assert.equal(missing.status, 404);
});

test('catalog search uses the same query in SSR and the hydrated search field', async () => {
  const requests = [];
  env.BACKEND_ORIGIN = 'http://mouselab-api.test';
  env.ORIGIN_SHARED_SECRET = 'fixture-only-origin-secret-32-characters';
  env.BACKEND = {
    async fetch(input, init) {
      const request = new Request(input, init);
      requests.push(request);
      const filtered =
        new URL(request.url).searchParams.has('query') || new URL(request.url).searchParams.has('vendorId');
      return Response.json({
        devices: [
          {
            id: 'search-result',
            model: filtered ? 'Finalmouse Filtered SSR result' : 'Unfiltered fixture',
            brand: 'Fixture',
            protocol: 'not-declared',
            identityKind: 'usb-product',
            identifiers: [{ vendorId: 0x373e, productId: 0x006b }]
          }
        ],
        stats: { devices: 589, sources: 2 },
        pagination: { offset: 0, limit: 40, total: 1, hasMore: false }
      });
    }
  };
  const response = await render('/support?query=Finalmouse');
  assert.equal(response.status, 200);
  assert.ok(requests.length);
  // vinext may render a preliminary pass before resolving request props.
  // Verify the filtered backend call and the actual HTML returned to the browser.
  assert.ok(requests.some(request => new URL(request.url).searchParams.get('query') === 'Finalmouse'));
  const html = await response.text();
  assert.match(html, /<input[^>]*value="Finalmouse"/);
  collapsedCatalog(html);
  const hydrated = catalogProps(html);
  assert.equal(hydrated.initialQuery, 'Finalmouse');
  assert.equal(hydrated.initialCatalog.devices.length, 1);
  assert.equal(hydrated.initialCatalog.devices[0].model, 'Finalmouse Filtered SSR result');
  assert.deepEqual(hydrated.initialCatalog.devices[0].identifiers, [{ vendorId: 0x373e, productId: 0x006b }]);
  assert.equal(hydrated.initialCatalog.stats.devices, 589);
  assert.deepEqual(hydrated.initialCatalog.pagination, { offset: 0, limit: 40, total: 1, hasMore: false });
  assert.doesNotMatch(html, /fixture-only-origin-secret/);
  for (const request of requests) {
    const url = new URL(request.url);
    assert.equal(url.origin + url.pathname, 'http://mouselab-api.test/api/v1/compatibility');
    assert.equal(url.searchParams.get('limit'), '40');
    assert.equal(request.headers.get('x-mouselab-origin-token'), env.ORIGIN_SHARED_SECRET);
  }

  requests.length = 0;
  const usb = await render('/support?query=373E%3A006B');
  assert.equal(usb.status, 200);
  assert.ok(requests.length);
  assert.ok(
    requests.some(request => {
      const params = new URL(request.url).searchParams;
      return (
        params.get('vendorId') === '0x373E' && params.get('productId') === '0x006B' && !params.has('query')
      );
    })
  );
  const usbHtml = await usb.text();
  assert.match(usbHtml, /value="373E:006B"/);
  assert.equal(catalogProps(usbHtml).initialQuery, '373E:006B');
  assert.doesNotMatch(usbHtml, /fixture-only-origin-secret/);
  for (const request of requests) {
    const url = new URL(request.url);
    assert.equal(url.origin + url.pathname, 'http://mouselab-api.test/api/v1/compatibility');
    assert.equal(request.headers.get('x-mouselab-origin-token'), env.ORIGIN_SHARED_SECRET);
  }
});
