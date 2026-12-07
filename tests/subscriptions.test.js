import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { SCHEMA_MIGRATIONS } from '../server/schema-migrations.js';
import {
  createSubscriptionCheckout,
  getActiveSubscription,
  getPublicSubscriptionPlans,
  validateSubscriptionFeatures,
} from '../server/subscriptions.js';

const selcomEnvironment = {
  SELCOM_BASE_URL: 'https://sandbox.selcom.example',
  SELCOM_API_KEY: 'merchant-key',
  SELCOM_API_SECRET: 'merchant-secret',
  SELCOM_VENDOR_ID: 'VENDOR001',
  SELCOM_WEBHOOK_URL: 'https://api.example.test/api/payments/selcom/webhook',
  SELCOM_REDIRECT_URL: 'https://app.example.test/payments/return',
  SELCOM_CANCEL_URL: 'https://app.example.test/payments/cancel',
};

function installSelcomEnvironment() {
  const previous = Object.fromEntries(
    Object.keys(selcomEnvironment).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, selcomEnvironment);
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

test('tenant and owner plan feature limits accept only supported non-negative integers', () => {
  assert.equal(validateSubscriptionFeatures('tenants', { saved_properties_limit: 10, search_alerts_limit: 1 }), true);
  assert.equal(validateSubscriptionFeatures('owners', { max_active_listings: 1, max_organizations: 1 }), true);
  assert.equal(validateSubscriptionFeatures('owners', { max_active_listings: 10, max_organizations: 3 }), true);
  assert.equal(validateSubscriptionFeatures('tenants', { saved_properties_limit: -1 }), false);
  assert.equal(validateSubscriptionFeatures('owners', { max_active_listings: 1.5 }), false);
  assert.equal(validateSubscriptionFeatures('owners', { max_organizations: -1 }), false);
  assert.equal(validateSubscriptionFeatures('tenants', { search_alerts_limit: true }), false);
});

test('owner organization migration installs plan caps and backfills existing owner snapshots', async () => {
  assert.ok(SCHEMA_MIGRATIONS.includes('owner-organizations-migration.sql'));
  const migration = await readFile(
    new URL('../database/owner-organizations-migration.sql', import.meta.url),
    'utf8',
  );
  assert.match(migration, /features_json=JSON_SET[\s\S]*?'\$\.max_organizations', 1\)[\s\S]*?WHERE plan_key='owner-free'/);
  assert.match(migration, /features_json=JSON_SET[\s\S]*?'\$\.max_organizations', 3\)[\s\S]*?WHERE plan_key='owner-growth'/);
  assert.match(migration, /UPDATE professional_subscriptions[\s\S]*?features_snapshot_json/);
});

test('public subscription catalog returns enabled plans with parsed features', async () => {
  let executedSql = '';
  const pool = {
    async execute(sql) {
      executedSql = sql;
      return [[{
        planKey: 'tenant-free',
        name: 'Freemium',
        audience: 'tenants',
        description: 'Core tenant features',
        priceAmount: 0,
        currency: 'TZS',
        billingInterval: 'one_time',
        features: '{"saved_properties_limit":10,"search_alerts_limit":1}',
      }], []];
    },
  };

  const plans = await getPublicSubscriptionPlans(pool);

  assert.match(executedSql, /WHERE is_enabled=TRUE/);
  assert.deepEqual(plans[0].features, { saved_properties_limit: 10, search_alerts_limit: 1 });
  assert.equal(plans[0].audience, 'tenants');
});

