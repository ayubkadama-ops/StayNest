import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { SCHEMA_MIGRATIONS } from '../server/schema-migrations.js';
import { validateSubscriptionFeatures } from '../server/subscriptions.js';

const migrationUrl = new URL('../database/subscription-lifecycle-migration.sql', import.meta.url);
const entitlementsMigrationUrl = new URL('../database/subscription-entitlements-migration.sql', import.meta.url);
const organizationMigrationUrl = new URL('../database/organization-membership-migration.sql', import.meta.url);
const schemaUrl = new URL('../database/schema.sql', import.meta.url);
const seedUrl = new URL('../database/subscription-plans-seed.sql', import.meta.url);
const audienceSeedUrl = new URL('../database/subscription-audiences-migration.sql', import.meta.url);
const planTemplateUrl = new URL('../subscription-plans.json', import.meta.url);

function readSeedPlan(seed, planKey) {
  const row = seed.split(/\r?\n/).find((line) => line.trimStart().startsWith(`('${planKey}',`));
  assert.ok(row, `Missing seed row for ${planKey}`);
  const match = row.match(
    /^\s*\('([^']+)','([^']+)','([^']+)','[^']*',(\d+),'([^']+)','([^']+)','(\{.*\})',(TRUE|FALSE)\),?$/,
  );
  assert.ok(match, `Invalid seed row for ${planKey}`);
  return {
    planKey: match[1],
    name: match[2],
    audience: match[3],
    price: Number(match[4]),
    currency: match[5],
    billingInterval: match[6],
    features: JSON.parse(match[7]),
    enabled: match[8] === 'TRUE',
  };
}

test('subscription lifecycle migration is additive and startup-ordered', async () => {
  const migration = await readFile(migrationUrl, 'utf8');
  const schema = await readFile(schemaUrl, 'utf8');

  const lifecycleMigrationIndex = SCHEMA_MIGRATIONS.indexOf('subscription-lifecycle-migration.sql');
  assert.deepEqual(SCHEMA_MIGRATIONS.slice(lifecycleMigrationIndex, lifecycleMigrationIndex + 5), [
    'subscription-lifecycle-migration.sql',
    'subscription-entitlements-migration.sql',
    'notification-email-queue-migration.sql',
    'listing-visibility-plan-migration.sql',
    'property-groups-migration.sql',
  ]);
  assert.deepEqual(SCHEMA_MIGRATIONS.slice(-5), [
    'owner-agent-access-requests-migration.sql',
    'owner-agent-access-requests-repair-migration.sql',
    'owner-public-profile-migration.sql',
    'booking-approval-policy-migration.sql',
    'consented-analytics-migration.sql',
  ]);
  assert.match(migration, /ADD COLUMN subscription_status ENUM\('pending','active','grace','expired','cancelled'\) NULL/);
  assert.match(migration, /ADD COLUMN source ENUM\('payment','admin','trial'\) NULL/);
  assert.match(migration, /ADD COLUMN payment_reference VARCHAR\(190\) NULL/);
  assert.match(migration, /CREATE UNIQUE INDEX uq_payments_payment_reference[\s\S]*ON payments \(payment_reference\)/);
  assert.match(migration, /WHEN 'pending_payment' THEN 'pending'/);
  assert.match(migration, /WHERE subscription_status IS NULL/);
  assert.match(migration, /WHERE source IS NULL[\s\S]*p\.purpose='subscription'/);
  assert.doesNotMatch(migration, /\b(?:DROP|RENAME|MODIFY)\b/i);

  assert.match(schema, /subscription_status ENUM\('pending','active','grace','expired','cancelled'\) NULL/);
  assert.match(schema, /source ENUM\('payment','admin','trial'\) NULL/);
  assert.match(schema, /payment_reference VARCHAR\(190\) NULL/);
  assert.match(schema, /UNIQUE KEY uq_payments_payment_reference \(payment_reference\)/);
});

