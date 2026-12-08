import assert from "node:assert/strict";
import { register } from "node:module";
import test, { afterEach, beforeEach } from "node:test";
import { env } from "./fixtures/cloudflare-workers.mjs";

register("./fixtures/cloudflare-workers-loader.mjs", import.meta.url);

const workerUrl = new URL("../dist/server/index.js", import.meta.url);
const workerModule = import(workerUrl.href);
const resetEnv = () => { for (const key of Object.keys(env)) delete env[key]; };
beforeEach(resetEnv);
afterEach(resetEnv);

const developmentPreviewMeta =
  /<meta(?=[^>]*\bname=["']codex-preview["'])(?=[^>]*\bcontent=["']development["'])[^>]*>/i;

async function render(path = "/") {
  const { default: worker } = await workerModule;
  return worker.fetch(
    new Request(new URL(path, "http://localhost"), {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("renders standalone application metadata without development branding", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/html\b/i,
  );
  const html = await response.text();
  assert.doesNotMatch(html, developmentPreviewMeta);
  assert.match(html, /<title>Driverless/);
});

test("server-renders device rows through the configured backend binding", async () => {
  const requests = [];
  const fixtureModel = "SSR catalog fixture 8294";
  env.BACKEND_ORIGIN = "http://mouselab-api.test";
  env.ORIGIN_SHARED_SECRET = "fixture-only-origin-secret-32-characters";
  env.BACKEND = {
    async fetch(input, init) {
      requests.push(new Request(input, init));
      return Response.json({
        devices: [{
          id: "ssr-device", sourceId: "fixture-source", brand: "Fixture", model: fixtureModel,
          protocol: "not-declared", identifiers: [{ vendorId: 4660, productId: 22136 }],
          identityKind: "usb-product", sourceUrl: "https://example.test/catalog",
          upstreamStatus: "not-stated", upstreamVerified: null, mouseLabStatus: "catalog-only",
        }],
        stats: { devices: 1, sources: 1, upstreamVerified: 0, mouseLabValidated: 0 },
        pagination: { offset: 0, limit: 40, total: 1, hasMore: false },
        hardwareControlAvailable: false,
      });
    },
  };

  const response = await render("/devices");
  assert.equal(response.status, 200);
  // The framework can render separate HTML/RSC passes. Every backend call
  // must still use the configured binding and server-only credential.
  assert.ok(requests.length > 0);
  for (const request of requests) {
    assert.equal(request.url, "http://mouselab-api.test/api/v1/compatibility?limit=40");
    assert.equal(request.headers.get("x-mouselab-origin-token"), env.ORIGIN_SHARED_SECRET);
  }
  const html = await response.text();
  // Assert a real HTML table cell, not only the serialized hydration payload.
  const renderedRows = [...html.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)].map(match=>match[1]).join("");
  const renderedText = renderedRows.replace(/<[^>]*>/g, "");
  assert.ok(renderedText.includes(fixtureModel));
  const fixtureRow = renderedRows.match(/<tr\b[^>]*class="compatibility-record"[^>]*>[\s\S]*?SSR catalog fixture 8294[\s\S]*?<\/tr>/)?.[0] || '';
  assert.match(fixtureRow.replace(/<[^>]*>/g, ''), /SSR catalog fixture 8294连接未注明/);
  assert.doesNotMatch(fixtureRow, /1234:5678/);
  assert.doesNotMatch(html, /fixture-only-origin-secret/);
});

test("backend failure leaves a usable server-rendered device catalog shell", async () => {
  env.BACKEND_ORIGIN = "http://mouselab-api.test";
  env.ORIGIN_SHARED_SECRET = "fixture-only-origin-secret-32-characters";
  env.BACKEND = { async fetch() { throw new Error("fixture-backend-unavailable"); } };

  const response = await render("/devices");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /aria-label="设备支持目录"/);
  assert.doesNotMatch(html, /fixture-backend-unavailable|fixture-only-origin-secret/);
});

test('mouse entry renders the local DPI flow without contacting the catalog service', async () => {
  let backendRequests = 0;
  env.BACKEND_ORIGIN = 'http://mouselab-api.test';
  env.ORIGIN_SHARED_SECRET = 'fixture-only-origin-secret-32-characters';
  env.BACKEND = { async fetch() { backendRequests++; return new Response(null, { status: 503 }); } };

  for (const path of ['/', '/app', '/?demo=1']) {
    const page = await render(path);
    assert.equal(page.status, 200, path);
    const markup = (await page.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    assert.match(markup, /<h1>鼠标灵敏度<\/h1>/, path);
    assert.match(markup, /连接鼠标/, path);
    assert.match(markup, /试用演示鼠标/, path);
    assert.match(markup, /href="\/devices"/, path);
    assert.doesNotMatch(markup, /role="tablist"|设备支持目录|href="\/admin"|data-hardware-controls="true"/, path);
  }
  assert.equal(backendRequests, 0);
});

test('full workspace demo is opt-in and keyboard and docs retain their entry points', async () => {
  const demo = await render('/app?view=all&demo=1');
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
  assert.match(panels.find(panel => panel.includes(`id="${configPanelId}"`)) || '', /\bhidden(?:="")?(?=\s|>)/);
  // Performance saves a DPI draft; global apply lives in Other settings.
  assert.match(demoMarkup, /<button\b[^>]*disabled=""[^>]*>保存<\/button>/);
  assert.doesNotMatch(demoMarkup, /应用到演示/);
  assert.doesNotMatch(demoMarkup, /data-hardware-controls="true"/);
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
  assert.match(keyboardDemoHtml, /<h1>60% 键盘<\/h1>/);
  assert.match(keyboardDemoHtml, /role="status" aria-live="polite"[^>]*>[\s\S]*?本地演示<\/span>/);
  assert.match(keyboardDemoHtml, /刷新后清除/);
  assert.match(keyboardDemoHtml, /aria-label="选择键盘层"/);
  assert.match(keyboardDemoHtml, /应用到演示/);

  for (const path of ['/docs', '/docs/how-it-works', '/docs/data-and-hosting', '/docs/settings', '/docs/keyboard', '/docs/compatibility', '/docs/privacy', '/docs/contributing', '/docs/about']) {
    const page = await render(path);
    assert.equal(page.status, 200, path);
    assert.match(await page.text(), /<article\b/, path);
  }
  const missing = await render('/docs/no-such-chapter');
  assert.equal(missing.status, 404);
});

test('catalog search uses the same query in SSR and the hydrated search field', async () => {
  const requests = [];
  env.BACKEND_ORIGIN = 'http://mouselab-api.test';
  env.ORIGIN_SHARED_SECRET = 'fixture-only-origin-secret-32-characters';
  env.BACKEND = { async fetch(input, init) {
    const request = new Request(input, init);
    requests.push(request);
    const filtered = new URL(request.url).searchParams.has('query') || new URL(request.url).searchParams.has('vendorId');
    return Response.json({ devices: [{id: 'search-result', model: filtered ? 'Finalmouse Filtered SSR result' : 'Unfiltered fixture', brand: 'Fixture', protocol: 'not-declared', identityKind: 'usb-product', identifiers: [{vendorId: 0x373E, productId: 0x006B}]}], stats: {devices: 589, sources: 2}, pagination: {offset: 0, limit: 40, total: 1, hasMore: false}, hardwareControlAvailable: false });
  }};
  const response = await render('/devices?query=Finalmouse');
  assert.equal(response.status, 200);
  assert.ok(requests.length);
  // vinext may render a preliminary pass before resolving request props.
  // Verify the filtered backend call and the actual HTML returned to the browser.
  assert.ok(requests.some(request => new URL(request.url).searchParams.get('query') === 'Finalmouse'));
  const html = await response.text();
  assert.match(html, /<input[^>]*value="Finalmouse"/);
  const rows = html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1] || '';
  assert.match(rows, /Filtered SSR result/);
  assert.doesNotMatch(rows, /Unfiltered fixture/);

  requests.length = 0;
  const usb = await render('/devices?query=373E%3A006B');
  assert.equal(usb.status, 200);
  assert.ok(requests.length);
  assert.ok(requests.some(request => {
    const params = new URL(request.url).searchParams;
    return params.get('vendorId') === '0x373E' && params.get('productId') === '0x006B' && !params.has('query');
  }));
  assert.match(await usb.text(), /value="373E:006B"/);
});
