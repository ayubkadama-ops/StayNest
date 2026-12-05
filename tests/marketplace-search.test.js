import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarketplaceListingSearch } from '../server/marketplace-search.js';

test('location search covers district and ward as well as common address fields', () => {
  const search = createMarketplaceListingSearch('location', '%Mikocheni%');

  assert.match(search.where, /l\.district LIKE \?/);
  assert.match(search.where, /l\.ward LIKE \?/);
  assert.match(search.where, /l\.address_line1 LIKE \?/);
  assert.equal(search.params.length, 6);
  assert.ok(search.params.every((value) => value === '%Mikocheni%'));
});

test('amenity search returns published listings matched to normalized amenity names', () => {
  const search = createMarketplaceListingSearch('amenity', '%Wi-Fi%');

  assert.match(search.where, /EXISTS \(SELECT 1 FROM listing_amenity_map lam JOIN listing_amenities la/);
  assert.match(search.where, /la\.name LIKE \?/);
  assert.match(search.where, /l\.status="published" AND l\.deleted_at IS NULL/);
  assert.deepEqual(search.params, ['%Wi-Fi%']);
});

test('property search includes amenity names without excluding its existing text filters', () => {
  const search = createMarketplaceListingSearch('estate', '%pool%');

  assert.match(search.where, /l\.title LIKE \?.*l\.description LIKE \?.*pt\.name LIKE \?/s);
  assert.match(search.where, /la\.name LIKE \?/);
  assert.equal(search.params.length, 6);
});

test('price search retains parameterized bounds for each rental period', () => {
  const search = createMarketplaceListingSearch('price', '%500%', 500);

  assert.match(search.where, /l\.nightly_price <= \?.*l\.yearly_price <= \?/);
  assert.deepEqual(search.params, [500, 500, 500]);
});
