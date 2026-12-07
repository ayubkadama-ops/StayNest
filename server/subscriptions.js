import crypto from 'node:crypto';
import { beginSelcomCheckout, getSelcomConfig, isSelcomConfigured } from './selcom.js';

export const SUBSCRIPTION_AUDIENCES = Object.freeze([
  'tenants',
  'owners',
  'agents',
  'agencies',
  'developers',
]);

const ENTITLEMENT_AUDIENCES = Object.freeze({
  property_owner: 'owners',
  agent: 'agents',
});

function parseFeatures(value) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Subscription features are not a valid JSON object.');
  }
  return parsed;
}

function splitEntitlementFeatures(features) {
  const limits = {};
  const featureFlags = {};
  for (const [key, value] of Object.entries(features)) {
    if (typeof value === 'boolean') {
      featureFlags[key] = value;
    } else if (Number.isSafeInteger(value) && value >= 0) {
      limits[key] = value;
    } else {
      throw new Error(`Subscription feature "${key}" must be a non-negative integer or boolean.`);
    }
  }
  return { limits, featureFlags };
}

function configurationError(audience) {
  return Object.assign(
    new Error(`The ${audience} Free plan is unavailable. Apply the subscription plan seed before enforcing limits.`),
    { status: 503, code: 'PLAN_CONFIGURATION_MISSING' },
  );
}

async function getEntitlementUsage(database, userId, audience) {
  const listingOwnerColumn = audience === 'owners' ? 'owner_user_id' : 'agent_user_id';
  const [[listingUsage]] = await database.execute(
    `SELECT COUNT(*) activeListings
     FROM listings
     WHERE ${listingOwnerColumn}=? AND deleted_at IS NULL
       AND status IN ('draft','pending_review','published','unpublished')`,
    [userId],
  );
  const [photoRows] = await database.execute(
    `SELECT l.id listingId, COUNT(lm.id) photoCount
     FROM listings l
     LEFT JOIN listing_media lm ON lm.listing_id=l.id AND lm.media_type='image'
     WHERE l.${listingOwnerColumn}=? AND l.deleted_at IS NULL
     GROUP BY l.id`,
    [userId],
  );
  const [[featuredUsage]] = await database.execute(
    `SELECT COALESCE(SUM(days), 0) featuredDaysThisMonth
     FROM listing_featured_promotions
     WHERE user_id=? AND audience=?
       AND created_at>=DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01')`,
    [userId, audience],
  );

  const usage = {
    activeListings: Number(listingUsage?.activeListings || 0),
    photosPerListing: Object.fromEntries(
      photoRows.map(row => [Number(row.listingId), Number(row.photoCount || 0)]),
    ),
    requestsThisMonth: 0,
    organizations: 0,
    agents: 0,
    staff: 0,
    leads: 0,
    featuredDaysThisMonth: Number(featuredUsage?.featuredDaysThisMonth || 0),
  };

  if (audience === 'owners') {
    const [[requests]] = await database.execute(
      `SELECT COUNT(*) requestsThisMonth
       FROM bookings b
       JOIN listings l ON l.id=b.listing_id
       WHERE l.owner_user_id=? AND b.created_at>=DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01')`,
      [userId],
    );
    const [[organizations]] = await database.execute(
      "SELECT COUNT(*) organizations FROM businesses WHERE owner_user_id=? AND business_type='owner'",
      [userId],
    );
    const [[agents]] = await database.execute(
      `SELECT COUNT(DISTINCT assigned.agentUserId) agents
       FROM (
         SELECT invitation.agent_user_id agentUserId
         FROM business_agent_invitations invitation
         JOIN businesses business ON business.id=invitation.business_id
         WHERE business.owner_user_id=? AND business.business_type='owner'
           AND invitation.status IN ('pending','accepted')
         UNION
         SELECT subaccount.subagent_user_id agentUserId
         FROM agent_subaccounts subaccount
         WHERE subaccount.main_agent_user_id=?
           AND subaccount.status IN ('pending','active','suspended')
       ) assigned`,
      [userId, userId],
    );
    usage.requestsThisMonth = Number(requests?.requestsThisMonth || 0);
    usage.organizations = Number(organizations?.organizations || 0);
    usage.agents = Number(agents?.agents || 0);
  } else {
    const [[staff]] = await database.execute(
      `SELECT
         (SELECT COUNT(*) FROM agent_subaccounts
          WHERE main_agent_user_id=? AND status IN ('pending','active','suspended')) staff,
         (SELECT COUNT(*) FROM bookings b
          JOIN listings l ON l.id=b.listing_id
          WHERE l.agent_user_id=?) leads`,
      [userId, userId],
    );
    usage.staff = Number(staff?.staff || 0);
    usage.leads = Number(staff?.leads || 0);
  }

  return usage;
}

