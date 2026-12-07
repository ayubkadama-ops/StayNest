import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sourceUrl = new URL('../server/index.js', import.meta.url);

function section(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `Missing server action ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `Missing end of server action ${start}`);
  return source.slice(startIndex, endIndex);
}

function assertGuardedAction(source, key, requiredText, insertionText) {
  assert.match(source, /beginTransaction\(\)/);
  const userLock = source.indexOf('SELECT id FROM users WHERE id=? FOR UPDATE');
  const insertion = source.indexOf(insertionText);
  const limitCheck = source.lastIndexOf(`'${key}'`, insertion);
  assert.ok(userLock >= 0, `The ${key} action must lock its user row.`);
  assert.ok(limitCheck >= 0, `The ${key} action must check its entitlement.`);
  assert.ok(insertion >= 0, `The ${key} action must perform its write.`);
  assert.ok(userLock < limitCheck && limitCheck < insertion, `The ${key} check must run under lock before its write.`);
  if (requiredText) assert.ok(source.includes(requiredText), `The ${key} action is missing ${requiredText}.`);
}

test('creation actions check plan limits inside their serialized database transactions', async () => {
  const source = await readFile(sourceUrl, 'utf8');
  const organization = section(source, 'const saveOwnerOrganization = async', "app.post('/api/owner/organization'");
  const invitation = section(source, "app.post('/api/owner/organizations/:id/agents'", "app.patch('/api/owner/organizations/:id/agents/:invitationId'");
  const staff = section(source, "app.post('/api/agent/subagents'", "app.patch('/api/agent/subagents/:id'");
  const listing = section(source, "app.post('/api/agent/listings'", "app.get('/api/host/bookings'");
  const media = section(source, "app.post('/api/listings/:id/media'", "app.post('/api/listings/:id/feature'");
  const booking = section(source, "app.post('/api/bookings'", "app.post('/api/bookings/:id/payments'");

  assertGuardedAction(organization, 'max_organizations', null, 'INSERT INTO businesses');
  assertGuardedAction(invitation, 'max_agents_across_organizations', null, 'INSERT INTO business_agent_invitations');
  assertGuardedAction(staff, 'max_staff_accounts', null, 'INSERT INTO users');
  assertGuardedAction(listing, 'max_active_listings', 'max_photos_per_listing', 'INSERT INTO listings');
  assertGuardedAction(media, 'max_photos_per_listing', 'assertPlanFeature(connection, entitlements, \'video_upload\')', 'INSERT INTO listing_media');
  assertGuardedAction(booking, 'booking_requests_per_month', null, 'INSERT INTO bookings');
});

test('featured boosts and lead visibility use server-side entitlement checks', async () => {
  const source = await readFile(sourceUrl, 'utf8');
  const feature = section(source, "app.post('/api/listings/:id/feature'", "app.post('/api/bookings'");
  const leadVisibility = section(source, 'async function getLeadVisibility', 'async function getOwnerOrganizationData');

  assert.match(feature, /'featured_days_per_month'/);
  assert.match(feature, /'boosted_placement'/);
  assert.match(leadVisibility, /'full_lead_inbox'/);
  assert.match(leadVisibility, /'visible_leads_limit'/);
});

test('bulk upload feature remains catalog-only until a server action exists', async () => {
  const source = await readFile(sourceUrl, 'utf8');

  assert.doesNotMatch(source, /assertPlanFeature\([^)]*['"]bulk_upload['"]/s);
});
