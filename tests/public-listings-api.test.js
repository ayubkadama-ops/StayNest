import assert from 'node:assert/strict';
import test from 'node:test';
import { publicListingsApiUrl, publicListingsRequestOptions } from '../public-listings-api.js';

const productionApiOrigin = 'https://staynest-fb9b.onrender.com';

test('public listing reads use the configured origin and preserve filters', () => {
  assert.equal(
    publicListingsApiUrl('/api/listings/discover?location=Mwanza&page=2', productionApiOrigin),
    `${productionApiOrigin}/api/listings/discover?location=Mwanza&page=2`,
  );
  assert.equal(
    publicListingsApiUrl('/api/listings/240005/details', productionApiOrigin),
    `${productionApiOrigin}/api/listings/240005/details`,
  );
});

test('local listing reads stay same-origin when no public source is configured', () => {
  assert.equal(publicListingsApiUrl('/api/listings/discover?location=Mwanza', ''), '/api/listings/discover?location=Mwanza');
  assert.deepEqual(publicListingsRequestOptions({ cache: 'no-store' }, ''), { cache: 'no-store' });
});

test('external listing reads omit credentials and reject non-read API paths', () => {
  assert.deepEqual(
    publicListingsRequestOptions({ cache: 'no-store' }, productionApiOrigin),
    { cache: 'no-store', credentials: 'omit' },
  );
  assert.throws(() => publicListingsApiUrl('/api/listings/240005/save', productionApiOrigin), /Only public listing/);
  assert.throws(() => publicListingsApiUrl('/api/auth/me', productionApiOrigin), /Only public listing/);
});