async function getAudienceEntitlements(database, userId, audience) {
  const [[subscription]] = await database.execute(
    `SELECT ps.id, ps.plan_key planKey, ps.plan_name planName, ps.amount,
      ps.currency, ps.billing_interval billingInterval,
      ps.grace_ends_at graceEndsAt, ps.expires_at expiresAt,
      COALESCE(ps.subscription_status,
        CASE WHEN ps.status='pending_payment' THEN 'pending'
             WHEN ps.status='failed' THEN 'expired'
             ELSE ps.status END) lifecycleStatus,
      ps.features_snapshot_json features, plan.features_json planFeatures
     FROM professional_subscriptions ps
     LEFT JOIN monetization_plans plan ON plan.plan_key=ps.plan_key
     WHERE ps.user_id=? AND ps.audience=?
       AND (
         (COALESCE(ps.subscription_status,
            CASE WHEN ps.status='pending_payment' THEN 'pending'
                 WHEN ps.status='failed' THEN 'expired'
                 ELSE ps.status END)='active'
          AND (ps.expires_at IS NULL OR ps.expires_at>UTC_TIMESTAMP()))
         OR (ps.subscription_status='grace' AND ps.grace_ends_at>UTC_TIMESTAMP())
       )
     ORDER BY ps.starts_at DESC, ps.id DESC
     LIMIT 1`,
    [userId, audience],
  );

  const isLegacyFreePlan = subscription
    && Number(subscription.amount) === 0
    && subscription.planKey !== `${audience === 'owners' ? 'owner' : 'agent'}-free-v2`;
  let plan = subscription && !isLegacyFreePlan
    ? {
      planKey: subscription.planKey,
      name: subscription.planName,
      priceAmount: Number(subscription.amount),
      currency: subscription.currency,
      billingInterval: subscription.billingInterval,
      status: subscription.lifecycleStatus,
      features: parseFeatures(subscription.features || subscription.planFeatures),
    }
    : null;

  if (!plan) {
    const planKey = audience === 'owners' ? 'owner-free-v2' : 'agent-free-v2';
    const [[freePlan]] = await database.execute(
      `SELECT plan_key planKey, name, price_amount priceAmount, currency,
        billing_interval billingInterval, features_json features
       FROM monetization_plans
       WHERE plan_key=? AND audience=?`,
      [planKey, audience],
    );
    if (!freePlan) throw configurationError(audience);
    plan = {
      ...freePlan,
      priceAmount: Number(freePlan.priceAmount),
      status: 'free',
      features: parseFeatures(freePlan.features),
    };
  }

  const { limits, featureFlags } = splitEntitlementFeatures(plan.features);
  return {
    audience,
    plan: {
      planKey: plan.planKey,
      name: plan.name,
      priceAmount: plan.priceAmount,
      currency: plan.currency,
      billingInterval: plan.billingInterval,
      status: plan.status,
      expiresAt: subscription?.expiresAt || null,
      graceEndsAt: subscription?.graceEndsAt || null,
    },
    limits,
    featureFlags,
    usage: await getEntitlementUsage(database, userId, audience),
  };
}