test('missing tenant subscription provisions the enabled Freemium plan with a feature snapshot', async () => {
  const connectionStatements = [];
  const pool = {
    async execute(sql) {
      if (sql.startsWith('SELECT id, plan_key planKey')) return [[], []];
      return [{ affectedRows: 1 }, []];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async execute(sql, values) {
          connectionStatements.push({ sql, values });
          if (sql.startsWith('SELECT id FROM users')) return [[{ id: 7 }], []];
          if (sql.startsWith('SELECT id, plan_key planKey')) return [[], []];
          if (sql.includes('FROM monetization_plans')) {
            return [[{
              planKey: 'tenant-free',
              name: 'Freemium',
              amount: 0,
              currency: 'TZS',
              billingInterval: 'one_time',
              features: { saved_properties_limit: 10, search_alerts_limit: 1 },
            }], []];
          }
          if (sql.startsWith('INSERT INTO professional_subscriptions')) return [{ insertId: 31 }, []];
          throw new Error(`Unexpected SQL in subscription fixture: ${sql}`);
        },
      };
    },
  };

  const subscription = await getActiveSubscription(pool, 7, 'tenants');

  assert.equal(subscription.planKey, 'tenant-free');
  assert.equal(subscription.status, 'active');
  assert.deepEqual(subscription.features, { saved_properties_limit: 10, search_alerts_limit: 1 });
  const insert = connectionStatements.find(({ sql }) => sql.startsWith('INSERT INTO professional_subscriptions'));
  assert.match(insert.sql, /user_id, audience, plan_key/);
  assert.equal(insert.values[1], 'tenants');
  assert.deepEqual(JSON.parse(insert.values[6]), subscription.features);
});

test('checkout rejects a duplicate active plan by key but allows a different paid plan', async () => {
  const restoreEnvironment = installSelcomEnvironment();
  const checkoutCalls = [];
  const makePool = (activePlanKey, pendingPlanKey = null) => {
    const connection = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async execute(sql, values) {
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 7 }], []];
        if (sql.includes("status='active'")) return [[{ id: 44, planKey: activePlanKey }], []];
        if (sql.includes('JOIN payments')) {
          return pendingPlanKey
            ? [[{ subscriptionId: 40, planKey: pendingPlanKey, orderId: 'SN_PENDING', method: 'hosted', checkoutUrl: 'https://pay.selcom.example/pending' }], []]
            : [[], []];
        }
        if (sql.startsWith('INSERT INTO professional_subscriptions')) return [{ insertId: 55 }, []];
        if (sql.startsWith('INSERT INTO payments')) return [{ insertId: 66 }, []];
        throw new Error(`Unexpected transaction SQL: ${sql}`);
      },
    };
    return {
      async execute(sql) {
        if (sql.includes('FROM monetization_plans')) {
          return [[{
            planKey: 'owner-growth',
            name: 'Owner Growth',
            amount: 25000,
            currency: 'TZS',
            billingInterval: 'monthly',
            features: { max_active_listings: 10 },
          }], []];
        }
        if (sql.includes('FROM users u')) return [[{ email: 'owner@example.test', phone: '0712345678', buyerName: 'Owner Name' }], []];
        if (sql.startsWith('UPDATE payments')) return [{ affectedRows: 1 }, []];
        throw new Error(`Unexpected pool SQL: ${sql}`);
      },
      async getConnection() { return connection; },
    };
  };

  try {
    await assert.rejects(
      createSubscriptionCheckout({
        pool: makePool('owner-growth'),
        userId: 7,
        audience: 'owners',
        planKey: 'owner-growth',
        method: 'hosted',
      }),
      (error) => error.status === 409 && /already active/.test(error.message),
    );
    await assert.rejects(
      createSubscriptionCheckout({
        pool: makePool('owner-free', 'owner-other'),
        userId: 7,
        audience: 'owners',
        planKey: 'owner-growth',
        method: 'hosted',
      }),
      (error) => error.status === 409 && /different plan payment is already pending/.test(error.message),
    );

    const checkout = await createSubscriptionCheckout({
      pool: makePool('owner-free'),
      userId: 7,
      audience: 'owners',
      planKey: 'owner-growth',
      method: 'hosted',
      fetchImpl: async (url, options) => {
        checkoutCalls.push({ url: String(url), body: JSON.parse(options.body) });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result: 'SUCCESS',
            resultcode: '000',
            reference: 'SELREF1',
            data: [{ payment_gateway_url: Buffer.from('https://pay.selcom.example/checkout').toString('base64') }],
          }),
        };
      },
    });

    assert.equal(checkout.status, 'pending');
    assert.equal(checkout.subscriptionId, 55);
    assert.equal(checkoutCalls.length, 1);
    assert.equal(checkoutCalls[0].body.order_id, checkout.orderId);
  } finally {
    restoreEnvironment();
  }
});
