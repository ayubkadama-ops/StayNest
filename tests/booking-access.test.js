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

test('received booking visibility and decision controls honor server-provided access', async () => {
  const [server, agentScreen] = await Promise.all([
    readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/app/(tabs)/agent.tsx', import.meta.url), 'utf8'),
  ]);
  const bookingReadRoute = server.slice(
    server.indexOf("app.get('/api/agent/bookings'"),
    server.indexOf("app.post('/api/bookings/:id/cancel'"),
  );
  const bookingDecisionRoute = server.slice(
    server.indexOf("app.post('/api/agent/bookings/:id/decision'"),
    server.indexOf("app.post('/api/listings/:id/save'"),
  );

  assert.match(bookingReadRoute, /l\.owner_user_id=\?/);
  assert.match(bookingReadRoute, /listing_agent_invitations access[\s\S]*bookings\.view/);
  assert.match(bookingReadRoute, /canManage[\s\S]*bookings\.manage/);
  assert.match(bookingDecisionRoute, /listing_agent_invitations access[\s\S]*bookings\.manage/);
  assert.match(agentScreen, /canManage=\{canManageBookings && booking\.canManage\}/);
});

test('inventory uses existing listings and exposes owner and agent management actions', async () => {
  const [inventoryScreen, ownerWorkspace, api] = await Promise.all([
    readFile(new URL('../mobile/app/inventory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/app/owner-workspace.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8'),
  ]);

  assert.match(inventoryScreen, /getAgentListings\(audience\)/);
  assert.match(inventoryScreen, /updateAgentListingAvailability/);
  assert.match(inventoryScreen, /archiveAgentListing/);
  assert.match(inventoryScreen, /inviteAgentToOwnerListing/);
  assert.match(inventoryScreen, /revokeAgentFromOwnerListing/);
  assert.match(ownerWorkspace, /\/inventory\?audience=owners/);
  assert.match(ownerWorkspace, /audience: 'owners', section: 'bookings'/);
  assert.match(api, /\/api\/host\/listings\?audience=\$\{encodeURIComponent\(audience\)\}/);
});
