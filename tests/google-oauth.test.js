import assert from 'node:assert/strict';
import test from 'node:test';

import { verifyGoogleIdToken } from '../server/google-oauth.js';

test('Google ID tokens are verified for the configured audience and require verified email', async () => {
  const expectedProfile = {
    sub: 'google-user-id',
    email: 'person@example.test',
    email_verified: true
  };
  let verificationOptions;
  const client = {
    async verifyIdToken(options) {
      verificationOptions = options;
      return { getPayload: () => expectedProfile };
    }
  };

  assert.equal(
    await verifyGoogleIdToken(client, 'signed-google-id-token', 'configured-client-id'),
    expectedProfile
  );
  assert.deepEqual(verificationOptions, {
    idToken: 'signed-google-id-token',
    audience: 'configured-client-id'
  });
});

test('Google ID token verification rejects missing tokens and unverified identities', async () => {
  let verificationCalled = false;
  const client = {
    async verifyIdToken() {
      verificationCalled = true;
      return { getPayload: () => ({ sub: 'google-user-id', email: 'person@example.test', email_verified: false }) };
    }
  };

  await assert.rejects(
    verifyGoogleIdToken(client, '', 'configured-client-id'),
    /verifiable ID token/
  );
  assert.equal(verificationCalled, false);
  await assert.rejects(
    verifyGoogleIdToken(client, 'signed-google-id-token', 'configured-client-id'),
    /verified email/
  );
});