export async function getEntitlements(database, userId, audience = null) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) <= 0) {
    throw new Error('Choose a valid user for plan entitlements.');
  }
  if (audience && !['owners', 'agents'].includes(audience)) {
    throw new Error('Choose a supported plan entitlement audience.');
  }

  const audiences = audience
    ? [audience]
    : (await database.execute(
      `SELECT DISTINCT r.name
       FROM user_roles ur JOIN roles r ON r.id=ur.role_id
       WHERE ur.user_id=? AND r.name IN ('property_owner','agent')`,
      [Number(userId)],
    ))[0]
      .map(row => ENTITLEMENT_AUDIENCES[row.name])
      .filter(Boolean);

  const entitlements = {};
  for (const selectedAudience of audiences) {
    entitlements[selectedAudience] = await getAudienceEntitlements(
      database,
      Number(userId),
      selectedAudience,
    );
  }
  return audience
    ? entitlements[audience]
    : { userId: Number(userId), audiences: entitlements };
}

function normalizeSubscriptionEndDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed <= new Date()) {
    throw Object.assign(new Error('Choose a valid future subscription end date.'), { status: 400 });
  }
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

export async function activateSubscription(database, {
  userId,
  audience,
  action,
  planKey,
  durationMonths,
  endsAt,
}) {
  const normalizedUserId = Number(userId);
  if (!Number.isSafeInteger(normalizedUserId) || normalizedUserId < 1
    || !['owners', 'agents'].includes(audience)
    || !['activate', 'extend', 'change_plan', 'cancel'].includes(action)) {
    throw Object.assign(new Error('Choose a valid user, subscription audience, and action.'), { status: 400 });
  }

  const [[user]] = await database.execute(
    'SELECT id FROM users WHERE id=? FOR UPDATE',
    [normalizedUserId],
  );
  if (!user) throw Object.assign(new Error('The subscription user no longer exists.'), { status: 404 });

  const [[current]] = await database.execute(
    `SELECT id, plan_key planKey, plan_name planName, status,
       subscription_status lifecycleStatus, expires_at expiresAt
     FROM professional_subscriptions
     WHERE user_id=? AND audience=?
       AND (status='active' OR subscription_status IN ('active','grace'))
     ORDER BY starts_at DESC, id DESC LIMIT 1 FOR UPDATE`,
    [normalizedUserId, audience],
  );
  const before = current ? {
    id: Number(current.id),
    planKey: current.planKey,
    planName: current.planName,
    status: current.lifecycleStatus || current.status,
    expiresAt: current.expiresAt,
  } : null;

  if (action === 'cancel') {
    if (!current) throw Object.assign(new Error('There is no active subscription to cancel.'), { status: 409 });
    await database.execute(
      `UPDATE professional_subscriptions
       SET status='cancelled', subscription_status='cancelled', source='admin',
         grace_ends_at=NULL
       WHERE id=?`,
      [current.id],
    );
    return {
      before,
      after: { ...before, status: 'cancelled' },
      subscriptionId: Number(current.id),
    };
  }

  const months = durationMonths === undefined || durationMonths === null || durationMonths === ''
    ? null
    : Number(durationMonths);
  if (months !== null && (!Number.isSafeInteger(months) || months < 1 || months > 120)) {
    throw Object.assign(new Error('Subscription duration must be between 1 and 120 months.'), { status: 400 });
  }
  const normalizedEndsAt = normalizeSubscriptionEndDate(endsAt);
  if (action !== 'cancel' && months === null && !normalizedEndsAt) {
    throw Object.assign(new Error('Choose a subscription duration or custom end date.'), { status: 400 });
  }

  if (action === 'extend') {
    if (!current) throw Object.assign(new Error('There is no active subscription to extend.'), { status: 409 });
    if (months === null && !normalizedEndsAt) {
      throw Object.assign(new Error('Choose a subscription duration or custom end date.'), { status: 400 });
    }
    if (normalizedEndsAt && current.expiresAt
      && new Date(normalizedEndsAt).getTime() <= new Date(current.expiresAt).getTime()) {
      throw Object.assign(new Error('The new end date must be later than the current subscription end date.'), { status: 400 });
    }
    const [result] = await database.execute(
      `UPDATE professional_subscriptions
       SET expires_at=CASE WHEN ? IS NOT NULL THEN ?
         ELSE DATE_ADD(COALESCE(expires_at, UTC_TIMESTAMP()), INTERVAL ? MONTH) END,
         status='active', subscription_status='active', grace_ends_at=NULL, source='admin'
       WHERE id=?`,
      [normalizedEndsAt, normalizedEndsAt, months, current.id],
    );
    if (!result.affectedRows) throw Object.assign(new Error('The subscription could not be extended.'), { status: 409 });
    const [[updated]] = await database.execute(
      'SELECT expires_at expiresAt FROM professional_subscriptions WHERE id=?',
      [current.id],
    );
    return {
      before,
      after: { ...before, expiresAt: updated.expiresAt },
      subscriptionId: Number(current.id),
    };
  }

  if (!/^[A-Za-z0-9._-]{1,60}$/.test(String(planKey || ''))) {
    throw Object.assign(new Error('Choose a valid subscription plan.'), { status: 400 });
  }
  const [[plan]] = await database.execute(
    `SELECT plan_key planKey, name planName, price_amount priceAmount, currency,
      billing_interval billingInterval, features_json features
     FROM monetization_plans
     WHERE plan_key=? AND audience=? AND is_enabled=TRUE`,
    [planKey, audience],
  );
  if (!plan) throw Object.assign(new Error('The selected plan is unavailable for this user.'), { status: 404 });
  if (current) {
    await database.execute(
      `UPDATE professional_subscriptions
       SET status='expired', subscription_status='expired', grace_ends_at=NULL
       WHERE user_id=? AND audience=? AND status='active'`,
      [normalizedUserId, audience],
    );
  }
  const features = parseFeatures(plan.features);
  const expiresAt = normalizedEndsAt;
  const [created] = await database.execute(
    `INSERT INTO professional_subscriptions
     (user_id,audience,plan_key,plan_name,amount,currency,billing_interval,
      features_snapshot_json,status,subscription_status,source,starts_at,expires_at,grace_ends_at)
     VALUES (?,?,?,?,?,?,?,?,'active','active','admin',UTC_TIMESTAMP(),?,NULL)`,
    [
      normalizedUserId,
      audience,
      plan.planKey,
      plan.planName,
      plan.priceAmount,
      plan.currency,
      plan.billingInterval,
      JSON.stringify(features),
      expiresAt,
    ],
  );
  const after = {
    id: Number(created.insertId),
    planKey: plan.planKey,
    planName: plan.planName,
    status: 'active',
    expiresAt,
  };
  return { before, after, subscriptionId: after.id };
}

