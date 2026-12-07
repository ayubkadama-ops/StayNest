import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  assertPlanFeature,
  assertPlanLimit,
  getEntitlements,
  listingPlanVisibilitySql,
  planLimitResponse,
} from '../server/subscriptions.js';

test('entitlements use the role free plan and report owner usage without persisting a subscription', async () => {
  const statements = [];
  const database = {
    async execute(sql, values) {
      statements.push(sql);
      if (sql.includes('SELECT DISTINCT r.name')) return [[{ name: 'property_owner' }], []];
      if (sql.includes('FROM professional_subscriptions ps')) return [[], []];
      if (sql.includes('FROM monetization_plans') && sql.includes('WHERE plan_key=?')) {
        assert.deepEqual(values, ['owner-free-v2', 'owners']);
        return [[{
          planKey: 'owner-free-v2',
          name: 'Owner Free',
          priceAmount: '0',
          currency: 'TZS',
          billingInterval: 'one_time',
          features: '{"max_active_listings":1,"max_photos_per_listing":5,"booking_requests_per_month":5,"max_organizations":0,"max_agents_across_organizations":0,"featured_days_per_month":0,"video_upload":false}',
        }], []];
      }
      if (sql.includes('activeListings')) return [[{ activeListings: '1' }], []];
      if (sql.includes('photoCount')) return [[{ listingId: '44', photoCount: '5' }], []];
      if (sql.includes('SUM(days)')) return [[{ featuredDaysThisMonth: '0' }], []];
      if (sql.includes('requestsThisMonth')) return [[{ requestsThisMonth: '5' }], []];
      if (sql.includes('organizations FROM businesses')) return [[{ organizations: '0' }], []];
      if (sql.includes('assigned.agentUserId')) return [[{ agents: '0' }], []];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const result = await getEntitlements(database, 9);

  assert.deepEqual(result.audiences.owners.plan, {
    planKey: 'owner-free-v2',
    name: 'Owner Free',
    priceAmount: 0,
    currency: 'TZS',
    billingInterval: 'one_time',
    status: 'free',
    expiresAt: null,
    graceEndsAt: null,
  });
  assert.equal(result.audiences.owners.limits.max_organizations, 0);
  assert.equal(result.audiences.owners.featureFlags.video_upload, false);
  assert.equal(result.audiences.owners.usage.activeListings, 1);
  assert.deepEqual(result.audiences.owners.usage.photosPerListing, { 44: 5 });
  assert.equal(result.audiences.owners.usage.requestsThisMonth, 5);
  assert.equal(statements.some(sql => sql.startsWith('INSERT INTO professional_subscriptions')), false);
});

test('grace subscriptions retain their snapshot limits through the entitlement query', async () => {
  let subscriptionSql = '';
  const database = {
    async execute(sql) {
      if (sql.includes('FROM professional_subscriptions ps')) {
        subscriptionSql = sql;
        return [[{
          planKey: 'owner-pro-monthly-v2',
          planName: 'Owner Pro',
          amount: '25000',
          currency: 'TZS',
          billingInterval: 'monthly',
          lifecycleStatus: 'grace',
          features: '{"max_photos_per_listing":30,"video_upload":true}',
        }], []];
      }
      if (sql.includes('activeListings')) return [[{ activeListings: 0 }], []];
      if (sql.includes('photoCount')) return [[], []];
      if (sql.includes('SUM(days)')) return [[{ featuredDaysThisMonth: 2 }], []];
      if (sql.includes('requestsThisMonth')) return [[{ requestsThisMonth: 0 }], []];
      if (sql.includes('organizations FROM businesses')) return [[{ organizations: 0 }], []];
      if (sql.includes('assigned.agentUserId')) return [[{ agents: 0 }], []];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const result = await getEntitlements(database, 9, 'owners');

  assert.match(subscriptionSql, /subscription_status='grace' AND ps\.grace_ends_at>UTC_TIMESTAMP\(\)/);
  assert.equal(result.plan.status, 'grace');
  assert.equal(result.limits.max_photos_per_listing, 30);
  assert.equal(result.featureFlags.video_upload, true);
  assert.equal(result.usage.featuredDaysThisMonth, 2);
});

test('plan limit failures include a purchasable upgrade suggestion', async () => {
  const database = {
    async execute(sql) {
      assert.match(sql, /FROM monetization_plans/);
      return [[{
        planKey: 'owner-plus-monthly-v2',
        name: 'Owner Plus',
        priceAmount: '10000',
        currency: 'TZS',
        billingInterval: 'monthly',
        features: '{"max_organizations":1}',
      }], []];
    },
  };
  const entitlements = {
    audience: 'owners',
    plan: { planKey: 'owner-free-v2', priceAmount: 0 },
    limits: { max_organizations: 0 },
    featureFlags: {},
  };

  await assert.rejects(
    assertPlanLimit(database, entitlements, 'max_organizations', 0),
    error => {
      assert.equal(error.status, 403);
      assert.equal(error.code, 'PLAN_LIMIT_REACHED');
      assert.equal(error.limit, 'max_organizations');
      assert.equal(error.currentUsage, 0);
      assert.equal(error.limitValue, 0);
      assert.equal(error.suggestedUpgradePlan.planKey, 'owner-plus-monthly-v2');
      return true;
    },
  );
});

test('HTTP plan-limit payload has the documented fields and no success-shaped fallback', () => {
  const error = {
    message: 'Your current plan limit has been reached.',
    code: 'PLAN_LIMIT_REACHED',
    limit: 'max_active_listings',
    currentUsage: 1,
    limitValue: 1,
    suggestedUpgradePlan: { planKey: 'owner-plus-monthly-v2' },
  };

  assert.deepEqual(planLimitResponse(error), {
    code: 'PLAN_LIMIT_REACHED',
    limit: 'max_active_listings',
    currentUsage: 1,
    limitValue: 1,
    suggestedUpgradePlan: { planKey: 'owner-plus-monthly-v2' },
  });
  assert.equal(planLimitResponse(new Error('database unavailable')), null);
});

test('feature access is denied unless the selected plan explicitly enables the feature', async () => {
  const database = {
    async execute() {
      return [[{
        planKey: 'owner-pro-monthly-v2',
        name: 'Owner Pro',
        priceAmount: 25000,
        currency: 'TZS',
        billingInterval: 'monthly',
        features: '{"video_upload":true}',
      }], []];
    },
  };
  const entitlements = {
    audience: 'owners',
    plan: { planKey: 'owner-free-v2', priceAmount: 0 },
    limits: {},
    featureFlags: { video_upload: false },
  };

  await assert.rejects(
    assertPlanFeature(database, entitlements, 'video_upload'),
    error => error.code === 'PLAN_LIMIT_REACHED' && error.limitValue === false,
  );
});

test('expired subscriptions fall back to the role Free plan', async () => {
  let subscriptionSql = '';
  const database = {
    async execute(sql) {
      if (sql.includes('FROM professional_subscriptions ps')) {
        subscriptionSql = sql;
        return [[], []];
      }
      if (sql.includes('FROM monetization_plans') && sql.includes('WHERE plan_key=?')) {
        return [[{
          planKey: 'owner-free-v2',
          name: 'Owner Free',
          priceAmount: 0,
          currency: 'TZS',
          billingInterval: 'one_time',
          features: '{"max_active_listings":1}',
        }], []];
      }
      if (sql.includes('activeListings')) return [[{ activeListings: 0 }], []];
      if (sql.includes('photoCount')) return [[], []];
      if (sql.includes('SUM(days)')) return [[{ featuredDaysThisMonth: 0 }], []];
      if (sql.includes('requestsThisMonth')) return [[{ requestsThisMonth: 0 }], []];
      if (sql.includes('organizations FROM businesses')) return [[{ organizations: 0 }], []];
      if (sql.includes('assigned.agentUserId')) return [[{ agents: 0 }], []];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const result = await getEntitlements(database, 9, 'owners');

  assert.match(subscriptionSql, /expires_at>UTC_TIMESTAMP\(\)/);
  assert.match(subscriptionSql, /grace_ends_at>UTC_TIMESTAMP\(\)/);
  assert.equal(result.plan.planKey, 'owner-free-v2');
  assert.equal(result.plan.status, 'free');
  assert.equal(result.limits.max_active_listings, 1);
});

test('limit helper rejects over-quota usage for each server-enforced resource', async () => {
  const limitKeys = [
    'max_active_listings',
    'max_photos_per_listing',
    'booking_requests_per_month',
    'max_organizations',
    'max_agents_across_organizations',
    'max_staff_accounts',
    'featured_days_per_month',
    'visible_leads_limit',
  ];
  const upgradeFeatures = Object.fromEntries(limitKeys.map(limitKey => [limitKey, 100]));
  const source = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const database = {
    async execute() {
      return [[{
        planKey: 'upgrade-plan',
        name: 'Upgrade',
        priceAmount: 10000,
        currency: 'TZS',
        billingInterval: 'monthly',
        features: JSON.stringify(upgradeFeatures),
      }], []];
    },
  };

  for (const limitKey of limitKeys) {
    assert.ok(source.includes(`'${limitKey}'`), `No action wires the ${limitKey} limit.`);
    const entitlement = {
      audience: 'owners',
      plan: { planKey: 'free', priceAmount: 0 },
      limits: { [limitKey]: 1 },
      featureFlags: {},
    };
    await assert.rejects(
      assertPlanLimit(database, entitlement, limitKey, 1),
      error => error.code === 'PLAN_LIMIT_REACHED'
        && error.limit === limitKey
        && error.currentUsage === 1
        && error.limitValue === 1,
    );
  }
});

test('feature-gated actions are wired and reject unavailable features', async () => {
  const source = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const featureKeys = ['video_upload', 'full_lead_inbox'];
  const database = {
    async execute() {
      return [[{
        planKey: 'upgrade-plan',
        name: 'Upgrade',
        priceAmount: 10000,
        currency: 'TZS',
        billingInterval: 'monthly',
        features: JSON.stringify({ video_upload: true, full_lead_inbox: true, bulk_upload: true }),
      }], []];
    },
  };
  for (const featureKey of featureKeys) {
    assert.ok(source.includes(`'${featureKey}'`), `No action wires the ${featureKey} feature.`);
    await assert.rejects(
      assertPlanFeature(database, {
        audience: 'agents',
        plan: { planKey: 'free', priceAmount: 0 },
        limits: {},
        featureFlags: { [featureKey]: false },
      }, featureKey),
      error => error.code === 'PLAN_LIMIT_REACHED' && error.limit === featureKey,
    );
  }
  await assert.rejects(
    assertPlanFeature(database, {
      audience: 'agents',
      plan: { planKey: 'free', priceAmount: 0 },
      limits: {},
      featureFlags: { bulk_upload: false },
    }, 'bulk_upload'),
    error => error.code === 'PLAN_LIMIT_REACHED' && error.limit === 'bulk_upload',
  );
});

test('public listing visibility SQL ranks listings by plan allowance and preserves unrelated roles', () => {
  const sql = listingPlanVisibilitySql('listing');

  assert.match(sql, /owner-free-v2/);
  assert.match(sql, /agent-free-v2/);
  assert.match(sql, /newer\.created_at>listing\.created_at/);
  assert.match(sql, /NOT EXISTS/);
  assert.match(sql, /newer\.status IN \('draft','pending_review','published','unpublished'\)/);
  assert.throws(() => listingPlanVisibilitySql('l; DROP TABLE users'));
});
