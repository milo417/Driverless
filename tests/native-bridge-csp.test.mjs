import test from 'node:test';
import assert from 'node:assert/strict';
import { createPageSecurityHeaders, securityHeaders } from '../server/security-headers.mjs';

test('only the explicit native inspector document permits numeric loopback HTTP', () => {
  const inspector = createPageSecurityHeaders('/mouse/bridge');
  const policy = inspector['Content-Security-Policy'];
  assert.match(policy, /(?:^|; )connect-src 'self' http:\/\/127\.0\.0\.1:\*(?:;|$)/);
  assert.doesNotMatch(policy, /localhost|https?:\/\/\*|wss?:/);

  const normalize = value => value.replace(/'nonce-[^']+'/g, "'nonce-test'");
  for (const path of [
    '/',
    '/mouse',
    '/keyboard',
    '/mouse/bridge/',
    '/mouse/bridge/other',
    '/mouse/%62ridge'
  ]) {
    const page = createPageSecurityHeaders(path);
    assert.match(page['Content-Security-Policy'], /(?:^|; )connect-src 'self';/);
    assert.doesNotMatch(page['Content-Security-Policy'], /127\.0\.0\.1/);
    assert.equal(
      normalize(policy.replace(' http://127.0.0.1:*', '')),
      normalize(page['Content-Security-Policy'])
    );
    assert.equal(page['Cache-Control'], 'no-store');
  }
  assert.match(policy, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-(?:inline|eval)'/);
  assert.match(securityHeaders['Content-Security-Policy'], /connect-src 'self';/);
  for (const header of [
    'Permissions-Policy',
    'Referrer-Policy',
    'X-Frame-Options',
    'X-Content-Type-Options'
  ]) {
    assert.equal(inspector[header], securityHeaders[header]);
  }
});