async function findSuggestedUpgradePlan(database, entitlement, featureKey) {
  const currentPrice = Number(entitlement.plan.priceAmount || 0);
  const [rows] = await database.execute(
    `SELECT plan_key planKey, name, price_amount priceAmount, currency,
      billing_interval billingInterval, features_json features
     FROM monetization_plans
     WHERE audience=? AND is_enabled=TRUE AND price_amount>?
     ORDER BY price_amount ASC, id ASC`,
    [entitlement.audience, currentPrice],
  );
  for (const row of rows) {
    const features = parseFeatures(row.features);
    const candidateValue = features[featureKey];
    const currentValue = entitlement.limits[featureKey];
    const improves = typeof currentValue === 'number'
      ? candidateValue === undefined || (Number.isSafeInteger(candidateValue) && candidateValue > currentValue)
      : candidateValue === true;
    if (improves) {
      return {
        planKey: row.planKey,
        name: row.name,
        priceAmount: Number(row.priceAmount),
        currency: row.currency,
        billingInterval: row.billingInterval,
      };
    }
  }
  return null;
}

export async function assertPlanLimit(
  database,
  entitlement,
  limitKey,
  currentUsage,
  requestedUsage = 1,
) {
  const limitValue = entitlement.limits[limitKey];
  if (limitValue === undefined || currentUsage + requestedUsage <= limitValue) return;
  const suggestedUpgradePlan = await findSuggestedUpgradePlan(database, entitlement, limitKey);
  throw Object.assign(new Error('Your current plan limit has been reached.'), {
    status: 403,
    code: 'PLAN_LIMIT_REACHED',
    limit: limitKey,
    currentUsage,
    limitValue,
    suggestedUpgradePlan,
  });
}

