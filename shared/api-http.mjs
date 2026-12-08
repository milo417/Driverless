import { CAPTURE_MAX_BODY } from './protocol-capture-schema.mjs';

const API_BODY_LIMIT = 64 * 1024;

export const responseSecurityHeaders = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'hid=(self), camera=(), microphone=(), geolocation=()',
  'X-Frame-Options': 'DENY',
});

/** @param {string} pathname */
export function isApiPath(pathname) {
  return pathname.startsWith('/api/');
}

/** @param {string} pathname */
export function normalizeApiPath(pathname) {
  return pathname.replace(/\/$/, '');
}

/** @param {string} method */
export function isApiRead(method) {
  return method === 'GET' || method === 'HEAD';
}

/**
 * @param {string} method
 * @param {string} pathname Raw URL pathname. Allow one trailing slash.
 */
export function isCaptureSubmission(method, pathname) {
  return method === 'POST' && normalizeApiPath(pathname) === '/api/v1/protocol-captures';
}

/**
 * @param {string} method
 * @param {string} pathname
 */
export function apiBodyLimit(method, pathname) {
  return isCaptureSubmission(method, pathname) ? CAPTURE_MAX_BODY : API_BODY_LIMIT;
}

/**
 * @param {Request} request
 * @param {string} publicOrigin
 */
export function apiOriginError(request, publicOrigin) {
  if (!publicOrigin || request.headers.get('origin') !== publicOrigin) {
    return '请求来源未获允许。';
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return '拒绝跨站请求。';
  }
  return null;
}
