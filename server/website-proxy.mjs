import { secretMatches } from '../shared/secret-matches.mjs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** @param {string | undefined} value */
export function validateWebsiteOrigin(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) || url.origin !== value) {
    throw new Error('WEBSITE_ORIGIN must be an HTTP loopback origin without a path.');
  }
  return url.origin;
}

/**
 * The existing private API ingress also routes page requests to the SSR service.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{websiteOrigin: string, originSecret: string | null, publicOrigin: string}} options
 */
export async function proxyWebsitePage(req, res, { websiteOrigin, originSecret, publicOrigin }) {
  const supplied = req.headers['x-mouselab-origin-token'];
  const trusted =
    typeof originSecret === 'string' && originSecret.length >= 32 && secretMatches(supplied, originSecret);
  if (!trusted) {
    res.writeHead(401, { 'Cache-Control': 'no-store' });
    res.end('Unauthorized');
    return;
  }
  if (!['GET', 'HEAD'].includes(/** @type {string} */ (req.method))) {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  const input = new URL(req.url || '/', publicOrigin);
  // Assign the path, rather than resolving it: //host is not a new authority.
  const target = new URL(websiteOrigin);
  target.pathname = input.pathname;
  target.search = input.search;
  const headers = new Headers();
  for (const name of [
    'accept',
    'accept-language',
    'rsc',
    'next-router-state-tree',
    'next-router-prefetch',
    'next-url',
    'x-vinext-rsc'
  ]) {
    const value = req.headers[name];
    if (typeof value === 'string') headers.set(name, value);
  }
  headers.set('x-mouselab-origin-token', originSecret);
  headers.set('accept-encoding', 'identity');
  const controller = new AbortController();
  const abort = () => {
    if (!res.writableFinished) controller.abort();
  };
  res.on('close', abort);
  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      redirect: 'manual',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    });
    const outgoing = Object.fromEntries(upstream.headers);
    delete outgoing['set-cookie'];
    delete outgoing['connection'];
    delete outgoing['transfer-encoding'];
    outgoing['cache-control'] = 'no-store';
    res.writeHead(upstream.status, outgoing);
    if (upstream.body && req.method !== 'HEAD') {
      const body = /** @type {import('node:stream/web').ReadableStream<Uint8Array>} */ (upstream.body);
      await pipeline(Readable.fromWeb(body), res);
    } else res.end();
  } catch {
    if (res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Website temporarily unavailable');
    } else res.destroy();
  } finally {
    res.off('close', abort);
  }
}
