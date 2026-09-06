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

test("renders development preview metadata", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/html\b/i,
  );
  assert.match(await response.text(), developmentPreviewMeta);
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
  const renderedRows = html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1] || "";
  const renderedText = renderedRows.replace(/<[^>]*>/g, "");
  assert.ok(renderedText.includes(fixtureModel));
  assert.match(renderedText, /1234:5678/);
  assert.doesNotMatch(html, /fixture-only-origin-secret/);
});

test("backend failure leaves a usable server-rendered device catalog shell", async () => {
  env.BACKEND_ORIGIN = "http://mouselab-api.test";
  env.ORIGIN_SHARED_SECRET = "fixture-only-origin-secret-32-characters";
  env.BACKEND = { async fetch() { throw new Error("fixture-backend-unavailable"); } };

  const response = await render("/devices");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /aria-label="公开型号目录"/);
  assert.doesNotMatch(html, /fixture-backend-unavailable|fixture-only-origin-secret/);
});