export async function assertPlanFeature(database, entitlement, featureKey, currentUsage = 0) {
  if (entitlement.featureFlags[featureKey] === true) return;
  const suggestedUpgradePlan = await findSuggestedUpgradePlan(database, entitlement, featureKey);
  throw Object.assign(new Error('This feature is not included in your current plan.'), {
    status: 403,
    code: 'PLAN_LIMIT_REACHED',
    limit: featureKey,
    currentUsage,
    limitValue: false,
    suggestedUpgradePlan,
  });
}

export function planLimitResponse(error) {
  if (error?.code !== 'PLAN_LIMIT_REACHED') return null;
  return {
    code: error.code,
    limit: error.limit,
    currentUsage: error.currentUsage,
    limitValue: error.limitValue,
    suggestedUpgradePlan: error.suggestedUpgradePlan,
  };
}

export function listingPlanVisibilitySql(alias = 'l') {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) throw new Error('Choose a valid listing SQL alias.');
  const activeStatuses = "'draft','pending_review','published','unpublished'";
  const limitFor = (audience, userExpression, freePlanKey) => {
    const activeSubscription = `ps.user_id=${userExpression} AND ps.audience='${audience}'
      AND NOT (ps.amount=0 AND ps.plan_key<>'${freePlanKey}')
      AND (
        (COALESCE(ps.subscription_status, ps.status)='active'
          AND (ps.expires_at IS NULL OR ps.expires_at>UTC_TIMESTAMP()))
        OR (ps.subscription_status='grace' AND ps.grace_ends_at>UTC_TIMESTAMP())
      )`;
    const activeExists = `SELECT 1 FROM professional_subscriptions ps
      WHERE ${activeSubscription} LIMIT 1`;
    const activeLimit = `SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(
        COALESCE(ps.features_snapshot_json, plan.features_json), '$.max_active_listings'
      )) AS UNSIGNED)
      FROM professional_subscriptions ps
      LEFT JOIN monetization_plans plan ON plan.plan_key=ps.plan_key
      WHERE ${activeSubscription}
      ORDER BY ps.starts_at DESC, ps.id DESC LIMIT 1`;
    const freeLimit = `SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(features_json, '$.max_active_listings')) AS UNSIGNED)
      FROM monetization_plans WHERE plan_key='${freePlanKey}' AND audience='${audience}'`;
    return `(CASE WHEN EXISTS (${activeExists}) THEN (${activeLimit})
      ELSE COALESCE((${freeLimit}), 0) END)`;
  };
  const ownerLimit = limitFor('owners', `${alias}.owner_user_id`, 'owner-free-v2');
  const agentLimit = limitFor('agents', `${alias}.agent_user_id`, 'agent-free-v2');
  return `(
    (
      EXISTS (SELECT 1 FROM user_roles ownerRole
        JOIN roles ownerRoleName ON ownerRoleName.id=ownerRole.role_id
        WHERE ownerRole.user_id=${alias}.owner_user_id AND ownerRoleName.name='property_owner')
      AND (
        ${ownerLimit} IS NULL
        OR (SELECT COUNT(*) FROM listings newer
            WHERE newer.owner_user_id=${alias}.owner_user_id
              AND newer.deleted_at IS NULL AND newer.status IN (${activeStatuses})
              AND (newer.created_at>${alias}.created_at
                OR (newer.created_at=${alias}.created_at AND newer.id>${alias}.id)))
           < ${ownerLimit}
      )
    )
    OR (
      NOT EXISTS (SELECT 1 FROM user_roles ownerRole
        JOIN roles ownerRoleName ON ownerRoleName.id=ownerRole.role_id
        WHERE ownerRole.user_id=${alias}.owner_user_id AND ownerRoleName.name='property_owner')
      AND EXISTS (SELECT 1 FROM user_roles agentRole
        JOIN roles agentRoleName ON agentRoleName.id=agentRole.role_id
        WHERE agentRole.user_id=${alias}.agent_user_id AND agentRoleName.name='agent')
      AND (
        ${agentLimit} IS NULL
        OR (SELECT COUNT(*) FROM listings newer
            WHERE newer.agent_user_id=${alias}.agent_user_id
              AND newer.deleted_at IS NULL AND newer.status IN (${activeStatuses})
              AND (newer.created_at>${alias}.created_at
                OR (newer.created_at=${alias}.created_at AND newer.id>${alias}.id)))
           < ${agentLimit}
      )
    )
    OR (
      NOT EXISTS (SELECT 1 FROM user_roles ownerRole
        JOIN roles ownerRoleName ON ownerRoleName.id=ownerRole.role_id
        WHERE ownerRole.user_id=${alias}.owner_user_id AND ownerRoleName.name='property_owner')
      AND NOT EXISTS (SELECT 1 FROM user_roles agentRole
        JOIN roles agentRoleName ON agentRoleName.id=agentRole.role_id
        WHERE agentRole.user_id=${alias}.agent_user_id AND agentRoleName.name='agent')
    )
  )`;
}

