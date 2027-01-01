import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [server, api, inbox, conversation, topBar, savedHomes, settings, agent, navigation] = await Promise.all([
  readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/components/MessagesScreen.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/app/conversation.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/components/TopBarActions.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/app/saved.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/app/(tabs)/settings.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/app/(tabs)/agent.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../mobile/components/PersistentNavigation.tsx', import.meta.url), 'utf8'),
]);

test('message APIs and mobile views include participant photos and an icon/keyboard send action', () => {
  assert.match(server, /otherAgentProfile\.profile_image_url,''\), otherProfile\.avatar_url\) otherProfileImageUrl/);
  assert.match(server, /COALESCE\(NULLIF\(ap\.profile_image_url,''\), p\.avatar_url\) profileImageUrl/);
  assert.match(api, /otherProfileImageUrl: nullableString/);
  assert.match(api, /profileImageUrl: nullableString\(value\.profileImageUrl/);
  assert.match(inbox, /<RoleAvatar/);
  assert.match(conversation, /onSubmitEditing=\{\(\) => void submitMessage\(\)\}/);
  assert.match(conversation, /paperplane\.fill/);
  assert.match(conversation, /headerShown: false/);
  assert.match(topBar, /\/\(messages\|conversation\)/);
});

test('likes appear in the signed-in user wishlist and removing a wishlist item clears both states', () => {
  const savedStart = server.indexOf("app.get('/api/account/saved-listings'");
  const savedEnd = server.indexOf('\napp.', savedStart + 1);
  const savedRoute = server.slice(savedStart, savedEnd);
  const removeStart = server.indexOf("app.delete('/api/listings/:id/wishlist'");
  const removeEnd = server.indexOf('\napp.', removeStart + 1);
  const removeRoute = server.slice(removeStart, removeEnd);

  assert.match(savedRoute, /requireAuth, async/);
  assert.doesNotMatch(savedRoute, /requireRole/);
  assert.match(savedRoute, /listing_likes/);
  assert.match(savedRoute, /s\.listing_id IS NOT NULL OR EXISTS/);
  assert.match(removeRoute, /DELETE FROM saved_listings/);
  assert.match(removeRoute, /DELETE FROM listing_likes/);
  const setSavedStart = server.indexOf("app.delete('/api/listings/:id/save'");
  const setSavedEnd = server.indexOf('\napp.', setSavedStart + 1);
  assert.doesNotMatch(server.slice(setSavedStart, setSavedEnd), /DELETE FROM listing_likes/);
  assert.match(savedHomes, /if \(user\) void loadSavedListings\(\)/);
  assert.doesNotMatch(savedHomes, /roles\.includes\('tenant'\)/);
});

test('settings link separately to bookings made and received, and navigation labels tabs', () => {
  assert.match(settings, /label: 'Bookings made', href: '\/bookings'/);
  assert.match(settings, /label: 'Booking requests', href: '\/agent\?section=bookings'/);
  assert.match(agent, /getAgentBookings/);
  assert.match(agent, /workspaceScroll\.current\?\.scrollTo/);
  assert.match(agent, /href="\/bookings"/);
  assert.match(navigation, /styles\.navLabel/);
  assert.match(topBar, /Switch to owner workspace/);
});
