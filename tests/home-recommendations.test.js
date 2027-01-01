import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  buildListingRanking,
  createSearchIntent,
  scoreProfessional,
} from '../server/home-recommendations.js';

const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
const schemaMigrations = await readFile(new URL('../server/schema-migrations.js', import.meta.url), 'utf8');
const mobileHome = await readFile(new URL('../mobile/app/(tabs)/index.tsx', import.meta.url), 'utf8');
const mobileApi = await readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8');
const mobileSettings = await readFile(new URL('../mobile/app/account-settings.tsx', import.meta.url), 'utf8');
const webHome = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const migration = await readFile(
  new URL('../database/home-recommendations-migration.sql', import.meta.url),
  'utf8',
);
const preferenceMigration = await readFile(
  new URL('../database/recommendation-preferences-migration.sql', import.meta.url),
  'utf8',
);

test('recommended and spotlight listing ranks use safe, measurable marketplace signals', () => {
  const recommended = buildListingRanking('recommended', {
    userId: 42,
    location: 'Dar es Salaam',
  });
  const spotlight = buildListingRanking('spotlight');

  assert.equal((recommended.selectSql.match(/\?/g) || []).length, recommended.selectParams.length);
  assert.match(recommended.selectSql, /saved_listings/);
  assert.match(recommended.selectSql, /listing_likes/);
  assert.match(recommended.selectSql, /listing_views/);
  assert.match(recommended.selectSql, /recommendation_search_events/);
  assert.match(recommended.selectSql, /recommendation_price_affinity/);
  assert.match(recommended.diversitySql, /ROW_NUMBER\(\) OVER/);
  assert.match(recommended.orderBy, /recommendationOwnerRank ASC/);
  assert.match(recommended.selectSql, /Available for your selected dates/);
  assert.match(recommended.joinsSql, /confirmed.*completed/);
  assert.match(recommended.joinsSql, /bookingRequests90d/);
  assert.match(recommended.joinsSql, /completedBookings180d/);
  assert.match(recommended.selectSql, /average_rating/);
  assert.match(recommended.orderBy, /recommendationScore DESC/);
  assert.match(spotlight.selectSql, /completedBookings180d/);
  assert.match(spotlight.orderBy, /spotlightScore DESC/);
  assert.equal(buildListingRanking('new'), null);
  assert.doesNotMatch(buildListingRanking('recommended', { userId: 0 }).joinsSql, /recommendation_price_affinity/);
});

test('search signals retain only coarse location and listing intent, not the free-text query', () => {
  assert.deepEqual(createSearchIntent({
    query: 'private search phrase',
    location: 'Arusha',
    propertyType: 'apartment',
    transactionType: 'rent',
  }), {
    area: 'Arusha',
    propertyType: 'apartment',
    transactionType: 'rent',
  });
  assert.equal(createSearchIntent({ query: 'private search phrase' }), null);
  assert.match(migration, /intent_key CHAR\(64\)/);
  assert.doesNotMatch(migration, /query_text|search_term/);
  assert.match(schemaMigrations, /'home-recommendations-migration\.sql'/);
  assert.match(migration, /idx_views_recency_listing ON listing_views \(viewed_at,listing_id\)/);
  assert.match(migration, /idx_likes_recency_listing ON listing_likes \(created_at,listing_id\)/);
  assert.match(migration, /idx_bookings_confirmed_discovery ON bookings \(status,confirmed_at,listing_id\)/);
  assert.match(preferenceMigration, /CREATE TABLE IF NOT EXISTS recommendation_preferences/);
  assert.match(preferenceMigration, /CREATE TABLE IF NOT EXISTS recommendation_listing_feedback/);
  assert.match(preferenceMigration, /idx_views_viewer_recency_listing/);
});

test('professional recommendations value review reliability, verified activity, and local relevance', () => {
  const localProfessional = scoreProfessional({
    city: 'Arusha',
    rating: 4.7,
    reviewCount: 18,
    listingCount: 9,
    viewCount: 600,
    bookingCount: 22,
    searchCount: 35,
    identityVerified: true,
  }, 'Arusha');
  const unreviewed = scoreProfessional({
    city: 'Mwanza',
    rating: 5,
    reviewCount: 1,
    listingCount: 1,
    identityVerified: false,
  }, 'Arusha');

  assert.ok(localProfessional.score > unreviewed.score);
  assert.match(localProfessional.recommendationReason, /area/);
  const completedBookingProfessional = scoreProfessional({
    rating: 4,
    reviewCount: 5,
    listingCount: 2,
    completedBookingCount: 2,
  });
  const highViewProfessional = scoreProfessional({
    rating: 4,
    reviewCount: 5,
    listingCount: 2,
    viewCount: 100,
  });
  assert.ok(completedBookingProfessional.score > highViewProfessional.score);
  assert.match(completedBookingProfessional.recommendationReason, /completed bookings/);
});

test('home surfaces request personalized listings and local professional recommendations', () => {
  assert.match(server, /app\.get\('\/api\/recommendations\/professionals'/);
  assert.match(server, /createSearchIntent\(plan\.filters\)/);
  assert.match(server, /buildListingRanking\(plan\.filters\.sort/);
  assert.match(mobileHome, /sort: 'recommended'/);
  assert.match(mobileHome, /getRecommendedProfessionals\(\)/);
  assert.match(mobileHome, /Picked for you/);
  assert.match(mobileHome, /Suggestions improve from the homes you like, save, view, and search/);
  assert.match(webHome, /sort:'recommended'/);
  assert.match(webHome, /apiJson\('\/api\/recommendations\/professionals'\)/);
  assert.match(server, /app\.patch\('\/api\/me\/recommendation-preferences'/);
  assert.match(server, /app\.delete\('\/api\/me\/recommendation-history'/);
  assert.match(server, /app\.post\('\/api\/recommendations\/feedback'/);
  assert.match(server, /recommendation_listing_feedback feedback/);
  assert.match(server, /ranking\?\.diversitySql/);
  assert.match(server, /completedBookingCount/);
  assert.match(mobileHome, /setListingNotInterested/);
  assert.match(mobileHome, /Sponsored/);
  assert.match(mobileSettings, /getRecommendationPreferences\(\)/);
  assert.match(mobileSettings, /clearRecommendationHistory\(\)/);
  assert.match(webHome, /openRecommendationSettings/);
  assert.match(webHome, /listing-not-interested/);
  assert.match(webHome, /listing-sponsored-label/);
});

test('mobile discovery tolerates older APIs and keeps professional suggestions available', () => {
  assert.match(mobileApi, /error\.status !== 404/);
  assert.match(mobileApi, /getAgentDirectory\(1, '', 'popular'\)/);
  assert.match(mobileApi, /getOwnerDirectory\(1, '', 'popular'\)/);
  assert.match(mobileApi, /error\.status !== 400/);
  assert.match(mobileApi, /params\.set\('sort', 'popular'\)/);
});
