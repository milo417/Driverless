import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const clientRoot = resolve(packageRoot, 'dist-website/client');
const entryPath = resolve(packageRoot, 'dist-website/server/index.js');
const host = process.env.HOST ?? '127.0.0.1';
const port = parsePort(process.env.PORT ?? '3001');
const publicOrigin = parsePublicOrigin(process.env.PUBLIC_ORIGIN ?? 'http://127.0.0.1');
const originSecret = parseOriginSecret(process.env.ORIGIN_SHARED_SECRET);

if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
  throw new Error('HOST must bind the website renderer to a loopback address.');
}

process.env.NODE_ENV ??= 'production';

const entry = (await import(pathToFileURL(entryPath).href)).default;
const render = typeof entry === 'function'
  ? entry
  : entry && typeof entry.fetch === 'function'
    ? (request) => entry.fetch(request, undefined, executionContext)
    : null;

if (!render) throw new Error('The website build does not export a Fetch handler.');

const executionContext = {
  waitUntil(promise) { Promise.resolve(promise).catch(() => {}); },
  passThroughOnException() {},
};

const hopByHopHeaders = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
const privateHeaders = new Set(['x-mouselab-origin-token']);
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const server = createServer({ requestTimeout: 20_000, headersTimeout: 10_000 }, async (req, res) => {
  try {
    const rawUrl = req.url ?? '/';
    if (rawUrl.startsWith('//') || rawUrl.startsWith('\\\\')) return sendText(res, 404, 'Not found');
    const url = new URL(rawUrl, publicOrigin);
    if (url.origin !== publicOrigin) return sendText(res, 400, 'Invalid request target');

    if (url.pathname === '/__website_health') {
      return sendJson(res, 200, { ok: true });
    }

    if (!hasValidOriginSecret(req.headers['x-mouselab-origin-token'])) {
      return sendText(res, 401, 'Origin authentication required');
    }
    if (isRestrictedPublicPath(url.pathname)) return sendText(res, 404, 'Not found');

    if (!['GET', 'HEAD', 'POST'].includes(req.method ?? 'GET')) {
      res.setHeader('Allow', 'GET, HEAD, POST');
      return sendText(res, 405, 'Method not allowed');
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && await serveStatic(url.pathname, req, res)) return;

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (!value || hopByHopHeaders.has(name) || privateHeaders.has(name)) continue;
      if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
      else headers.set(name, value);
    }
    const abort = new AbortController();
    req.once('aborted', () => abort.abort());
    const method = req.method ?? 'GET';
    const request = new Request(url, {
      method,
      headers,
      signal: abort.signal,
      ...(!['GET', 'HEAD'].includes(method)
        ? { body: Readable.toWeb(req), duplex: 'half' }
        : {}),
    });
    const response = await render(request);
    const staticPath = response.headers.get('x-vinext-static-file');
    if (staticPath && ['GET', 'HEAD'].includes(method)) {
      response.body?.cancel().catch(() => {});
      if (await serveStatic(decodeStaticPath(staticPath), req, res, response.status)) return;
      return sendText(res, 404, 'Not found');
    }
    await sendResponse(res, req, response);
  } catch (error) {
    if (res.destroyed) return;
    console.error('[website] request failed:', error instanceof Error ? error.message : error);
    if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
    else res.destroy();
  }
});

server.listen(port, host, () => {
  const address = server.address();
  const activePort = typeof address === 'object' && address ? address.port : port;
  console.log(`Driverless website listening on ${host}:${activePort}`);
  process.send?.({ type: 'ready', port: activePort });
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}

function parsePort(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65_535) throw new Error('PORT must be an integer from 0 through 65535.');
  return parsed;
}

function parsePublicOrigin(value) {
  const parsed = new URL(value);
  if (parsed.origin !== value || !['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('PUBLIC_ORIGIN must be an http(s) origin without a path or trailing slash.');
  }
  return parsed.origin;
}

function parseOriginSecret(value) {
  if (typeof value !== 'string' || value.length < 32 || value.startsWith('REPLACE_')) {
    throw new Error('ORIGIN_SHARED_SECRET must be a non-placeholder secret of at least 32 characters.');
  }
  return Buffer.from(value);
}

function hasValidOriginSecret(value) {
  if (typeof value !== 'string') return false;
  const supplied = Buffer.from(value);
  return supplied.length === originSecret.length && timingSafeEqual(supplied, originSecret);
}

function decodeStaticPath(value) {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

function resolveStaticPath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (isRestrictedPublicPath(decoded)) return null;
  const filename = resolve(clientRoot, `.${decoded}`);
  if (filename !== clientRoot && !filename.startsWith(`${clientRoot}${sep}`)) return null;
  return filename;
}

function isRestrictedPublicPath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return false; }
  const segments = decoded.split('/').filter(Boolean);
  const name = segments.at(-1) ?? '';
  return segments.some((segment) => segment.startsWith('.'))
    || segments.includes('research')
    || /^(?:wrangler|vite\.config|next\.config|tsconfig)(?:\.|$)/i.test(name)
    || /\.(?:dot|map|tgz|tar\.gz|zip)$/i.test(name);
}

async function serveStatic(pathname, req, res, statusCode = 200) {
  const filename = resolveStaticPath(pathname);
  if (!filename) return false;
  let details;
  try { details = await stat(filename); }
  catch { return false; }
  if (!details.isFile()) return false;
  res.writeHead(statusCode, {
    'Cache-Control': pathname.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=0, must-revalidate',
    'Content-Length': details.size,
    'Content-Type': contentTypes[extname(filename).toLowerCase()] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') { res.end(); return true; }
  await pipeline(createReadStream(filename), res);
  return true;
}

async function sendResponse(res, req, response) {
  for (const [name, value] of response.headers) {
    if (hopByHopHeaders.has(name) || name === 'x-vinext-static-file') continue;
    res.setHeader(name, value);
  }
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  res.setHeader('X-Driverless-Renderer', 'vps');
  res.writeHead(response.status);
  if (req.method === 'HEAD' || !response.body) {
    response.body?.cancel().catch(() => {});
    return res.end();
  }
  // pipeline propagates a disconnected HTTP destination back to the renderer
  // stream, instead of leaving its producer running after pipe() detaches.
  await pipeline(Readable.fromWeb(response.body), res);
}

function sendJson(res, status, value) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Driverless-Renderer': 'vps',
  });
  res.end(JSON.stringify(value));
}

function sendText(res, status, value) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Driverless-Renderer': 'vps',
  });
  res.end(value);
}