test('entitlement migration adds grace timing, featured usage, and listing quota indexes', async () => {
  const migration = await readFile(entitlementsMigrationUrl, 'utf8');
  const schema = await readFile(schemaUrl, 'utf8');

  assert.ok(SCHEMA_MIGRATIONS.includes('subscription-entitlements-migration.sql'));
  assert.match(migration, /ADD COLUMN grace_ends_at DATETIME NULL/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS listing_featured_promotions/);
  assert.match(migration, /FOREIGN KEY \(listing_id\) REFERENCES listings\(id\)/);
  assert.match(migration, /FOREIGN KEY \(user_id\) REFERENCES users\(id\)/);
  assert.match(migration, /idx_listings_owner_active_plan/);
  assert.match(migration, /idx_listings_agent_active_plan/);
  assert.match(schema, /grace_ends_at DATETIME NULL/);
  assert.match(schema, /CREATE TABLE listing_featured_promotions/);
  assert.doesNotMatch(migration, /\b(?:DROP|RENAME|MODIFY)\b/i);
});

test('organization membership migration is additive and follows organization creation', async () => {
  const migration = await readFile(organizationMigrationUrl, 'utf8');
  const schema = await readFile(schemaUrl, 'utf8');
  const ownerOrganizationsIndex = SCHEMA_MIGRATIONS.indexOf('owner-organizations-migration.sql');
  const membershipIndex = SCHEMA_MIGRATIONS.indexOf('organization-membership-migration.sql');
  const lifecycleIndex = SCHEMA_MIGRATIONS.indexOf('subscription-lifecycle-migration.sql');

  assert.ok(ownerOrganizationsIndex < membershipIndex && membershipIndex < lifecycleIndex);
  assert.match(migration, /ADD COLUMN organization_role ENUM\('manager','agent'\)/);
  assert.match(migration, /MODIFY COLUMN status ENUM\('pending','accepted','declined','revoked','suspended'\)/);
  assert.match(migration, /idx_business_agent_membership/);
  assert.match(schema, /organization_role ENUM\('manager','agent'\)/);
  assert.doesNotMatch(migration, /\b(?:DROP|RENAME)\b/i);
});