export function validateSubscriptionFeatures(audience, features) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return false;
  const limits = audience === 'tenants'
    ? ['saved_properties_limit', 'search_alerts_limit']
    : audience === 'owners'
      ? [
        'max_active_listings',
        'max_photos_per_listing',
        'booking_requests_per_month',
        'max_organizations',
        'max_agents_across_organizations',
        'featured_days_per_month',
      ]
      : audience === 'agents'
        ? [
          'max_active_listings',
          'max_photos_per_listing',
          'visible_leads_limit',
          'max_staff_accounts',
        ]
        : [];
  const flags = audience === 'owners'
    ? ['video_upload']
    : audience === 'agents'
      ? ['full_lead_inbox', 'bulk_upload', 'boosted_placement', 'reports']
      : [];
  return limits.every((key) => features[key] === undefined
    || (Number.isSafeInteger(features[key]) && features[key] >= 0 && features[key] <= 10000))
    && flags.every(key => features[key] === undefined || typeof features[key] === 'boolean');
}

export async function getActiveSubscription(pool, userId, audience) {
  if (!SUBSCRIPTION_AUDIENCES.includes(audience)) throw new Error('Choose a supported subscription audience.');
  const v2FreePlanKey = audience === 'owners'
    ? 'owner-free-v2'
    : audience === 'agents' ? 'agent-free-v2' : null;
  const legacyFreeExclusion = v2FreePlanKey
    ? 'AND NOT (amount=0 AND plan_key<>?)'
    : '';
  const activeParameters = v2FreePlanKey
    ? [userId, audience, v2FreePlanKey]
    : [userId, audience];
  const configuredGraceDays = Number.parseInt(process.env.SUBSCRIPTION_GRACE_DAYS || '3', 10);
  const graceDays = Number.isInteger(configuredGraceDays) ? Math.min(30, Math.max(1, configuredGraceDays)) : 3;
  await pool.execute(
    `UPDATE professional_subscriptions
     SET status='active', subscription_status='grace',
       grace_ends_at=DATE_ADD(expires_at, INTERVAL ? DAY)
     WHERE user_id=? AND audience=?
       ${legacyFreeExclusion}
       AND amount>0
       AND COALESCE(subscription_status,status)='active'
       AND expires_at IS NOT NULL AND expires_at<=UTC_TIMESTAMP()`,
    [graceDays, ...activeParameters]
  );
  await pool.execute(
    `UPDATE professional_subscriptions
     SET status='expired', subscription_status='expired'
     WHERE user_id=? AND audience=?
       ${legacyFreeExclusion}
       AND subscription_status='grace'
       AND grace_ends_at IS NOT NULL AND grace_ends_at<=UTC_TIMESTAMP()`,
    activeParameters
  );

  let [[subscription]] = await pool.execute(
    `SELECT id, plan_key planKey, plan_name planName, amount, currency,
      billing_interval billingInterval,
      COALESCE(subscription_status,status) status, starts_at startsAt, expires_at expiresAt,
      grace_ends_at graceEndsAt, features_snapshot_json features
     FROM professional_subscriptions
     WHERE user_id=? AND audience=?
       ${legacyFreeExclusion}
       AND (
         (COALESCE(subscription_status,status)='active'
           AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP()))
         OR (subscription_status='grace' AND grace_ends_at>UTC_TIMESTAMP())
       )
     ORDER BY starts_at DESC, id DESC LIMIT 1`,
    activeParameters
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
        billing_interval billingInterval,
        COALESCE(subscription_status,status) status, starts_at startsAt, expires_at expiresAt,
        grace_ends_at graceEndsAt, features_snapshot_json features
       FROM professional_subscriptions
       WHERE user_id=? AND audience=?
         ${legacyFreeExclusion}
         AND (
           (COALESCE(subscription_status,status)='active'
             AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP()))
           OR (subscription_status='grace' AND grace_ends_at>UTC_TIMESTAMP())
         )
       ORDER BY starts_at DESC, id DESC LIMIT 1 FOR UPDATE`,
      activeParameters
    );
    if (!subscription) {
      if (v2FreePlanKey) {
        await connection.execute(
          `UPDATE professional_subscriptions
           SET status='expired', subscription_status='expired', grace_ends_at=NULL
           WHERE user_id=? AND audience=? AND amount=0 AND plan_key<>?
             AND COALESCE(subscription_status,status)='active'`,
          [userId, audience, v2FreePlanKey],
        );
      }
      const [[freePlan]] = await connection.execute(
        `SELECT plan_key planKey, name, price_amount amount, currency,
          billing_interval billingInterval, features_json features
         FROM monetization_plans
         WHERE audience=? AND price_amount=0
           AND (is_enabled=TRUE OR plan_key=?)
         ORDER BY (plan_key=?) DESC, id
         LIMIT 1`,
        [audience, v2FreePlanKey, v2FreePlanKey]
      );
      if (freePlan) {
        const features = parseFeatures(freePlan.features);
        const [result] = await connection.execute(
          `INSERT INTO professional_subscriptions
           (user_id, audience, plan_key, plan_name, amount, currency, billing_interval,
            status, subscription_status, source, starts_at, features_snapshot_json)
           VALUES (?, ?, ?, ?, 0, ?, ?, 'active', 'active', 'trial', UTC_TIMESTAMP(), ?)`,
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
       WHERE user_id=? AND audience=?
         AND (
           (COALESCE(subscription_status,status)='active'
             AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP()))
           OR (subscription_status='grace' AND grace_ends_at>UTC_TIMESTAMP())
         )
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
          status, subscription_status, source, features_snapshot_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'pending', 'payment', ?)`,
      [userId, audience, plan.planKey, plan.name, amount, plan.currency, plan.billingInterval, JSON.stringify(features)]
    );
    subscriptionId = subscriptionResult.insertId;
    orderId = `SN${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    await connection.execute(
      `INSERT INTO payments
       (purpose, subscription_id, provider, payment_method, provider_payment_id,
        payment_reference, amount, currency, status)
       VALUES ('subscription', ?, 'selcom', ?, ?, ?, ?, 'TZS', 'pending')`,
      [subscriptionId, method, orderId, orderId, amount]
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
        `UPDATE professional_subscriptions
         SET status='failed', subscription_status='expired', grace_ends_at=NULL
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
