import { timingSafeEqual } from 'node:crypto';

interface StoredObject {
  body: ReadableStream;
  size: number;
  httpEtag: string;
}
export interface EdgeEnv {
  BACKEND: Fetcher;
  FILES: {
    put(
      key: string,
      value: ArrayBuffer | ReadableStream,
      options?: { httpMetadata?: { contentType: string } }
    ): Promise<unknown>;
    get(key: string): Promise<StoredObject | null>;
  };
  PUBLIC_ORIGIN: string;
  /** Comma-separated origins whose pages redirect to PUBLIC_ORIGIN. */
  LEGACY_PUBLIC_ORIGINS?: string;
  BACKEND_ORIGIN: string;
  ORIGIN_SHARED_SECRET: string;
  BACKUP_TOKEN: string;
}
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const API_BODY_LIMIT = 64 * 1024;
// Keep aligned with shared/protocol-capture-schema.mjs; the edge/API regression
// exercises the shared schema through this independently loadable Worker.
const CAPTURE_BODY_LIMIT = 768 * 1024;
const BACKUP_BODY_LIMIT = 32 * 1024 * 1024;
class BodyError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}
async function boundedBody(
  request: Request,
  maximum: number,
  requireLength = false
): Promise<Uint8Array<ArrayBuffer>> {
  const rawLength = request.headers.get('content-length');
  if (rawLength !== null && !/^\d+$/.test(rawLength)) throw new BodyError('Invalid Content-Length', 400);
  const declaredLength = rawLength === null ? null : Number(rawLength);
  if (declaredLength !== null && (!Number.isSafeInteger(declaredLength) || declaredLength > maximum))
    throw new BodyError('Request body is too large', 413);
  if (requireLength && (declaredLength === null || declaredLength < 1))
    throw new BodyError('A positive Content-Length is required', 411);
  if (!request.body) {
    if (declaredLength) throw new BodyError('Length mismatch', 400);
    return new Uint8Array(0);
  }
  // A single bounded allocation: a false Content-Length can never make this
  // reader collect arbitrary chunks before checking the actual byte count.
  const buffer = new Uint8Array(declaredLength ?? maximum);
  const reader = request.body.getReader();
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maximum || received > buffer.byteLength) {
        await reader.cancel().catch(() => {});
        throw new BodyError(
          received > maximum ? 'Request body is too large' : 'Length mismatch',
          received > maximum ? 413 : 400
        );
      }
      buffer.set(value, received - value.byteLength);
    }
  } finally {
    reader.releaseLock();
  }
  if (declaredLength !== null && received !== declaredLength) throw new BodyError('Length mismatch', 400);
  return buffer.subarray(0, received);
}
function targetAtOrigin(input: URL, origin: string): URL | null {
  try {
    const target = new URL(origin);
    if (!['http:', 'https:'].includes(target.protocol) || target.origin !== origin) return null;
    // A request path beginning // must never replace the authenticated host.
    target.pathname = input.pathname;
    target.search = input.search;
    return target;
  } catch {
    return null;
  }
}
function matches(actual: string, expected?: string) {
  if (!expected || expected.length < 32) return false;
  const a = new TextEncoder().encode(actual),
    b = new TextEncoder().encode(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function proxyApi(request: Request, env: EdgeEnv) {
  if (!env.BACKEND_ORIGIN || !env.ORIGIN_SHARED_SECRET || env.ORIGIN_SHARED_SECRET.length < 32)
    return json({ error: '服务尚未配置。' }, 503);
  const writes = !['GET', 'HEAD'].includes(request.method);
  if (
    writes &&
    (!env.PUBLIC_ORIGIN ||
      request.headers.get('origin') !== env.PUBLIC_ORIGIN ||
      request.headers.get('sec-fetch-site') === 'cross-site')
  )
    return json({ error: '请求来源未获允许。' }, 403);
  const input = new URL(request.url);
  const target = targetAtOrigin(input, env.BACKEND_ORIGIN);
  if (!target) return json({ error: '服务尚未配置。' }, 503);
  const headers = new Headers(request.headers);
  for (const key of [
    'host',
    'cookie',
    'content-length',
    'connection',
    'transfer-encoding',
    'upgrade',
    'proxy-authorization',
    'x-forwarded-for',
    'x-real-ip',
    'cf-connecting-ip',
    'x-mouselab-origin-token',
    'x-mouselab-client-ip'
  ])
    headers.delete(key);
  headers.set('x-mouselab-origin-token', env.ORIGIN_SHARED_SECRET);
  headers.set('x-mouselab-client-ip', request.headers.get('cf-connecting-ip') || 'unknown');
  try {
    const maximum =
      input.pathname.replace(/\/$/, '') === '/api/v1/protocol-captures' ? CAPTURE_BODY_LIMIT : API_BODY_LIMIT;
    const body = writes ? await boundedBody(request, maximum) : undefined;
    const response = await env.BACKEND.fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(15000)
    });
    const output = new Headers(response.headers);
    output.set('Cache-Control', 'no-store');
    output.delete('set-cookie');
    return new Response(response.body, { status: response.status, headers: output });
  } catch (error) {
    if (error instanceof BodyError) return json({ error: error.message }, error.status);
    return json({ error: '服务器连接暂时不可用，请稍后重试。' }, 502);
  }
}
/** Pages are rendered on the VPS; the edge only forwards the response. */
export async function proxyWebsite(request: Request, env: EdgeEnv) {
  if (!['GET', 'HEAD'].includes(request.method))
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  if (!env.ORIGIN_SHARED_SECRET || env.ORIGIN_SHARED_SECRET.length < 32)
    return json({ error: 'Website origin is not configured' }, 503);
  const incoming = new URL(request.url);
  const target = targetAtOrigin(incoming, env.BACKEND_ORIGIN);
  if (!target) return json({ error: 'Website origin is not configured' }, 503);
  // Preserve RSC navigation and language headers, but never trust client routing
  // or credentials at the private origin.
  const headers = new Headers(request.headers);
  for (const key of [
    'host',
    'cookie',
    'authorization',
    'connection',
    'transfer-encoding',
    'content-length',
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-proto',
    'x-real-ip',
    'cf-connecting-ip',
    'x-mouselab-origin-token',
    'x-mouselab-client-ip'
  ])
    headers.delete(key);
  headers.set('x-mouselab-origin-token', env.ORIGIN_SHARED_SECRET);
  headers.set('accept-encoding', 'identity');
  try {
    const response = await env.BACKEND.fetch(target, {
      method: request.method,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000)
    });
    const output = new Headers(response.headers);
    output.delete('set-cookie');
    output.set('cache-control', 'no-store');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: output
    });
  } catch {
    return json({ error: 'Website temporarily unavailable' }, 502);
  }
}

