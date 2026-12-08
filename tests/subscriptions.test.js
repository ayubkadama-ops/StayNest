import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { SCHEMA_MIGRATIONS } from '../server/schema-migrations.js';
import {
  activateSubscription,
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
      if (sql.startsWith('SELECT ps.id, ps.plan_key planKey')) return [[], []];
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
          if (sql.startsWith('SELECT ps.id, ps.plan_key planKey')) return [[], []];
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

test('active subscription reads current plan features instead of stale snapshots', async () => {
  let subscriptionSql = '';
  const pool = {
    async execute(sql) {
      if (sql.startsWith('UPDATE professional_subscriptions')) return [{ affectedRows: 0 }, []];
      if (sql.includes('FROM professional_subscriptions ps')) {
        subscriptionSql = sql;
        return [[{
          planKey: 'owner-plus-monthly-v2',
          planName: 'Owner Plus',
          amount: '10000',
          currency: 'TZS',
          billingInterval: 'monthly',
          status: 'active',
          features: '{"max_active_listings":5}',
        }], []];
      }
      throw new Error(`Unexpected SQL in active subscription fixture: ${sql}`);
    },
  };

  const subscription = await getActiveSubscription(pool, 7, 'owners');

  assert.match(subscriptionSql, /COALESCE\(plan\.features_json, ps\.features_snapshot_json\) features/);
  assert.equal(subscription.features.max_active_listings, 5);
});

test('checkout rejects a duplicate active plan by key but allows a different paid plan', async () => {
  const restoreEnvironment = installSelcomEnvironment();
  const checkoutCalls = [];
  const paymentInserts = [];
  const makePool = (activePlanKey, pendingPlanKey = null) => {
    const connection = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async execute(sql, values) {
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 7 }], []];
        if (sql.includes("COALESCE(subscription_status,status)='active'")) return [[{ id: 44, planKey: activePlanKey }], []];
        if (sql.includes('JOIN payments')) {
          return pendingPlanKey
            ? [[{ subscriptionId: 40, planKey: pendingPlanKey, orderId: 'SN_PENDING', method: 'hosted', checkoutUrl: 'https://pay.selcom.example/pending' }], []]
            : [[], []];
        }
        if (sql.startsWith('INSERT INTO professional_subscriptions')) return [{ insertId: 55 }, []];
        if (sql.startsWith('INSERT INTO payments')) {
          paymentInserts.push({ sql, values });
          return [{ insertId: 66 }, []];
        }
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
    const samePending = await createSubscriptionCheckout({
      pool: makePool('owner-free', 'owner-growth'),
      userId: 7,
      audience: 'owners',
      planKey: 'owner-growth',
      method: 'hosted',
    });
    assert.equal(samePending.orderId, 'SN_PENDING');
    assert.equal(samePending.status, 'pending');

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
    assert.match(paymentInserts[0].sql, /provider_payment_id,\s*payment_reference/);
    assert.equal(paymentInserts[0].values[2], checkout.orderId);
    assert.equal(paymentInserts[0].values[3], checkout.orderId);
  } finally {
    restoreEnvironment();
  }
});

