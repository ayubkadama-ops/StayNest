import crypto from 'node:crypto';
import { beginSelcomCheckout, getSelcomConfig, isSelcomConfigured } from './selcom.js';

export const SUBSCRIPTION_AUDIENCES = Object.freeze([
  'tenants',
  'owners',
  'agents',
  'agencies',
  'developers',
]);

function parseFeatures(value) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Subscription features are not a valid JSON object.');
  }
  return parsed;
}

export function validateSubscriptionFeatures(audience, features) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return false;
  const limits = audience === 'tenants'
    ? ['saved_properties_limit', 'search_alerts_limit']
    : audience === 'owners'
      ? ['max_active_listings', 'max_organizations']
      : [];
  return limits.every((key) => features[key] === undefined
    || (Number.isSafeInteger(features[key]) && features[key] >= 0 && features[key] <= 10000));
}

export async function getActiveSubscription(pool, userId, audience) {
  if (!SUBSCRIPTION_AUDIENCES.includes(audience)) throw new Error('Choose a supported subscription audience.');
  await pool.execute(
    `UPDATE professional_subscriptions
     SET status='expired'
     WHERE user_id=? AND audience=? AND status='active'
       AND expires_at IS NOT NULL AND expires_at<=UTC_TIMESTAMP()`,
    [userId, audience]
  );

  let [[subscription]] = await pool.execute(
    `SELECT id, plan_key planKey, plan_name planName, amount, currency,
      billing_interval billingInterval, status, starts_at startsAt, expires_at expiresAt,
      features_snapshot_json features
     FROM professional_subscriptions
     WHERE user_id=? AND audience=? AND status='active'
       AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())
     ORDER BY starts_at DESC, id DESC LIMIT 1`,
    [userId, audience]
  );
  if (subscription) {
    const features = parseFeatures(subscription.features);
    if (!validateSubscriptionFeatures(audience, features)) {
      throw new Error('The active subscription has invalid feature limits. Contact support.');
    }
    return { ...subscription, features };
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
    [[subscription]] = await connection.execute(
      `SELECT id, plan_key planKey, plan_name planName, amount, currency,
        billing_interval billingInterval, status, starts_at startsAt, expires_at expiresAt,
        features_snapshot_json features
       FROM professional_subscriptions
       WHERE user_id=? AND audience=? AND status='active'
         AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())
       ORDER BY starts_at DESC, id DESC LIMIT 1 FOR UPDATE`,
      [userId, audience]
    );
    if (!subscription) {
      const [[freePlan]] = await connection.execute(
        `SELECT plan_key planKey, name, price_amount amount, currency,
          billing_interval billingInterval, features_json features
         FROM monetization_plans
         WHERE audience=? AND is_enabled=TRUE AND price_amount=0
         ORDER BY id LIMIT 1`,
        [audience]
      );
      if (freePlan) {
        const features = parseFeatures(freePlan.features);
        const [result] = await connection.execute(
          `INSERT INTO professional_subscriptions
           (user_id, audience, plan_key, plan_name, amount, currency, billing_interval,
            status, starts_at, features_snapshot_json)
           VALUES (?, ?, ?, ?, 0, ?, ?, 'active', UTC_TIMESTAMP(), ?)`,
          [userId, audience, freePlan.planKey, freePlan.name, freePlan.currency, freePlan.billingInterval, JSON.stringify(features)]
        );
        subscription = {
          id: result.insertId,
          planKey: freePlan.planKey,
          planName: freePlan.name,
          amount: freePlan.amount,
          currency: freePlan.currency,
          billingInterval: freePlan.billingInterval,
          status: 'active',
          startsAt: null,
          expiresAt: null,
          features,
        };
        if (!validateSubscriptionFeatures(audience, features)) {
          throw new Error('The Freemium plan has invalid feature limits. Contact support.');
        }
      }
    } else {
      const features = parseFeatures(subscription.features);
      if (!validateSubscriptionFeatures(audience, features)) {
        throw new Error('The active subscription has invalid feature limits. Contact support.');
      }
      subscription = { ...subscription, features };
    }
    await connection.commit();
    return subscription || null;
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    throw error;
  } finally {
    connection.release();
  }
}