test('editable plan seed carries the requested owner and agent tiers', async () => {
  const seed = await readFile(seedUrl, 'utf8');
  const rows = seed.split(/\r?\n/).filter((line) => /^\s*\('[a-z0-9-]+',/.test(line));
  const expectedKeys = [
    'owner-free-v2',
    'owner-plus-monthly-v2',
    'owner-plus-yearly-v2',
    'owner-pro-monthly-v2',
    'owner-pro-yearly-v2',
    'agent-free-v2',
    'agent-growth-monthly-v2',
    'agent-growth-yearly-v2',
    'agent-premium-monthly-v2',
    'agent-premium-yearly-v2',
  ];

  assert.equal(rows.length, expectedKeys.length);
  for (const key of expectedKeys) assert.ok(seed.includes(`('${key}',`), `Missing ${key}`);
  assert.match(seed, /ON DUPLICATE KEY UPDATE/);
  for (const row of rows) assert.match(row, /,TRUE\),?$/);
  assert.match(seed, /SET is_enabled=FALSE[\s\S]*?plan_key IN \('owner-free','owner-growth','agent-free','agent-growth'\)/);

  const ownerFree = readSeedPlan(seed, 'owner-free-v2');
  assert.equal(ownerFree.audience, 'owners');
  assert.equal(ownerFree.price, 0);
  assert.deepEqual(ownerFree.features, {
    max_active_listings: 1,
    max_photos_per_listing: 5,
    booking_requests_per_month: 5,
    max_organizations: 0,
    max_agents_across_organizations: 0,
    featured_days_per_month: 0,
    video_upload: false,
  });

  const ownerPlus = readSeedPlan(seed, 'owner-plus-monthly-v2');
  const ownerPlusYearly = readSeedPlan(seed, 'owner-plus-yearly-v2');
  assert.equal(ownerPlus.price, 10000);
  assert.equal(ownerPlusYearly.price, ownerPlus.price * 10);
  assert.equal(ownerPlus.features.max_active_listings, 5);
  assert.equal(ownerPlus.features.max_photos_per_listing, 15);
  assert.equal(ownerPlus.features.booking_requests_per_month, undefined);

  const ownerPro = readSeedPlan(seed, 'owner-pro-monthly-v2');
  assert.equal(ownerPro.price, 25000);
  assert.equal(ownerPro.features.max_active_listings, undefined);
  assert.equal(ownerPro.features.max_photos_per_listing, 30);
  assert.equal(ownerPro.features.max_organizations, 5);
  assert.equal(ownerPro.features.max_agents_across_organizations, 20);
  assert.equal(ownerPro.features.featured_days_per_month, 7);
  assert.equal(ownerPro.features.video_upload, true);

  const agentFree = readSeedPlan(seed, 'agent-free-v2');
  assert.equal(agentFree.audience, 'agents');
  assert.equal(agentFree.features.max_active_listings, 3);
  assert.equal(agentFree.features.visible_leads_limit, 5);
  assert.equal(agentFree.features.max_staff_accounts, 0);

  const agentGrowth = readSeedPlan(seed, 'agent-growth-monthly-v2');
  const agentGrowthYearly = readSeedPlan(seed, 'agent-growth-yearly-v2');
  assert.equal(agentGrowth.price, 30000);
  assert.equal(agentGrowthYearly.price, agentGrowth.price * 10);
  assert.equal(agentGrowth.features.max_active_listings, 25);
  assert.equal(agentGrowth.features.max_staff_accounts, 2);
  assert.equal(agentGrowth.features.full_lead_inbox, true);
  assert.equal(agentGrowth.features.bulk_upload, true);

  const agentPremium = readSeedPlan(seed, 'agent-premium-monthly-v2');
  const agentPremiumYearly = readSeedPlan(seed, 'agent-premium-yearly-v2');
  assert.equal(agentPremium.price, 80000);
  assert.equal(agentPremiumYearly.price, agentPremium.price * 10);
  assert.equal(agentPremium.features.max_active_listings, undefined);
  assert.equal(agentPremium.features.max_staff_accounts, 10);
  assert.equal(agentPremium.features.boosted_placement, true);
  assert.equal(agentPremium.features.reports, true);
});

test('editable JSON plan catalog matches the live seeds and supported feature limits', async () => {
  const [templateText, seed, audienceSeed] = await Promise.all([
    readFile(planTemplateUrl, 'utf8'),
    readFile(seedUrl, 'utf8'),
    readFile(audienceSeedUrl, 'utf8'),
  ]);
  const template = JSON.parse(templateText);
  const expectedKeys = [
    'tenant-free',
    'tenant-plus',
    'owner-free-v2',
    'owner-plus-monthly-v2',
    'owner-plus-yearly-v2',
    'owner-pro-monthly-v2',
    'owner-pro-yearly-v2',
    'agent-free-v2',
    'agent-growth-monthly-v2',
    'agent-growth-yearly-v2',
    'agent-premium-monthly-v2',
    'agent-premium-yearly-v2',
  ];

  assert.equal(template.formatVersion, 1);
  assert.deepEqual(template.plans.map(plan => plan.planKey), expectedKeys);
  for (const plan of template.plans) {
    const source = plan.audience === 'tenants' ? audienceSeed : seed;
    const seeded = readSeedPlan(source, plan.planKey);
    assert.equal(plan.audience, seeded.audience);
    assert.equal(plan.priceAmount, seeded.price);
    assert.equal(plan.currency, seeded.currency);
    assert.equal(plan.billingInterval, seeded.billingInterval);
    assert.deepEqual(plan.features, seeded.features);
    assert.equal(plan.isEnabled, seeded.enabled);
    assert.equal(validateSubscriptionFeatures(plan.audience, plan.features), true);
  }
});
