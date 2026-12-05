import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../netlify/functions/_shared/auth.mjs';
import { createLoginHandler } from '../netlify/functions/auth-login.mjs';
import { createSessionHandler } from '../netlify/functions/auth-session.mjs';
import logoutHandler from '../netlify/functions/auth-logout.mjs';

const TEST_ENV = {
  APP_PASSWORD: 'test-secret-password',
  SESSION_SECRET: 'unit-test-signing-secret-0123456789abcdef',
};

test('verifyPassword compares passwords in constant time', () => {
  assert.equal(verifyPassword('abc123', 'abc123'), true);
  assert.equal(verifyPassword('abc124', 'abc123'), false);
  assert.equal(verifyPassword('short', 'much-longer-password'), false);
  assert.equal(verifyPassword('', 'abc123'), false);
});

test('signed session token validates signature and expiration', () => {
  const now = 1_700_000_000_000;
  const token = createSessionToken(TEST_ENV.SESSION_SECRET, now);
  assert.equal(verifySessionToken(token, TEST_ENV.SESSION_SECRET, now + 1000), true);
  assert.equal(verifySessionToken(`${token}tampered`, TEST_ENV.SESSION_SECRET, now + 1000), false);
  assert.equal(verifySessionToken(token, 'wrong-secret', now + 1000), false);
  // Expired after 13 hours
  assert.equal(
    verifySessionToken(token, TEST_ENV.SESSION_SECRET, now + 13 * 60 * 60 * 1000),
    false
  );
});

test('login, session check, and logout flow', async () => {
  const login = createLoginHandler(TEST_ENV);
  const session = createSessionHandler(TEST_ENV);

  // Wrong password -> 401
  const badRes = await login(
    new Request('https://example.netlify.app/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    })
  );
  assert.equal(badRes.status, 401);

  // Correct password -> 200 + Secure HttpOnly Set-Cookie
  const okRes = await login(
    new Request('https://example.netlify.app/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: TEST_ENV.APP_PASSWORD }),
    })
  );
  assert.equal(okRes.status, 200);
  const setCookie = okRes.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes(`${SESSION_COOKIE_NAME}=`));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));

  const cookiePair = setCookie.split(';')[0];

  // Unauthenticated session check
  const anonRes = await session(
    new Request('https://example.netlify.app/api/auth/session', { method: 'GET' })
  );
  assert.deepEqual(await anonRes.json(), { authenticated: false });

  // Authenticated session check
  const authRes = await session(
    new Request('https://example.netlify.app/api/auth/session', {
      method: 'GET',
      headers: { Cookie: cookiePair },
    })
  );
  const authBody = await authRes.json();
  assert.equal(authBody.authenticated, true);
  assert.equal(authBody.rubric.action_metrics.length, 3);
  assert.equal(authBody.rubric.aliek_axes.length, 5);

  // Logout clears cookie
  const logoutRes = await logoutHandler(
    new Request('https://example.netlify.app/api/auth/logout', { method: 'POST' })
  );
  assert.equal(logoutRes.status, 200);
  assert.ok((logoutRes.headers.get('set-cookie') || '').includes('Max-Age=0'));
});

test('login fails closed with 500 when APP_PASSWORD is not configured', async () => {
  const login = createLoginHandler({});
  const res = await login(
    new Request('https://example.netlify.app/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: '' }),
    })
  );
  assert.equal(res.status, 500);
});