export async function getSubscriptionCatalog(pool, userId, audience) {
  const currentSubscription = await getActiveSubscription(pool, userId, audience);
  const [plans] = await pool.execute(
    `SELECT plan_key planKey, name, audience, description,
      price_amount priceAmount, currency, billing_interval billingInterval, features_json features
     FROM monetization_plans
     WHERE is_enabled=TRUE AND audience=?
     ORDER BY price_amount, id`,
    [audience]
  );
  const normalizedPlans = plans.map((plan) => ({
    ...plan,
    features: parseFeatures(plan.features),
  }));
  const [subscriptions] = await pool.execute(
    `SELECT id, plan_key planKey, plan_name planName, amount, currency,
      billing_interval billingInterval, status, starts_at startsAt, expires_at expiresAt,
      features_snapshot_json features,
      (SELECT p.provider_payment_id FROM payments p
        WHERE p.subscription_id=professional_subscriptions.id AND p.provider='selcom' AND p.status='pending'
        ORDER BY p.id DESC LIMIT 1) pendingPaymentOrderId,
      (SELECT p.payment_method FROM payments p
        WHERE p.subscription_id=professional_subscriptions.id AND p.provider='selcom' AND p.status='pending'
        ORDER BY p.id DESC LIMIT 1) pendingPaymentMethod,
      (SELECT p.checkout_url FROM payments p
        WHERE p.subscription_id=professional_subscriptions.id AND p.provider='selcom' AND p.status='pending'
        ORDER BY p.id DESC LIMIT 1) pendingPaymentCheckoutUrl
     FROM professional_subscriptions
     WHERE user_id=? AND audience=?
     ORDER BY created_at DESC, id DESC LIMIT 50`,
    [userId, audience]
  );
  const ids = subscriptions.map((item) => Number(item.id));
  let payments = [];
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(', ');
    [payments] = await pool.execute(
      `SELECT id, subscription_id subscriptionId, provider, payment_method paymentMethod,
        provider_payment_id providerPaymentId, provider_reference providerReference,
        amount, currency, status, paid_at paidAt, created_at createdAt
       FROM payments WHERE subscription_id IN (${placeholders})
       ORDER BY created_at DESC, id DESC`,
      ids
    );
  }
  const paymentHistory = new Map();
  for (const payment of payments) {
    const key = Number(payment.subscriptionId);
    if (!paymentHistory.has(key)) paymentHistory.set(key, []);
    paymentHistory.get(key).push(payment);
  }
  return {
    audience,
    currentSubscription: currentSubscription
      ? { ...currentSubscription, features: parseFeatures(currentSubscription.features) }
      : null,
    plans: normalizedPlans,
    subscriptions: subscriptions.map((subscription) => ({
      ...subscription,
      features: parseFeatures(subscription.features),
      payments: paymentHistory.get(Number(subscription.id)) || [],
    })),
    checkoutAvailable: isSelcomConfigured(),
  };
}

export async function getPublicSubscriptionPlans(pool) {
  const [plans] = await pool.execute(
    `SELECT plan_key planKey, name, audience, description,
      price_amount priceAmount, currency, billing_interval billingInterval, features_json features
     FROM monetization_plans
     WHERE is_enabled=TRUE
     ORDER BY audience, price_amount, id`
  );
  return plans.map((plan) => ({
    ...plan,
    features: parseFeatures(plan.features),
  }));
}

