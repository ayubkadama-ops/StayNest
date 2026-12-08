import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { canPlaceBooking } from '../server/booking-access.js';

test('tenants and professional accounts can make booking requests, but admin-only accounts cannot', () => {
  for (const role of ['tenant', 'agent', 'property_owner', 'agency', 'developer']) {
    assert.equal(canPlaceBooking({ roles: [role] }), true, `${role} should be able to book`);
  }
  assert.equal(canPlaceBooking({ roles: ['administrator'] }), false);
  assert.equal(canPlaceBooking(null), false);
});

test('booking write routes use the shared booking-customer access guard', async () => {
  const source = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');

  assert.match(source, /app\.post\('\/api\/bookings', requireAuth, requireBookingCustomer/);
  assert.match(source, /app\.patch\('\/api\/bookings\/:id\/reschedule', requireAuth, requireBookingCustomer/);
  assert.match(source, /app\.post\('\/api\/bookings\/:id\/payments', requireAuth, requireBookingCustomer/);
});

test('booking-request links open the agent workspace and request only that booking', async () => {
  const [layout, agentScreen, api] = await Promise.all([
    readFile(new URL('../mobile/app/_layout.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/app/(tabs)/agent.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8'),
  ]);

  assert.match(layout, /notificationType === 'booking_request'[\s\S]*pathname: '\/agent'/);
  assert.match(agentScreen, /getAgentBookings\(requestedBookingId \?\? undefined\)/);
  assert.match(api, /\/api\/agent\/bookings\?bookingId=\$\{encodeURIComponent\(bookingId\)\}/);
});
