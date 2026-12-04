import assert from 'node:assert/strict';
import test from 'node:test';

import { isLoopbackDevelopmentOrigin } from '../server/cors-origin.js';

test('allows HTTP loopback origins on dynamic development ports', () => {
  assert.equal(isLoopbackDevelopmentOrigin('http://localhost:8081'), true);
  assert.equal(isLoopbackDevelopmentOrigin('http://127.0.0.1:8082'), true);
  assert.equal(isLoopbackDevelopmentOrigin('http://[::1]:19006'), true);
});

test('rejects non-loopback, secure, and non-origin URLs', () => {
  assert.equal(isLoopbackDevelopmentOrigin('https://localhost:8081'), false);
  assert.equal(isLoopbackDevelopmentOrigin('http://localhost.attacker.test:8081'), false);
  assert.equal(isLoopbackDevelopmentOrigin('http://localhost:8081/path'), false);
  assert.equal(isLoopbackDevelopmentOrigin('not a URL'), false);
});