test('admin plan replacement preserves the previous subscription and requires a duration', async () => {
  const statements = [];
  const database = {
    async execute(sql, values) {
      statements.push({ sql, values });
      if (sql.startsWith('SELECT id FROM users')) return [[{ id: 7 }], []];
      if (sql.includes('FROM professional_subscriptions') && sql.includes('FOR UPDATE')) {
        return [[{
          id: 21,
          planKey: 'owner-plus',
          planName: 'Owner Plus',
          status: 'active',
          lifecycleStatus: 'active',
          expiresAt: '2027-01-01 00:00:00',
        }], []];
      }
      if (sql.includes('FROM monetization_plans')) {
        return [[{
          planKey: 'owner-free-v2',
          planName: 'Owner Free',
          priceAmount: 0,
          currency: 'TZS',
          billingInterval: 'one_time',
          features: { max_active_listings: 1 },
        }], []];
      }
      if (sql.startsWith('UPDATE professional_subscriptions')) return [{ affectedRows: 1 }, []];
      if (sql.startsWith('INSERT INTO professional_subscriptions')) return [{ insertId: 22 }, []];
      throw new Error(`Unexpected subscription action SQL: ${sql}`);
    },
  };

  await assert.rejects(
    activateSubscription(database, {
      userId: 7, audience: 'owners', action: 'change_plan', planKey: 'owner-free-v2',
    }),
    error => error.status === 400 && /duration or custom end date/.test(error.message),
  );
  statements.length = 0;
  const result = await activateSubscription(database, {
    userId: 7,
    audience: 'owners',
    action: 'change_plan',
    planKey: 'owner-free-v2',
    durationMonths: 1,
  });

  assert.equal(result.before.planKey, 'owner-plus');
  assert.equal(result.after.planKey, 'owner-free-v2');
  assert.ok(statements.some(({ sql }) => sql.startsWith('UPDATE professional_subscriptions')));
  assert.ok(statements.some(({ sql }) => sql.startsWith('INSERT INTO professional_subscriptions')));
  assert.ok(statements.every(({ sql }) => !sql.startsWith('DELETE FROM professional_subscriptions')));
});

test('concurrent checkout attempts for the same plan reuse one payment reference', async () => {
  const restoreEnvironment = installSelcomEnvironment();
  let queue = Promise.resolve();
  let pending = null;
  let subscriptionInsertions = 0;
  let paymentInsertions = 0;
  let gatewayCalls = 0;

  const pool = {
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
      if (sql.includes('FROM users u')) {
        return [[{ email: 'owner@example.test', phone: '0712345678', buyerName: 'Owner Name' }], []];
      }
      if (sql.startsWith('UPDATE payments')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected checkout query: ${sql}`);
    },
    async getConnection() {
      let releaseLock = null;
      let lockReleased = false;
      return {
        async beginTransaction() {},
        async commit() {
          if (!lockReleased && releaseLock) {
            lockReleased = true;
            releaseLock();
          }
        },
        async rollback() {
          if (!lockReleased && releaseLock) {
            lockReleased = true;
            releaseLock();
          }
        },
        release() {},
        async execute(sql, values) {
          if (sql.startsWith('SELECT id FROM users') && sql.includes('FOR UPDATE')) {
            const previous = queue;
            let unlock;
            queue = new Promise(resolve => { unlock = resolve; });
            await previous;
            releaseLock = unlock;
            return [[{ id: 7 }], []];
          }
          if (sql.includes("COALESCE(subscription_status,status)='active'")) return [[], []];
          if (sql.includes('JOIN payments p')) {
            return pending ? [[{
              subscriptionId: pending.subscriptionId,
              planKey: 'owner-growth',
              orderId: pending.orderId,
              method: 'hosted',
              checkoutUrl: null,
            }], []] : [[], []];
          }
          if (sql.startsWith('INSERT INTO professional_subscriptions')) {
            subscriptionInsertions += 1;
            return [{ insertId: 55 }, []];
          }
          if (sql.startsWith('INSERT INTO payments')) {
            paymentInsertions += 1;
            pending = { subscriptionId: 55, orderId: values[2], paymentReference: values[3] };
            return [{ insertId: 66 }, []];
          }
          throw new Error(`Unexpected checkout transaction SQL: ${sql}`);
        },
      };
    },
  };
  const fetchImpl = async () => {
    gatewayCalls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        result: 'SUCCESS',
        resultcode: '000',
        reference: 'SELREF-RACE',
        data: [{ payment_gateway_url: Buffer.from('https://pay.selcom.example/checkout').toString('base64') }],
      }),
    };
  };

  try {
    const [first, second] = await Promise.all([1, 2].map(() => createSubscriptionCheckout({
      pool,
      userId: 7,
      audience: 'owners',
      planKey: 'owner-growth',
      method: 'hosted',
      fetchImpl,
    })));

    assert.equal(first.orderId, second.orderId);
    assert.equal(first.subscriptionId, second.subscriptionId);
    assert.equal(pending.paymentReference, first.orderId);
    assert.equal(subscriptionInsertions, 1);
    assert.equal(paymentInsertions, 1);
    assert.equal(gatewayCalls, 1);
  } finally {
    restoreEnvironment();
  }
});