async function backup(request: Request, env: EdgeEnv) {
  if (
    !env.BACKUP_TOKEN ||
    env.BACKUP_TOKEN.length < 32 ||
    !matches(request.headers.get('authorization') || '', `Bearer ${env.BACKUP_TOKEN}`)
  )
    return json({ error: 'Unauthorized' }, 401);
  const name = new URL(request.url).pathname.slice('/internal/backups/'.length);
  if (!/^mouselab-\d{8}T\d{6}Z\.dump$/.test(name)) return json({ error: 'Invalid backup name' }, 400);
  const key = `backups/${name}`;
  if (request.method === 'PUT') {
    try {
      const data = await boundedBody(request, BACKUP_BODY_LIMIT, true);
      await env.FILES.put(key, data.buffer, { httpMetadata: { contentType: 'application/octet-stream' } });
      return json({ stored: true, key, bytes: data.byteLength }, 201);
    } catch (error) {
      if (error instanceof BodyError) return json({ error: error.message }, error.status);
      return json({ error: 'Backup storage unavailable' }, 503);
    }
  }
  if (request.method === 'GET') {
    try {
      const object = await env.FILES.get(key);
      if (!object) return json({ error: 'Not found' }, 404);
      return new Response(object.body, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${name}"`,
          'Cache-Control': 'no-store',
          ETag: object.httpEtag
        }
      });
    } catch {
      return json({ error: 'Backup storage unavailable' }, 503);
    }
  }
  return new Response(null, { status: 405, headers: { Allow: 'GET, PUT' } });
}
const edge = {
  async fetch(
    request: Request,
    env: EdgeEnv,
    ctx: { waitUntil(p: Promise<unknown>): void; passThroughOnException(): void }
  ) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (
      (env.LEGACY_PUBLIC_ORIGINS ?? '').split(',').includes(url.origin) &&
      env.PUBLIC_ORIGIN &&
      !path.startsWith('/api/') &&
      !path.startsWith('/internal/')
    ) {
      const target = targetAtOrigin(url, env.PUBLIC_ORIGIN);
      return target
        ? Response.redirect(target, 308)
        : json({ error: 'Website origin is not configured' }, 503);
    }
    const renamedPath =
      path === '/app' || path === '/app/'
        ? '/mouse'
        : path === '/devices' || path === '/devices/'
          ? '/support'
          : null;
    if (renamedPath && ['GET', 'HEAD'].includes(request.method)) {
      return Response.redirect(new URL(renamedPath + url.search, url.origin), 308);
    }
    let response: Response;
    if (path.startsWith('/internal/backups/')) response = await backup(request, env);
    else if (path.startsWith('/api/')) response = await proxyApi(request, env);
    else response = await proxyWebsite(request, env);
    const headers = new Headers(response.headers);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Permissions-Policy', 'hid=(self), camera=(), microphone=(), geolocation=()');
    headers.set('X-Frame-Options', 'DENY');
    if (headers.get('content-type')?.includes('text/html')) headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
export default edge;
