import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { isBookingKindAllowed, allowedBookingKinds } from '../server/booking-policy.js';

test('booking options follow the property category and configured rental terms', () => {
  const cases = [
    [{ propertyType: 'house', transactionType: 'stay', rentalMode: 'short_term' }, ['stay', 'viewing']],
    [{ propertyType: 'apartment', transactionType: 'rent', rentalMode: 'long_term' }, ['rental', 'viewing']],
    [{ propertyType: 'room', transactionType: 'both', rentalMode: 'both' }, ['stay', 'rental', 'viewing']],
    [{ propertyType: 'hotel', transactionType: 'stay', rentalMode: 'short_term' }, ['stay']],
    [{ propertyType: 'land', transactionType: 'sale', rentalMode: 'long_term' }, ['viewing']],
    [{ propertyType: 'commercial', transactionType: 'rent', rentalMode: 'long_term' }, ['rental', 'viewing']],
    [{ propertyType: 'venue', transactionType: 'stay', rentalMode: 'short_term' }, ['venue', 'viewing']],
    [{ propertyType: 'other', transactionType: 'both', rentalMode: 'both' }, []],
  ];

  for (const [listing, expected] of cases) {
    assert.deepEqual(allowedBookingKinds(listing), expected, listing.propertyType);
  }
});

test('server booking policy rejects unsupported category and rental combinations', () => {
  assert.equal(isBookingKindAllowed({
    propertyType: 'hotel',
    transactionType: 'stay',
    rentalMode: 'short_term',
  }, 'viewing'), false);
  assert.equal(isBookingKindAllowed({
    propertyType: 'commercial',
    transactionType: 'rent',
    rentalMode: 'long_term',
  }, 'stay'), false);
  assert.equal(isBookingKindAllowed({
    propertyType: 'land',
    transactionType: 'sale',
    rentalMode: 'long_term',
  }, 'viewing'), true);
});

test('listing create and edit routes persist approval-required booking mode', async () => {
  const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../database/booking-approval-policy-migration.sql', import.meta.url), 'utf8');

  assert.match(server, /const bookingMode = 'request';/);
  assert.match(server, /if \(!isBookingKindAllowed\(listing, bookingKind\)\)/);
  assert.match(migration, /SET booking_mode = 'request'/);
  assert.match(migration, /MODIFY booking_mode ENUM\('request'\)/);
});

test('analytics collection stays opt-in and stores only anonymous funnel aggregates', async () => {
  const [html, analytics, migration, server] = await Promise.all([
    readFile(new URL('../index.html', import.meta.url), 'utf8'),
    readFile(new URL('../analytics.js', import.meta.url), 'utf8'),
    readFile(new URL('../database/consented-analytics-migration.sql', import.meta.url), 'utf8'),
    readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(html, /googletagmanager\.com/);
  assert.match(analytics, /consentChoice\(\) !== 'all'/);
  assert.match(migration, /event_date DATE/);
  assert.doesNotMatch(migration, /user_id|listing_id|device_id/i);
  assert.match(server, /app\.get\('\/api\/admin\/analytics\/funnel', requireAuth, requireAdminAccess\('analytics'\)/);
});

test('booking availability dates are enforced and review notifications survive past checkouts', async () => {
  const [server, scheduler] = await Promise.all([
    readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../server/notification-scheduler.js', import.meta.url), 'utf8'),
  ]);
  assert.match(server, /app\.post\('\/api\/agent\/listings\/:id\/blocked-dates'/);
  assert.match(server, /available_from<\? AND available_to>\?/);
  assert.match(scheduler, /n\.event_key=CONCAT\('booking-review:',b\.id\)/);
  assert.doesNotMatch(server, /UPDATE bookings SET status="completed" WHERE guest_user_id/);
});
