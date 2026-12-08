import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('listing detail page initializes its element before checking subscription redirect', async () => {
  const source = await readFile(new URL('../listing-detail-page.js', import.meta.url), 'utf8');

  assert.ok(source.indexOf("const page = document.querySelector('#listingDetailPage')")
    < source.indexOf('const dailyPlansRedirecting = page ?'));
});

test('saving listings checks the existing composite key instead of a nonexistent id column', async () => {
  const source = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const start = source.indexOf("app.post('/api/listings/:id/save'");
  const end = source.indexOf("app.delete('/api/listings/:id/save'", start);
  assert.ok(start >= 0 && end > start);
  const route = source.slice(start, end);

  assert.match(route, /SELECT 1 saved FROM saved_listings WHERE user_id=\? AND listing_id=\?/);
  assert.doesNotMatch(route, /SELECT id FROM saved_listings/);
});