export async function createSubscriptionCheckout({
  pool,
  userId,
  audience,
  planKey,
  method,
  fetchImpl,
}) {
  if (!SUBSCRIPTION_AUDIENCES.includes(audience)) throw new Error('Choose a supported subscription audience.');
  if (method !== 'hosted' && method !== 'wallet_push') throw new Error('Choose a supported payment method.');
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(planKey)) throw new Error('Choose a valid subscription plan.');
  if (!isSelcomConfigured()) {
    throw Object.assign(new Error('Online payments are not configured yet. Contact support for help.'), { status: 503 });
  }

  const [[plan]] = await pool.execute(
    `SELECT plan_key planKey, name, price_amount amount, currency,
      billing_interval billingInterval, features_json features
     FROM monetization_plans
     WHERE plan_key=? AND audience=? AND is_enabled=TRUE`,
    [planKey, audience]
  );
  if (!plan) throw Object.assign(new Error('This subscription plan is unavailable for your account.'), { status: 404 });
  const amount = Number(plan.amount);
  if (String(plan.currency).toUpperCase() !== 'TZS' || !Number.isSafeInteger(amount) || amount < 0) {
    throw Object.assign(new Error('This plan does not have a payable whole-number TZS price.'), { status: 409 });
  }
  if (amount === 0) {
    throw Object.assign(new Error('The Freemium plan is activated automatically and does not require checkout.'), { status: 409 });
  }
  const features = parseFeatures(plan.features);
  if (!validateSubscriptionFeatures(audience, features)) {
    throw Object.assign(new Error('This subscription plan has invalid feature limits. Contact support.'), { status: 409 });
  }

  const [[user]] = await pool.execute(
    `SELECT u.email, u.phone,
      TRIM(CONCAT(COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))) buyerName
     FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=?`,
    [userId]
  );
  const phoneDigits = String(user?.phone || '').replace(/\D/g, '');
  const phone = phoneDigits.startsWith('255') ? phoneDigits
    : phoneDigits.startsWith('0') && phoneDigits.length === 10 ? `255${phoneDigits.slice(1)}`
      : phoneDigits.length === 9 ? `255${phoneDigits}` : '';
  const buyer = {
    email: String(user?.email || '').trim(),
    name: String(user?.buyerName || '').trim() || 'Makazi Go member',
    phone,
  };
  if (!buyer.email || !buyer.phone) {
    throw Object.assign(new Error('Add an email address and Tanzanian mobile number to your account before paying.'), { status: 400 });
  }

  const connection = await pool.getConnection();
  let orderId;
  let subscriptionId;
  try {
    await connection.beginTransaction();
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
    const [[active]] = await connection.execute(
      `SELECT id, plan_key planKey FROM professional_subscriptions
       WHERE user_id=? AND audience=? AND status='active'
         AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())
       LIMIT 1 FOR UPDATE`,
      [userId, audience]
    );
    const [[existing]] = await connection.execute(
      `SELECT ps.id subscriptionId, p.provider_payment_id orderId,
        ps.plan_key planKey, p.payment_method method, p.checkout_url checkoutUrl
       FROM professional_subscriptions ps
       JOIN payments p ON p.subscription_id=ps.id
       WHERE ps.user_id=? AND ps.audience=?
         AND ps.status='pending_payment' AND p.status='pending'
       ORDER BY ps.id DESC LIMIT 1 FOR UPDATE`,
      [userId, audience]
    );
    if (existing) {
      if (existing.planKey !== planKey) {
        throw Object.assign(new Error('A different plan payment is already pending. Check or complete it before starting another plan.'), { status: 409 });
      }
      await connection.commit();
      return {
        subscriptionId: Number(existing.subscriptionId),
        orderId: existing.orderId,
        status: 'pending',
        method: existing.method,
        checkoutUrl: existing.checkoutUrl,
        message: 'A plan payment is already in progress. Check its status before starting another.',
      };
    }
    if (active && active.planKey === planKey) {
      await connection.rollback();
      throw Object.assign(new Error('This plan is already active on your account.'), { status: 409 });
    }
    const [subscriptionResult] = await connection.execute(
      `INSERT INTO professional_subscriptions
       (user_id, audience, plan_key, plan_name, amount, currency, billing_interval,
        status, features_snapshot_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?)`,
      [userId, audience, plan.planKey, plan.name, amount, plan.currency, plan.billingInterval, JSON.stringify(features)]
    );
    subscriptionId = subscriptionResult.insertId;
    orderId = `SN${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    await connection.execute(
      `INSERT INTO payments
       (purpose, subscription_id, provider, payment_method, provider_payment_id, amount, currency, status)
       VALUES ('subscription', ?, 'selcom', ?, ?, ?, 'TZS', 'pending')`,
      [subscriptionId, method, orderId, amount]
    );
    await connection.commit();
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    throw error;
  } finally {
    connection.release();
  }

  try {
    const checkout = await beginSelcomCheckout({
      orderId,
      buyer,
      amount,
      description: `Makazi Go ${audience} plan ${planKey}`,
      method,
      config: getSelcomConfig(),
      fetchImpl,
    });
    await pool.execute(
      `UPDATE payments SET provider_reference=?, checkout_url=?
       WHERE provider='selcom' AND provider_payment_id=?`,
      [checkout.reference, checkout.checkoutUrl, orderId]
    );
    return {
      subscriptionId: Number(subscriptionId),
      orderId,
      status: 'pending',
      method,
      checkoutUrl: checkout.checkoutUrl,
      message: method === 'wallet_push'
        ? checkout.message || 'Approve the payment request on your mobile phone.'
        : 'Continue to Selcom to activate your plan.',
    };
  } catch (error) {
    if (error.definitive) {
      await pool.execute(
        `UPDATE payments SET status='failed'
         WHERE provider='selcom' AND provider_payment_id=? AND status='pending'`,
        [orderId]
      );
      await pool.execute(
        `UPDATE professional_subscriptions SET status='failed'
         WHERE id=? AND status='pending_payment'`,
        [subscriptionId]
      );
      throw Object.assign(new Error('Selcom rejected the checkout request. Please review your account details or contact support.'), { status: 502 });
    }
    return {
      subscriptionId: Number(subscriptionId),
      orderId,
      status: 'pending',
      method,
      checkoutUrl: null,
      message: 'Selcom has not confirmed the checkout response. Check payment status before trying again.',
    };
  }
}
