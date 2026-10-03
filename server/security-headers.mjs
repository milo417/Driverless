import { randomBytes } from 'node:crypto';

export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'hid=(self), camera=(), microphone=(), geolocation=()',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};

/** @param {string} pathname */
export function createPageSecurityHeaders(pathname) {
  const nonce = randomBytes(16).toString('base64');
  let policy = securityHeaders['Content-Security-Policy'].replace(
    "script-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
  );
  if (pathname === '/mouse/bridge') {
    // The inspector connects only after the user supplies its local pairing code.
    policy = policy.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:*");
  }
  return {
    ...securityHeaders,
    'Content-Security-Policy': policy,
    'Cache-Control': 'no-store'
  };
}
