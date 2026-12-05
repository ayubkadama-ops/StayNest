import assert from 'node:assert/strict';
import test from 'node:test';

import { sessionCookieOptions } from '../server/session-cookie.js';

test('production session cookies support credentialed cross-origin clients securely', () => {
  assert.deepEqual(sessionCookieOptions('production', 60_000), {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/',
    maxAge: 60_000,
  });
});

test('development session cookies retain same-site local behavior', () => {
  assert.deepEqual(sessionCookieOptions('development', 60_000), {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    path: '/',
    maxAge: 60_000,
  });
});
