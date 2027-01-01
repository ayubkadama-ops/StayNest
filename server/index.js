import 'dotenv/config';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import session from 'express-session';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { generateSecret, generateURI, verify } from 'otplib';
import { pool, assertDatabaseConnection } from './db.js';
import { isCloudinaryConfigured, isCloudinaryDeliveryConfigured } from './cloudinary.js';
import { persistProfileImageUrl } from './profile-media.js';
import { MySqlSessionStore, ensureSessionTable } from './session-store.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { MAX_IMAGE_UPLOAD_BYTES, readPrivateDocument, storeAgentProfileImage, storeListingImage, storeListingVideo, storeOrganizationProfileImage, storePrivateDocument, storeUserProfileImage, validateUpload } from './storage.js';
import { calculateBooking, calculateRentalBooking, calculateStayBooking, validateBookingGuestCount, hasAgentPermission, hasRole, isActiveSubAgent, validateListingJourney, validateListingOccupancy, validateOptionalListingCoordinates, validateVenueBooking, loginLockoutForFailureCount, withPublicListingCoordinates, ipMatchesNetwork, isValidIpNetwork, OWNER_BUSINESS_DOCUMENT_TYPES, canEnableOwnerDirectPublishing, canOwnerPublishDirectly, isPropertyVerificationPublishable } from './rules.js';
import { boundedPage, isValidDate, nonEmptyString, positiveId, registrationDetails } from './validation.js';
import { geocodeAddress } from './geocoding.js';
import { notifyUser, queueEmail, verifyUnsubscribeToken, startNotificationWorker } from './notifications.js';
import { canPlaceBooking } from './booking-access.js';
import { isBookingKindAllowed } from './booking-policy.js';
import { startNotificationScheduler } from './notification-scheduler.js';
import { getGa4Analytics } from './google-analytics.js';
import { OAuth2Client } from 'google-auth-library';
import { googleMobileRedirectUri, isValidGoogleMobileRedirectUri, verifyGoogleIdToken } from './google-oauth.js';
import { professionalApprovalFailure, requiresProfessionalApprovalForUser } from './professional-approval.js';
import { canSelectActiveRole, resolveActiveRole } from './active-role.js';
import { createProfessionalDirectoryPlan } from './professional-directory.js';
import { ADMIN_ACCESS_FEATURES, canAccessAdminFeature } from './admin-access.js';
import { applySchemaMigrations } from './schema-migrations.js';
import { buildDiscoveryPaginationSql, createDiscoveryPlan, groupedDiscoveryPredicate } from './discovery.js';
import { buildListingRanking, createSearchIntent, scoreProfessional } from './home-recommendations.js';
import { startRecommendationSearchQueueWorker } from './recommendation-search-queue.js';
import {
  buildLocationLandingPages,
  buildRobotsTxt,
  buildSitemapXml,
  listingCanonicalPath,
  renderCanonicalPageHtml,
  renderListingSeoHtml,
  renderLocationIndexPage,
  renderLocationLandingPage
} from './seo.js';
import { createAgentEcosystemRouter } from './agent-ecosystem-router.js';
import { canAssignRole, hasListingRolePermission, isSupportedRole } from './role-matrix.js';
import { assignUserRoles, ensureRoleCatalogEntry } from './user-role-assignment.js';
import { normalizeListingCategoryDetails, validateAdvertisingAuthorization } from './listing-category-details.js';
import { validateIdentityDocuments } from './identity-verification.js';
import { securityHeaders } from './security-headers.js';
import { resolveLegacyAiRoute } from './legacy-ai-route.js';
import { isAllowedCorsOrigin } from './cors-origin.js';
import { sessionCookieOptions } from './session-cookie.js';
import { purgeUserAccount } from './admin-user-purge.js';
import { createMarketplaceListingSearch } from './marketplace-search.js';
import { createPaymentWebhookHandler } from './payment-webhook.js';
import { recordOfflineBookingPayment } from './offline-booking-payment.js';
import {
  createSecurityAlertService,
  hashClientDeviceId,
  SUPPORTED_SECURITY_ALERT_TYPES,
  verifyUptimeSignature,
} from './security-alerts.js';
import {
  beginSelcomCheckout,
  getSelcomConfig,
  getSelcomOrderStatus,
  isSelcomConfigured,
  normalizeSelcomPaymentStatus,
  normalizeTanzaniaPhone,
  verifySelcomCallback
} from './selcom.js';
import {
  assertPlanFeature,
  assertPlanLimit,
  activateSubscription,
  createSubscriptionCheckout,
  getActiveSubscription,
  getEntitlements,
  listingPlanVisibilitySql,
  planLimitResponse,
  getSubscriptionCatalog,
  getPublicSubscriptionPlans,
  validateSubscriptionFeatures
} from './subscriptions.js';
import {
  nextPropertyVerificationCheck,
  resetPropertyLocationChecks,
  resolvePropertyVerificationStatus,
  validatePropertyVerificationDecision
} from './property-verification.js';
import {
  canEditReview,
  canReplyToAgentReview,
  isReviewBookingEligible,
  validateReviewReply,
  validateReviewSubmission
} from './review-rules.js';

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || !process.env.APP_ENCRYPTION_KEY || process.env.APP_ENCRYPTION_KEY.length < 16) {
  throw new Error('SESSION_SECRET and APP_ENCRYPTION_KEY must be configured');
}

const app = express();
let securityAlerts;
app.disable('x-powered-by');
const DEFAULT_PROFILE_AVATAR = '/assets/default-avatar.svg';
const SESSION_IDLE_TIMEOUT = 1000 * 60 * 60 * 8;
const SESSION_ABSOLUTE_TIMEOUT = 1000 * 60 * 60 * 24 * 30;
const trustProxy = process.env.TRUST_PROXY === 'true' || process.env.NODE_ENV === 'production';
const defaultProductionOrigin = process.env.NODE_ENV === 'production'
  ? 'https://staynest-np7j.onrender.com'
  : '';
const defaultDjangoAdminUrl = 'https://staynest-django-admin.onrender.com';
const configuredDjangoAdminUrl = String(process.env.DJANGO_ADMIN_URL || '').trim();
const pointsToLocalAdmin = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredDjangoAdminUrl);
const djangoAdminUrl = process.env.NODE_ENV === 'production' && pointsToLocalAdmin
  ? defaultDjangoAdminUrl
  : String(configuredDjangoAdminUrl || defaultDjangoAdminUrl).replace(/\/$/, '');
const configuredOrigins = new Set(
  [defaultProductionOrigin, process.env.APP_ORIGIN, ...(process.env.CORS_ORIGINS || '').split(',')]
    .map(origin => typeof origin === 'string' ? origin.trim().replace(/\/$/, '') : '')
    .filter(Boolean)
);
app.set('trust proxy', trustProxy ? 1 : false);
app.use((req, res, next) => {
  const requestId = req.get('x-request-id')?.match(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  )?.[0] || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);
  next();
});
function routeTemplateForRequest(req) {
  const route = typeof req.route?.path === 'string' ? req.route.path : '';
  const template = `${req.baseUrl || ''}${route}`;
  return /^[A-Za-z0-9_./:{}-]{1,190}$/.test(template) ? template : null;
}
function cookieValue(req, name) {
  const cookies = req.get('cookie') || '';
  for (const cookie of cookies.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}
function recordSecurityAlertSafely(type, source, req, routeTemplate = routeTemplateForRequest(req)) {
  if (!securityAlerts) return;
  void securityAlerts.record({
    type,
    source,
    routeTemplate,
    requestId: req?.requestId,
  }).catch(error => console.error(JSON.stringify({
    level: 'error',
    event: 'security_alert_write_failed',
    requestId: req?.requestId || null,
    errorType: error?.name || 'Error',
  })));
}
async function registerAuthenticatedDevice(userId, deviceHash, req, routeTemplate) {
  if (!Buffer.isBuffer(deviceHash) || deviceHash.length !== 32) return;
  const [[registeredDevice]] = await pool.execute(
    'SELECT id FROM security_devices WHERE user_id=? AND device_hash=? LIMIT 1',
    [userId, deviceHash],
  );
  await pool.execute(
    `INSERT INTO security_devices (user_id,device_hash) VALUES (?,?)
     ON DUPLICATE KEY UPDATE last_seen_at=UTC_TIMESTAMP()`,
    [userId, deviceHash],
  );
  if (registeredDevice) return;
  recordSecurityAlertSafely('new_device_login', 'auth', req, routeTemplate);
  void notifyUser(userId, {
    type: 'security_new_device',
    title: 'New sign-in to your Makazi Go account',
    body: 'A new device signed in to your account. If this was not you, secure your account and contact support.',
    data: { event: 'new_device_sign_in' },
    channels: ['email', 'push'],
    dedupeKey: `account-security:new-device:${userId}:${deviceHash.toString('hex')}`,
  }).catch(() => console.error(JSON.stringify({
    level: 'error',
    event: 'new_device_notification_failed',
    requestId: req?.requestId || null,
  })));
}
function rateLimitResponse(source) {
  return (req, res, _next, options) => {
    recordSecurityAlertSafely('suspicious_rate', source, req);
    res.status(options.statusCode).json({
      error: 'Too many requests. Try again later.',
      requestId: req.requestId,
    });
  };
}
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  next();
});
app.use((req, res, next) => {
  const requestOrigin = req.get('origin');
  const allowed = requestOrigin && isAllowedCorsOrigin(requestOrigin, configuredOrigins);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, X-Request-ID');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') return allowed ? res.status(204).end() : res.status(403).json({ error: 'Origin is not allowed' });
  next();
});
app.use('/media', express.static(path.resolve(process.cwd(), 'storage', 'media'), {
  fallthrough: true,
  index: false,
  maxAge: '1y',
  immutable: true
}));
app.use('/vendor', express.static(path.resolve(process.cwd(), 'node_modules', 'leaflet', 'dist'), {
  fallthrough: false,
  index: false,
  maxAge: '1d'
}));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES, files: 10 },
  fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.mimetype))
});
const listingMediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 40 },
  fileFilter: (_req, file, cb) => cb(null,
    ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm'].includes(file.mimetype))
});
const agentListingUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 31 },
  fileFilter: (_req, file, cb) => cb(null, file.fieldname === 'document'
    ? ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype)
    : ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm'].includes(file.mimetype))
});
const identityDocumentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 3 },
  fileFilter: (_req, file, cb) => cb(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype))
}).fields([
  { name: 'document', maxCount: 1 },
  { name: 'backDocument', maxCount: 1 },
  { name: 'selfie', maxCount: 1 }
]);
const businessDocumentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: OWNER_BUSINESS_DOCUMENT_TYPES.length },
  fileFilter: (_req, file, cb) => cb(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype))
}).fields(OWNER_BUSINESS_DOCUMENT_TYPES.map(name => ({ name, maxCount: 1 })));
const sessionStore = new MySqlSessionStore();
const googleOAuthEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const googleOAuthClient = new OAuth2Client();
const googleCallbackUrl = process.env.GOOGLE_CALLBACK_URL
  || (process.env.NODE_ENV === 'production' ? `${process.env.APP_ORIGIN || 'https://staynest-np7j.onrender.com'}/api/auth/google/callback` : 'http://localhost:3000/api/auth/google/callback');
const approvalContact = {
  email: 'cleysir54@gmail.com',
  whatsapp: '255794442907',
  displayPhone: '0794 442 907'
};
const professionalRoles = ['agent', 'property_owner', 'agency', 'developer'];
async function createGoogleAuthHandoff(database, profile, userId = null) {
  const code = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(code).digest();
  await database.execute('DELETE FROM google_auth_handoffs WHERE expires_at<=UTC_TIMESTAMP()');
  await database.execute(
    `INSERT INTO google_auth_handoffs
     (token_hash,google_id,email,first_name,last_name,avatar_url,user_id,expires_at)
     VALUES (?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))`,
    [tokenHash, profile.googleId, profile.email, profile.firstName, profile.lastName, profile.avatarUrl, userId]
  );
  return code;
}
const PASSWORD_RESET_TTL_MINUTES = 30;
const EMAIL_VERIFICATION_TTL_HOURS = 24;
let runtimeConfig = {
  siteName: 'Makazi Go',
  siteLogoUrl: '',
  contactEmail: 'cleysir54@gmail.com',
  contactPhone: '0794 442 907',
  timezone: 'Africa/Dar_es_Salaam',
  maintenanceMode: false,
  maintenanceMessage: 'Makazi Go is being updated. Please check back shortly.'
};
const adminSettingKeys = {
  site_name: 'siteName',
  site_logo_url: 'siteLogoUrl',
  contact_email: 'contactEmail',
  contact_phone: 'contactPhone',
  social_facebook_url: 'socialFacebookUrl',
  social_instagram_url: 'socialInstagramUrl',
  social_linkedin_url: 'socialLinkedinUrl',
  social_tiktok_url: 'socialTiktokUrl',
  social_whatsapp_url: 'socialWhatsappUrl',
  social_youtube_url: 'socialYoutubeUrl',
  timezone: 'timezone',
  maintenance_mode: 'maintenanceMode',
  maintenance_message: 'maintenanceMessage'
};
async function loadRuntimeConfig() {
  try {
    const [rows] = await pool.query('SELECT setting_key, setting_value FROM app_settings');
    for (const row of rows) {
      const key = adminSettingKeys[row.setting_key];
      if (!key) continue;
      runtimeConfig[key] = row.setting_key === 'maintenance_mode'
        ? row.setting_value !== '0'
        : row.setting_value;
    }
  } catch (error) {
    console.warn('Runtime settings unavailable; using defaults:', error.code || error.message);
  }
}
async function ensureSchemaMigrations() {
  await applySchemaMigrations(pool);
}
async function ensureListingPricePrecision() {
  const priceColumns = ['nightly_price', 'monthly_price', 'yearly_price'];
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE, DATA_TYPE, NUMERIC_PRECISION, NUMERIC_SCALE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='listings'
       AND COLUMN_NAME IN ('nightly_price', 'monthly_price', 'yearly_price')`
  );
  for (const name of priceColumns) {
    const column = columns.find(item => item.COLUMN_NAME === name);
    if (!column) throw new Error(`Required listing price column is missing: ${name}`);
    if (String(column.DATA_TYPE).toLowerCase() === 'decimal'
      && Number(column.NUMERIC_PRECISION) >= 12
      && Number(column.NUMERIC_SCALE) >= 2) continue;
    await pool.query(`ALTER TABLE listings MODIFY COLUMN \`${name}\` DECIMAL(12,2) NULL`);
    console.warn(JSON.stringify({
      level: 'warn',
      event: 'listing_price_schema_repaired',
      column: name,
      previousType: column.COLUMN_TYPE
    }));
  }
}
async function ensureListingAmenityIdPrecision() {
  const [columns] = await pool.query(
    `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, DATA_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA=DATABASE()
       AND ((TABLE_NAME='listing_amenities' AND COLUMN_NAME='id')
         OR (TABLE_NAME='listing_amenity_map' AND COLUMN_NAME='amenity_id'))`
  );
  const amenityId = columns.find(column => column.TABLE_NAME === 'listing_amenities' && column.COLUMN_NAME === 'id');
  const mapAmenityId = columns.find(column => column.TABLE_NAME === 'listing_amenity_map' && column.COLUMN_NAME === 'amenity_id');
  if (!amenityId || !mapAmenityId) throw new Error('Required listing amenity ID columns are missing');
  const isUnsignedInt = column => String(column.DATA_TYPE).toLowerCase() === 'int' && /unsigned/i.test(column.COLUMN_TYPE);
  if (isUnsignedInt(amenityId) && isUnsignedInt(mapAmenityId)) return;

  const [constraints] = await pool.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='listing_amenity_map'
       AND COLUMN_NAME='amenity_id' AND REFERENCED_TABLE_NAME='listing_amenities'`
  );
  for (const { CONSTRAINT_NAME: name } of constraints) {
    const safeName = String(name).replaceAll('`', '``');
    await pool.query(`ALTER TABLE listing_amenity_map DROP FOREIGN KEY \`${safeName}\``);
  }
  await pool.query('ALTER TABLE listing_amenities MODIFY COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT');
  await pool.query('ALTER TABLE listing_amenity_map MODIFY COLUMN amenity_id INT UNSIGNED NOT NULL');
  for (const { CONSTRAINT_NAME: name } of constraints) {
    const safeName = String(name).replaceAll('`', '``');
    await pool.query(`ALTER TABLE listing_amenity_map ADD CONSTRAINT \`${safeName}\` FOREIGN KEY (amenity_id) REFERENCES listing_amenities(id)`);
  }
  console.warn(JSON.stringify({
    level: 'warn',
    event: 'listing_amenity_id_schema_repaired',
    previousAmenityIdType: amenityId.COLUMN_TYPE,
    previousMappingIdType: mapAmenityId.COLUMN_TYPE
  }));
}
async function ensureOperationalTables() {
  await pool.execute(`CREATE TABLE IF NOT EXISTS request_idempotency (
    user_id BIGINT UNSIGNED NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    response_json JSON NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, idempotency_key),
    CONSTRAINT fk_idempotency_user_runtime FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_idempotency_created_runtime (created_at)
  ) ENGINE=InnoDB`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_user_id BIGINT UNSIGNED NOT NULL,
    blocked_user_id BIGINT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (blocker_user_id, blocked_user_id),
    CONSTRAINT fk_runtime_blocker_user FOREIGN KEY (blocker_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_runtime_blocked_user FOREIGN KEY (blocked_user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS user_reports (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reporter_user_id BIGINT UNSIGNED NOT NULL,
    reported_user_id BIGINT UNSIGNED NULL,
    entity_type VARCHAR(40) NOT NULL,
    entity_id BIGINT UNSIGNED NULL,
    reason VARCHAR(120) NOT NULL,
    details VARCHAR(1000) NULL,
    status ENUM('open','reviewing','resolved','dismissed') NOT NULL DEFAULT 'open',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_runtime_reporter_user FOREIGN KEY (reporter_user_id) REFERENCES users(id),
    CONSTRAINT fk_runtime_reported_user FOREIGN KEY (reported_user_id) REFERENCES users(id),
    INDEX idx_runtime_reports_queue (status, created_at),
    INDEX idx_runtime_reports_entity (entity_type, entity_id)
  ) ENGINE=InnoDB`);
}
async function isFeatureEnabled(featureKey) {
  try {
    const [[feature]] = await pool.query('SELECT enabled FROM feature_flags WHERE feature_key=?', [featureKey]);
    return feature ? Boolean(feature.enabled) : true;
  } catch (error) {
    console.warn('Feature flags unavailable; allowing the requested operation:', error.code || error.message);
    return true;
  }
}
const strongPassword = password => typeof password === 'string'
  && password.length >= 12
  && password.length <= 200
  && [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(pattern => pattern.test(password)).length >= 3;
const normalizeProfileName = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 80);
const normalizeProfileBio = value => String(value || '').replace(/\r\n?/g, '\n').split('\n').map(line => line.replace(/[\t ]+/g, ' ').trim()).join('\n').trim().slice(0, 5000);
const hashResetToken = token => crypto.createHash('sha256').update(token).digest();
const publicAppUrl = () => String(process.env.PUBLIC_APP_URL || process.env.APP_ORIGIN || 'https://staynest-np7j.onrender.com').replace(/\/$/, '');
async function sendEmailVerification(userId, email, requestedIp) {
  if (!email) return false;
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.execute('UPDATE email_verification_tokens SET used_at=COALESCE(used_at, UTC_TIMESTAMP()) WHERE user_id=? AND used_at IS NULL', [userId]);
  await pool.execute(
    'INSERT INTO email_verification_tokens (user_id, token_hash, expires_at, requested_ip) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR), ?)',
    [userId, hashResetToken(token), EMAIL_VERIFICATION_TTL_HOURS, requestedIp]
  );
  await pool.execute(
    `UPDATE notification_delivery_jobs SET status='skipped',last_error='Superseded by a newer verification link'
     WHERE user_id=? AND type='account_email_verification' AND channel='email' AND status='queued'`,
    [userId]
  );
  const actionUrl = `${publicAppUrl()}/index.html?verifyEmail=${encodeURIComponent(token)}`;
  return queueEmail({
    userId,
    to: email,
    type: 'account_email_verification',
    subject: 'Verify your Makazi Go email',
    text: `Welcome to Makazi Go. Confirm your email address to finish setting up your account. This verification link expires in ${EMAIL_VERIFICATION_TTL_HOURS} hours.`,
    actionUrl,
    actionLabel: 'Verify email address'
  });
}

app.use(helmet(securityHeaders));
async function reconcileSelcomPayment(orderId) {
  const config = getSelcomConfig();
  const [[payment]] = await pool.execute(
    `SELECT p.id, p.booking_id bookingId, p.subscription_id subscriptionId,
      p.purpose, p.status, p.amount, p.currency, p.provider_reference providerReference,
      b.guest_user_id guestId, b.status bookingStatus, b.booking_kind bookingKind, b.payment_status bookingPaymentStatus,
      ps.user_id subscriptionUserId, ps.audience subscriptionAudience,
      ps.billing_interval billingInterval
     FROM payments p
     LEFT JOIN bookings b ON b.id=p.booking_id
     LEFT JOIN professional_subscriptions ps ON ps.id=p.subscription_id
     WHERE p.provider='selcom' AND p.provider_payment_id=?`,
    [orderId]
  );
  if (!payment) throw Object.assign(new Error('Selcom payment was not found.'), { status: 404 });

  const providerOrder = await getSelcomOrderStatus({ orderId, config });
  if (!providerOrder.order_id || String(providerOrder.order_id) !== orderId) {
    throw new Error('Selcom returned a different order than the requested payment.');
  }
  const status = normalizeSelcomPaymentStatus(providerOrder.payment_status);
  if (!status) throw new Error('Selcom returned an unsupported payment status.');
  if (providerOrder.currency && String(providerOrder.currency).toUpperCase() !== payment.currency) {
    throw new Error('Selcom payment currency does not match the stored order.');
  }
  if (status === 'succeeded') {
    const confirmedAmount = Number(providerOrder.amount);
    if (!Number.isFinite(confirmedAmount)
      || Math.round(confirmedAmount * 100) !== Math.round(Number(payment.amount) * 100)) {
      throw new Error('Selcom payment amount does not match the stored order.');
    }
  }

  const connection = await pool.getConnection();
  let notification = null;
  try {
    await connection.beginTransaction();
    if (payment.purpose === 'subscription' && payment.subscriptionUserId) {
      await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [payment.subscriptionUserId]);
    }
    const [[lockedPayment]] = await connection.execute(
      `SELECT p.id, p.booking_id bookingId, p.subscription_id subscriptionId, p.purpose,
        p.status, p.amount, p.currency, b.guest_user_id guestId, b.status bookingStatus,
        b.payment_status bookingPaymentStatus, ps.user_id subscriptionUserId,
        ps.audience subscriptionAudience, ps.billing_interval billingInterval
       FROM payments p
       LEFT JOIN bookings b ON b.id=p.booking_id
       LEFT JOIN professional_subscriptions ps ON ps.id=p.subscription_id
       WHERE p.id=? FOR UPDATE`,
      [payment.id]
    );
    if (!lockedPayment) throw new Error('Selcom payment record disappeared during reconciliation.');
    if (lockedPayment.status !== 'pending') {
      await connection.commit();
      return {
        status: lockedPayment.status,
        bookingStatus: lockedPayment.bookingStatus || null,
        paymentStatus: lockedPayment.bookingPaymentStatus || lockedPayment.status
      };
    }

    if (status === 'succeeded') {
      await connection.execute(
        'UPDATE payments SET status="succeeded", provider_reference=?, paid_at=UTC_TIMESTAMP() WHERE id=? AND status="pending"',
        [providerOrder.reference || null, lockedPayment.id]
      );
      if (lockedPayment.purpose === 'booking' && lockedPayment.bookingId) {
        await connection.execute(
          `UPDATE bookings
           SET payment_status="paid",
             status=IF(status="payment_pending", "confirmed", status),
             confirmed_at=COALESCE(confirmed_at, UTC_TIMESTAMP())
           WHERE id=? AND status IN ("payment_pending","confirmed")
             AND payment_status IN ("unpaid","failed")`,
          [lockedPayment.bookingId]
        );
        notification = {
          userId: lockedPayment.guestId,
          bookingId: Number(lockedPayment.bookingId),
          type: 'payment_completed',
          title: 'Payment complete',
          body: `Your booking payment of ${lockedPayment.currency} ${Number(lockedPayment.amount).toLocaleString()} was completed. Order reference: ${orderId}.`,
          amount: Number(lockedPayment.amount),
          currency: lockedPayment.currency,
          status: 'succeeded'
        };
      } else if (lockedPayment.purpose === 'subscription' && lockedPayment.subscriptionId) {
        await connection.execute(
          `UPDATE professional_subscriptions
           SET status='expired', subscription_status='expired', grace_ends_at=NULL
           WHERE user_id=? AND audience=? AND status='active' AND id<>?`,
          [lockedPayment.subscriptionUserId, lockedPayment.subscriptionAudience, lockedPayment.subscriptionId]
        );
        const intervalSql = lockedPayment.billingInterval === 'monthly'
          ? 'DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 MONTH)'
          : lockedPayment.billingInterval === 'yearly'
            ? 'DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 YEAR)'
            : 'NULL';
        await connection.execute(
          `UPDATE professional_subscriptions
           SET status="active", subscription_status='active', source='payment',
             starts_at=UTC_TIMESTAMP(), expires_at=${intervalSql}, grace_ends_at=NULL
           WHERE id=? AND status="pending_payment"`,
          [lockedPayment.subscriptionId]
        );
        notification = {
          userId: lockedPayment.subscriptionUserId,
          subscriptionId: Number(lockedPayment.subscriptionId),
          type: 'subscription_activated',
          title: 'Subscription activated',
          body: `Your ${lockedPayment.billingInterval} subscription payment of ${lockedPayment.currency} ${Number(lockedPayment.amount).toLocaleString()} was received. Your plan is now active.`,
          amount: Number(lockedPayment.amount),
          currency: lockedPayment.currency,
          status: 'succeeded'
        };
      }
    } else if (status === 'failed') {
      await connection.execute(
        'UPDATE payments SET status="failed", provider_reference=? WHERE id=? AND status="pending"',
        [providerOrder.reference || null, lockedPayment.id]
      );
      if (lockedPayment.purpose === 'booking' && lockedPayment.bookingId) {
        await connection.execute(
          `UPDATE bookings SET payment_status="failed"
           WHERE id=? AND status IN ("payment_pending","confirmed") AND payment_status<>"paid"`,
          [lockedPayment.bookingId]
        );
        notification = {
          userId: lockedPayment.guestId,
          bookingId: Number(lockedPayment.bookingId),
          type: 'payment_failed',
          title: 'Payment not completed',
          body: `Your booking payment of ${lockedPayment.currency} ${Number(lockedPayment.amount).toLocaleString()} was not completed. Your booking remains approved; open it to retry.`,
          amount: Number(lockedPayment.amount),
          currency: lockedPayment.currency,
          status: 'failed'
        };
      } else if (lockedPayment.purpose === 'subscription' && lockedPayment.subscriptionId) {
        await connection.execute(
          `UPDATE professional_subscriptions
           SET status="failed", subscription_status='expired', grace_ends_at=NULL
           WHERE id=? AND status="pending_payment"`,
          [lockedPayment.subscriptionId]
        );
        notification = {
          userId: lockedPayment.subscriptionUserId,
          subscriptionId: Number(lockedPayment.subscriptionId),
          type: 'payment_failed',
          title: 'Subscription payment not completed',
          body: `Your ${lockedPayment.billingInterval} subscription payment of ${lockedPayment.currency} ${Number(lockedPayment.amount).toLocaleString()} was not completed. Review your plan and try again.`,
          amount: Number(lockedPayment.amount),
          currency: lockedPayment.currency,
          status: 'failed'
        };
      }
    }
    await connection.commit();
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    throw error;
  } finally {
    connection.release();
  }

  if (notification?.userId) {
    void notifyUser(notification.userId, {
      type: notification.type,
      title: notification.title,
      body: notification.body,
      data: {
        ...(notification.bookingId ? { bookingId: notification.bookingId } : {}),
        ...(notification.subscriptionId ? { subscriptionId: Number(notification.subscriptionId) } : {}),
        orderId,
        status: notification.status,
        amount: notification.amount,
        currency: notification.currency
      }
    }).catch(error => console.error('Selcom payment notification failed:', error.message));
  }
  return {
    status,
    bookingStatus: status === 'succeeded' && payment.bookingId ? 'confirmed' : payment.bookingStatus || null,
    paymentStatus: status === 'succeeded' && payment.bookingId ? 'paid' : status
  };
}

app.post('/api/payments/selcom/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res, next) => {
  try {
    const config = getSelcomConfig();
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Invalid Selcom callback payload' });
    let payload;
    try {
      payload = JSON.parse(req.body.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid Selcom callback payload' });
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || typeof payload.order_id !== 'string' || !payload.order_id) {
      return res.status(400).json({ error: 'Invalid Selcom callback payload' });
    }
    if (!verifySelcomCallback(req.headers, payload, config.apiKey, config.apiSecret)) {
      return res.status(401).json({ error: 'Invalid Selcom callback signature' });
    }
    await reconcileSelcomPayment(payload.order_id);
    res.status(204).end();
  } catch (error) {
    void notifyAdministrators({
      type: 'payment_webhook_failed',
      title: 'URGENT: Selcom payment webhook processing failed',
      body: `Selcom webhook processing failed. Review server logs and provider reconciliation. Error: ${String(error.message || 'unknown error').slice(0, 300)}`,
      data: { provider: 'selcom' },
      channels: ['email', 'in_app']
    }).catch(notificationError => console.error('Payment webhook failure alert could not be queued:', notificationError.message));
    next(error);
  }
});
app.post(
  '/api/payments/webhook',
  express.raw({ type: 'application/json', limit: '256kb' }),
  createPaymentWebhookHandler({
    pool,
    notifyUser,
    notifyAdmins: notifyAdministrators,
    secret: () => process.env.PAYMENT_WEBHOOK_SECRET,
  }),
);
app.use(express.json({
  limit: '100kb',
  verify: (req, _res, buffer) => { req.rawBody = Buffer.from(buffer); },
}));
app.use(express.urlencoded({ extended: false, limit: '1kb' }));
app.use(session({
  name: 'staynest.sid',
  secret: process.env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  proxy: trustProxy,
  rolling: true,
  cookie: sessionCookieOptions(process.env.NODE_ENV, SESSION_IDLE_TIMEOUT)
}));
app.use((req, res, next) => {
  const now = Date.now();
  const sessionData = req.session;
  const createdAt = Number(sessionData.createdAt || now);
  const lastActivityAt = Number(sessionData.lastActivityAt || now);
  if (now - lastActivityAt > SESSION_IDLE_TIMEOUT || now - createdAt > SESSION_ABSOLUTE_TIMEOUT) {
    return req.session.destroy(error => {
      if (error) return next(error);
      res.clearCookie('staynest.sid');
      next();
    });
  }
  sessionData.createdAt = createdAt;
  sessionData.lastActivityAt = now;
  req.session.cookie.maxAge = SESSION_IDLE_TIMEOUT;
  next();
});
app.use(async (req, res, next) => {
  if (!runtimeConfig.maintenanceMode || req.path.startsWith('/api/auth') || req.path === '/api/health' || req.path === '/api/ready' || req.path.startsWith('/api/admin') || req.path === '/admin/') return next();
  if (req.session.user?.roles?.includes('administrator')) return next();
  if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) {
    const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
    const siteName = escapeHtml(runtimeConfig.siteName);
    const message = escapeHtml(runtimeConfig.maintenanceMessage);
    return res.status(503).type('html').send(`<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>${siteName} is temporarily unavailable</title>
          <style>
            body{box-sizing:border-box;min-height:100vh;margin:0;padding:24px;display:grid;place-items:center;background:#f3f7f4;color:#173222;font:16px/1.6 system-ui,sans-serif}
            main{box-sizing:border-box;width:min(100%,520px);padding:32px;border:1px solid #dce8df;border-radius:20px;background:#fff;box-shadow:0 12px 40px #17322212}
            h1{margin:0 0 12px;font-size:clamp(24px,6vw,32px);line-height:1.2}
            p{margin:0;color:#53665b;white-space:pre-wrap}
          </style>
        </head>
        <body><main><h1>${siteName} is temporarily unavailable</h1><p>${message}</p></main></body>
      </html>`);
  }
  if (req.path.startsWith('/api/')) return res.status(503).json({ error: runtimeConfig.maintenanceMessage, maintenance: true });
  next();
});
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skip: req => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('auth'),
}));
const signupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('auth'),
});

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'staynest-api' }));
const analyticsEventLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.post('/api/analytics/events', analyticsEventLimiter, async (req, res, next) => {
  try {
    const eventName = String(req.body?.eventName || '');
    const allowedEvents = new Set(['search', 'listing_view', 'booking_start', 'booking_request']);
    const category = String(req.body?.propertyCategory || 'all').trim().toLowerCase();
    const allowedCategories = new Set(['all', 'house', 'apartment', 'room', 'hotel', 'short_stay', 'land', 'commercial', 'venue']);
    if (!allowedEvents.has(eventName) || !allowedCategories.has(category)) {
      return res.status(400).json({ error: 'Choose a supported analytics event and property category.' });
    }
    await pool.execute(
      `INSERT INTO analytics_funnel_daily (event_date,event_name,property_category,event_count)
       VALUES (UTC_DATE(),?,?,1)
       ON DUPLICATE KEY UPDATE event_count=event_count+1`,
      [eventName, category]
    );
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
const clientCrashLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('client_web'),
});
const uptimeEventLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
app.post('/api/monitoring/uptime-events', uptimeEventLimiter, async (req, res, next) => {
  const secret = process.env.UPTIME_MONITOR_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) {
    return res.status(503).json({ error: 'Uptime monitoring integration is not configured.' });
  }
  if (!verifyUptimeSignature({
    secret,
    timestamp: req.get('x-makazi-timestamp'),
    signature: req.get('x-makazi-signature'),
    rawBody: req.rawBody,
  })) {
    return res.status(401).json({ error: 'Monitor authentication failed.' });
  }
  const monitor = req.body?.monitor;
  const status = req.body?.status;
  if (!['api-health', 'api-ready'].includes(monitor) || !['down', 'up'].includes(status)) {
    return res.status(400).json({ error: 'Choose a supported monitor and down/up status.' });
  }
  try {
    if (status === 'down') {
      const alert = await securityAlerts.record({
        type: 'service_down',
        source: 'monitor',
        routeTemplate: monitor,
        requestId: req.requestId,
      });
      return res.status(202).json({ ok: true, alertId: alert.id });
    }
    const resolved = await securityAlerts.resolveMonitor(monitor);
    return res.json({ ok: true, resolved });
  } catch (error) {
    return next(error);
  }
});
app.post('/api/telemetry/client-error', clientCrashLimiter, (req, res) => {
  const platform = req.body?.platform;
  const kind = req.body?.kind;
  if (!['web', 'mobile'].includes(platform) || !['unhandled_error', 'unhandled_rejection', 'react_error'].includes(kind)) {
    return res.status(400).json({ error: 'Choose a supported client error event.' });
  }
  recordSecurityAlertSafely('client_crash', platform === 'web' ? 'client_web' : 'client_mobile', req, null);
  res.status(204).end();
});
app.get('/api/public-config', async (_req, res, next) => {
  try {
    const publicKeys = ['contact_email', 'contact_phone', 'social_facebook_url', 'social_instagram_url', 'social_linkedin_url', 'social_tiktok_url', 'social_whatsapp_url', 'social_youtube_url'];
    const [rows] = await pool.query('SELECT setting_key,setting_value FROM app_settings WHERE setting_key IN (?)', [publicKeys]);
    const settings = Object.fromEntries(rows.map(row => [row.setting_key, row.setting_value]));
    res.json({
      siteName: runtimeConfig.siteName,
      siteLogoUrl: runtimeConfig.siteLogoUrl,
      contactEmail: settings.contact_email ?? runtimeConfig.contactEmail,
      contactPhone: settings.contact_phone ?? runtimeConfig.contactPhone,
      cloudinaryAssetsEnabled: process.env.CLOUDINARY_ASSETS_ENABLED === 'true' && isCloudinaryDeliveryConfigured,
      cloudinaryCloudName: isCloudinaryDeliveryConfigured ? process.env.CLOUDINARY_CLOUD_NAME : null,
      socialLinks: Object.fromEntries(Object.entries(settings).filter(([key]) => key.startsWith('social_')).map(([key, value]) => [key.slice(7, -4), value])),
      timezone: runtimeConfig.timezone,
      maintenanceMode: runtimeConfig.maintenanceMode,
      maintenanceMessage: runtimeConfig.maintenanceMessage
    });
  } catch (error) { next(error); }
});
app.get('/api/ready', async (_req, res) => {
  try {
    await assertDatabaseConnection();
    res.json({ ok: true, service: 'staynest-api', database: 'ok' });
  } catch {
    res.status(503).json({ ok: false, service: 'staynest-api', database: 'unavailable' });
  }
});

const requireCsrf = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.originalUrl === '/api/auth/login' || req.originalUrl === '/api/auth/register' || req.originalUrl === '/api/auth/logout' || req.originalUrl === '/api/auth/password-reset/request' || req.originalUrl === '/api/admin/gate' || req.path === '/api/email/unsubscribe') return next();
  if (req.method === 'POST' && /^\/listings\/\d+\/view$/.test(req.path)) return next();
  const supplied = req.get('x-csrf-token') || '';
  if (!req.session.csrfToken || supplied.length !== req.session.csrfToken.length || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(req.session.csrfToken))) return res.status(403).json({ error: 'Invalid CSRF token' });
  next();
};

app.get('/api/auth/csrf', (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  req.session.save(error => {
    if (error) return res.status(500).json({ error: 'Unable to prepare secure request token' });
    res.json({ token: req.session.csrfToken });
  });
});

app.get('/api/auth/google', (req, res) => {
  if (!googleOAuthEnabled) return res.status(503).send('Google sign-in is not configured yet.');
  const mobileRedirectUri = req.query.mobileRedirectUri;
  if (mobileRedirectUri !== undefined && !isValidGoogleMobileRedirectUri(mobileRedirectUri)) {
    return res.status(400).send('The mobile sign-in return address is invalid.');
  }
  const state = crypto.randomBytes(32).toString('hex');
  req.session.googleOAuthState = state;
  const googleDeviceHash = hashClientDeviceId(cookieValue(req, 'makazigo_device_id'));
  req.session.googleOAuthDeviceHash = googleDeviceHash?.toString('hex') || null;
  if (mobileRedirectUri) req.session.googleOAuthMobileRedirectUri = mobileRedirectUri;
  else delete req.session.googleOAuthMobileRedirectUri;
  const query = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: googleCallbackUrl,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account'
  });
  req.session.save(error => {
    if (error) return res.status(500).send('Unable to start Google sign-in. Please try again.');
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${query}`);
  });
});

app.get('/api/auth/google/callback', async (req, res, next) => {
  const mobileRedirectUri = req.session.googleOAuthMobileRedirectUri;
  const googleDeviceHash = /^[a-f0-9]{64}$/.test(req.session.googleOAuthDeviceHash || '')
    ? Buffer.from(req.session.googleOAuthDeviceHash, 'hex')
    : null;
  const redirectError = (message) => mobileRedirectUri && isValidGoogleMobileRedirectUri(mobileRedirectUri)
    ? res.redirect(googleMobileRedirectUri(mobileRedirectUri, { error: message }))
    : res.redirect(`/index.html?authError=${encodeURIComponent(message)}`);
  try {
    if (!googleOAuthEnabled) return redirectError('Google sign-in is not configured.');
    const { code, state, error } = req.query;
    if (error) return redirectError('Google sign-in was cancelled.');
    const expectedState = typeof req.session.googleOAuthState === 'string' ? req.session.googleOAuthState : '';
    const stateBuffer = Buffer.from(state || '');
    const expectedStateBuffer = Buffer.from(expectedState);
    if (typeof code !== 'string' || typeof state !== 'string' || stateBuffer.length !== expectedStateBuffer.length || !crypto.timingSafeEqual(stateBuffer, expectedStateBuffer)) {
      return redirectError('Google sign-in expired or was opened in a different browser tab. Please try again.');
    }
    delete req.session.googleOAuthState;
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: googleCallbackUrl,
        grant_type: 'authorization_code'
      })
    });
    if (!tokenResponse.ok) return redirectError('Google sign-in could not be completed.');
    const token = await tokenResponse.json();
    if (typeof token.id_token !== 'string') return redirectError('Google did not return an ID token.');
    let profile;
    try {
      profile = await verifyGoogleIdToken(
        googleOAuthClient,
        token.id_token,
        process.env.GOOGLE_CLIENT_ID
      );
    } catch {
      return redirectError('Google ID token could not be verified.');
    }
    const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
    const googleId = typeof profile.sub === 'string' ? profile.sub.trim() : '';
    if (!googleId || !email || profile.email_verified !== true) return redirectError('Google must provide a verified email address.');
    const firstName = String(profile.given_name || profile.name || 'Makazi Go').trim().slice(0, 80) || 'Makazi Go';
    const lastName = String(profile.family_name || 'Member').trim().slice(0, 80) || 'Member';
    const avatarUrl = typeof profile.picture === 'string' && /^https:\/\//i.test(profile.picture) ? profile.picture.slice(0, 2048) : DEFAULT_PROFILE_AVATAR;
    const connection = await pool.getConnection();
    let user;
    try {
      await connection.beginTransaction();
      const [matches] = await connection.execute(
        `SELECT u.id, u.email, u.google_id, u.status, p.first_name firstName, p.last_name lastName
         FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
         WHERE u.google_id=? OR u.email=? LIMIT 1 FOR UPDATE`,
        [googleId, email]
      );
      user = matches[0];
      if (user && (user.email.toLowerCase() !== email || (user.google_id && user.google_id !== googleId))) {
        await connection.rollback();
        return redirectError('This Google account could not be safely linked to the Makazi Go account.');
      }
      if (user?.status === 'suspended' || user?.status === 'deleted') {
        await connection.rollback();
        return redirectError('This Makazi Go account is not active.');
      }
      if (user?.status === 'pending') {
        await connection.rollback();
        return redirectError('This team account is awaiting administrator approval.');
      }
        if (!user) {
          await connection.rollback();
            if (mobileRedirectUri && isValidGoogleMobileRedirectUri(mobileRedirectUri)) {
              const code = await createGoogleAuthHandoff(pool, {
                googleId,
                email,
                firstName,
                lastName,
                avatarUrl
              });
              return res.redirect(googleMobileRedirectUri(mobileRedirectUri, { code }));
            }
          req.session.googlePending = { email, googleId, firstName, lastName, avatarUrl };
          await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
          return res.redirect('/index.html?auth=google-setup');
        } else {
        await connection.execute(
          'UPDATE users SET google_id=COALESCE(google_id, ?), email_verified_at=COALESCE(email_verified_at, UTC_TIMESTAMP()), last_login_at=UTC_TIMESTAMP() WHERE id=?',
          [googleId, user.id]
        );
        await connection.execute(
          'UPDATE user_profiles SET avatar_url=COALESCE(avatar_url, ?), first_name=COALESCE(NULLIF(first_name, ""), ?), last_name=COALESCE(NULLIF(last_name, ""), ?) WHERE user_id=?',
          [avatarUrl, firstName, lastName, user.id]
        );
      }
      await connection.execute('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?', [user.id]);
      const [roleRows] = await connection.execute(
        'SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?',
        [user.id]
      );
      const roles = roleRows.map(row => row.name).filter(isSupportedRole);
      if (!roles.length) {
        await connection.execute('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name="tenant"', [user.id]);
        roles.push('tenant');
      }
      await connection.commit();
      await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
      req.session.cookie.maxAge = 1000 * 60 * 60 * 8;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      req.session.user = {
        id: user.id,
        firstName: user.firstName || firstName,
        lastName: user.lastName || lastName,
        roles
      };
      await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
      if (googleDeviceHash) {
        void registerAuthenticatedDevice(user.id, googleDeviceHash, req, '/api/auth/google/callback')
          .catch(error => console.error(JSON.stringify({
            level: 'error',
            event: 'device_registration_failed',
            requestId: req.requestId || null,
            errorType: error?.name || 'Error',
          })));
      }
      if (mobileRedirectUri && isValidGoogleMobileRedirectUri(mobileRedirectUri)) {
        const code = await createGoogleAuthHandoff(pool, {
          googleId,
          email,
          firstName: user.firstName || firstName,
          lastName: user.lastName || lastName,
          avatarUrl
        }, user.id);
        return res.redirect(googleMobileRedirectUri(mobileRedirectUri, { code }));
      }
      return res.redirect('/index.html?auth=google');
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') return redirectError('This Google account is already linked to another Makazi Go account.');
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) { next(error); }
});

app.post('/api/auth/google/complete', requireCsrf, identityDocumentUpload, async (req, res, next) => {
  const pending = req.session.googlePending;
  if (!pending) return res.status(400).json({ error: 'Your Google sign-in session expired. Please try again.' });
  const phone = String(req.body.phone || '').trim();
  const location = String(req.body.location || '').trim();
  const role = String(req.body.role || '');
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const confirmPassword = typeof req.body.confirmPassword === 'string' ? req.body.confirmPassword : '';
  const identity = ['agent', 'property_owner'].includes(role)
    ? validateIdentityDocuments(req.body, req.files)
    : null;
  if (!/^\+?[0-9][0-9\s().-]{6,24}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number.' });
  if (!location || location.length > 100) return res.status(400).json({ error: 'Enter your city or location.' });
  if (!['tenant', 'property_owner', 'agent'].includes(role)) return res.status(400).json({ error: 'Choose Tenant, Property owner, or Agent.' });
  if (identity?.error) return res.status(400).json({ error: identity.error });
  if (!strongPassword(password)) return res.status(400).json({ error: 'Choose a strong password with at least 12 characters, including three character types.' });
  if (password !== confirmPassword) return res.status(400).json({ error: 'Passwords do not match.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute('SELECT id FROM users WHERE google_id=? OR email=? OR phone=? LIMIT 1 FOR UPDATE', [pending.googleId, pending.email, phone]);
    if (existing.length) {
      await connection.rollback();
      delete req.session.googlePending;
      return res.status(409).json({ error: 'This Google account or phone number is already registered. Try signing in instead.' });
    }
    const [result] = await connection.execute(
      'INSERT INTO users (email, phone, password_hash, google_id, status, email_verified_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())',
      [pending.email, phone, await bcrypt.hash(password, 12), pending.googleId, 'active']
    );
    await connection.execute(
      'INSERT INTO user_profiles (user_id, first_name, last_name, display_name, avatar_url, city) VALUES (?, ?, ?, ?, ?, ?)',
      [result.insertId, pending.firstName, pending.lastName, `${pending.firstName} ${pending.lastName}`.slice(0, 160), pending.avatarUrl || DEFAULT_PROFILE_AVATAR, location]
    );
    await assignUserRoles(
      connection,
      result.insertId,
      role === 'property_owner' ? ['tenant', 'property_owner'] : [role]
    );
    if (['agent', 'property_owner'].includes(role)) {
      await connection.execute(
        'INSERT INTO agent_profiles (user_id, phone, approval_status) VALUES (?, ?, "pending")',
        [result.insertId, phone]
      );
    }
    if (identity?.value) await saveIdentityVerification(connection, result.insertId, identity.value);
    await connection.commit();
    void queueEmail({
      userId: result.insertId,
      to: pending.email,
      type: 'welcome',
      subject: 'Welcome to Makazi Go',
      text: 'Your Google email is verified and your Makazi Go account is ready. Explore homes, manage listings, and contact professionals from your account.',
      actionUrl: `${publicAppUrl()}/index.html`,
      actionLabel: 'Open Makazi Go'
    }).catch(error => console.error('Google signup welcome email could not be queued:', error.message));
    delete req.session.googlePending;
    if (['agent', 'property_owner'].includes(role)) {
      const label = role === 'agent' ? 'agent' : 'property owner';
      void notifyAdministrators({
        type: 'professional_registration_pending',
        title: `New ${label} registration needs review`,
        body: `${pending.firstName} ${pending.lastName} (${pending.email}) submitted a ${label} registration for administrator review.`,
        data: { userId: result.insertId, role }
      }).catch(error => console.error('Professional registration notification failed:', error.message));
      return res.status(201).json({
        ok: true,
        role,
        roles: [role],
        pendingApproval: true,
        requiresLogin: true,
        message: `Your ${label} account is ready to sign in. Professional features remain restricted until an administrator approves your profile.`,
        approvalContact
      });
    }
    res.status(201).json({ ok: true, roles: [role], requiresLogin: true, email: pending.email });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That email or phone number is already registered.' });
    next(error);
  } finally { connection.release(); }
});

app.post('/api/auth/google/mobile/exchange', requireCsrf, async (req, res, next) => {
  const code = typeof req.body.code === 'string' ? req.body.code : '';
  const deviceHash = hashClientDeviceId(req.body.deviceId);
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) return res.status(400).json({ error: 'The Google sign-in session is invalid or expired.' });
  const tokenHash = crypto.createHash('sha256').update(code).digest();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[handoff]] = await connection.query(
      `SELECT google_id, email, first_name, last_name, avatar_url, user_id
       FROM google_auth_handoffs
       WHERE token_hash=? AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP()
       FOR UPDATE`,
      [tokenHash]
    );
    if (!handoff) {
      await connection.rollback();
      return res.status(400).json({ error: 'The Google sign-in session is invalid or expired. Please try again.' });
    }
    if (!handoff.user_id) {
      await connection.rollback();
      return res.json({
        signupRequired: true,
        profile: {
          firstName: handoff.first_name,
          lastName: handoff.last_name,
          email: handoff.email,
          avatarUrl: handoff.avatar_url
        }
      });
    }
    const [[user]] = await connection.query(
      `SELECT id, email, status, mfa_enabled, mfa_secret_encrypted, require_password_change
       FROM users WHERE id=? AND google_id=? FOR UPDATE`,
      [handoff.user_id, handoff.google_id]
    );
    if (!user || user.status !== 'active') {
      await connection.rollback();
      return res.status(403).json({ error: 'This Makazi Go account is not active.' });
    }
    if (user.mfa_enabled) {
      if (!req.body.mfaCode) {
        await connection.rollback();
        return res.json({ mfaRequired: true });
      }
      if (!user.mfa_secret_encrypted || !(await verify({
        token: String(req.body.mfaCode),
        secret: decryptSecret(user.mfa_secret_encrypted)
      })).valid) {
        await connection.rollback();
        return res.status(401).json({ error: 'Invalid authenticator code.' });
      }
    }
    const [roleRows] = await connection.query(
      'SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?',
      [user.id]
    );
    const roles = roleRows.map(row => row.name).filter(isSupportedRole);
    if (!roles.length) {
      await connection.execute('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name="tenant"', [user.id]);
      roles.push('tenant');
    }
    const [[subaccount]] = await connection.query(
      `SELECT sa.id, sa.main_agent_user_id mainAgentId, sa.label, sa.status, sub.status userStatus
       FROM agent_subaccounts sa JOIN users sub ON sub.id=sa.subagent_user_id
       WHERE sa.subagent_user_id=?`,
      [user.id]
    );
    if (subaccount && !isActiveSubAgent(subaccount)) {
      await connection.rollback();
      return res.status(403).json({ error: 'Your team account is not active.' });
    }
    let permissions = [];
    if (subaccount) {
      const [permissionRows] = await connection.query(
        'SELECT permission_key permission FROM agent_subaccount_permissions WHERE subaccount_id=?',
        [subaccount.id]
      );
      permissions = permissionRows.map(row => row.permission);
    }
    await connection.execute(
      'UPDATE google_auth_handoffs SET consumed_at=UTC_TIMESTAMP() WHERE token_hash=?',
      [tokenHash]
    );
    await connection.execute('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?', [user.id]);
    await connection.commit();
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.cookie.maxAge = 1000 * 60 * 60 * 8;
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    req.session.user = {
      id: user.id,
      firstName: handoff.first_name,
      lastName: handoff.last_name,
      roles,
      isSubAgent: Boolean(subaccount),
      mainAgentId: subaccount?.mainAgentId || null,
      accountLabel: subaccount?.label || null,
      permissions,
      requirePasswordChange: Boolean(user.require_password_change)
    };
    if (deviceHash) {
      void registerAuthenticatedDevice(user.id, deviceHash, req, '/api/auth/google/mobile/exchange')
        .catch(error => console.error(JSON.stringify({
          level: 'error',
          event: 'device_registration_failed',
          requestId: req.requestId || null,
          errorType: error?.name || 'Error',
        })));
    }
    res.json({ ok: true });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/auth/google/mobile/register', signupLimiter, requireCsrf, identityDocumentUpload, async (req, res, next) => {
  const code = typeof req.body.code === 'string' ? req.body.code : '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) return res.status(400).json({ error: 'The Google signup session is invalid or expired. Start Google signup again.' });
  const role = String(req.body.role || '');
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const details = registrationDetails(req.body);
  const identity = ['agent', 'property_owner'].includes(role)
    ? validateIdentityDocuments(req.body, req.files)
    : null;
  if (!['tenant', 'property_owner', 'agent'].includes(role)) return res.status(400).json({ error: 'Choose Tenant, Property owner, or Agent.' });
  if (!strongPassword(password)) return res.status(400).json({ error: 'Choose a strong password with at least 12 characters, including three character types.' });
  if (details.error) return res.status(400).json({ error: details.error });
  if (identity?.error) return res.status(400).json({ error: identity.error });
  const firstName = String(req.body.firstName || '').trim();
  const lastName = String(req.body.lastName || '').trim();
  if (!firstName || !lastName) return res.status(400).json({ error: 'First name and last name are required.' });
  const tokenHash = crypto.createHash('sha256').update(code).digest();
  const connection = await pool.getConnection();
  try {
    if (!(await isFeatureEnabled('new_registrations'))) return res.status(503).json({ error: 'New registrations are temporarily paused.' });
    await connection.beginTransaction();
    const [[handoff]] = await connection.query(
      `SELECT google_id, email, first_name, last_name, avatar_url
       FROM google_auth_handoffs
       WHERE token_hash=? AND user_id IS NULL AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP()
       FOR UPDATE`,
      [tokenHash]
    );
    if (!handoff) {
      await connection.rollback();
      return res.status(400).json({ error: 'The Google signup session is invalid or expired. Start Google signup again.' });
    }
    const [[existing]] = await connection.query(
      'SELECT id FROM users WHERE google_id=? OR email=? OR phone=? LIMIT 1 FOR UPDATE',
      [handoff.google_id, handoff.email, details.phone || null]
    );
    if (existing) {
      await connection.rollback();
      return res.status(409).json({ error: 'This Google account, email, or phone number is already registered. Try signing in.' });
    }
    const [created] = await connection.execute(
      `INSERT INTO users (email,phone,password_hash,google_id,status,email_verified_at)
       VALUES (?,?,?,?, 'active', UTC_TIMESTAMP())`,
      [handoff.email, details.phone || null, await bcrypt.hash(password, 12), handoff.google_id]
    );
    await connection.execute(
      `INSERT INTO user_profiles (user_id,first_name,last_name,display_name,avatar_url,city,bio)
       VALUES (?,?,?,?,?,?,?)`,
      [
        created.insertId,
        firstName,
        lastName,
        `${firstName} ${lastName}`.slice(0, 160),
        handoff.avatar_url || DEFAULT_PROFILE_AVATAR,
        details.city || null,
        details.bio || null
      ]
    );
    await assignUserRoles(
      connection,
      created.insertId,
      role === 'property_owner' ? ['tenant', 'property_owner'] : [role]
    );
    if (['agent', 'property_owner'].includes(role)) {
      await connection.execute(
        'INSERT INTO agent_profiles (user_id,phone,bio,agency_name,approval_status) VALUES (?,?,?,?, "pending")',
        [created.insertId, details.phone || null, details.bio || null, role === 'agent' ? details.agencyName || null : null]
      );
    }
    if (identity?.value) await saveIdentityVerification(connection, created.insertId, identity.value);
    await connection.execute(
      'UPDATE google_auth_handoffs SET user_id=?, consumed_at=UTC_TIMESTAMP() WHERE token_hash=?',
      [created.insertId, tokenHash]
    );
    await connection.commit();
    void queueEmail({
      userId: created.insertId,
      to: handoff.email,
      type: 'welcome',
      subject: 'Welcome to Makazi Go',
      text: 'Your Google email is verified and your Makazi Go account is ready. Explore homes, manage listings, and contact professionals from your account.',
      actionUrl: `${publicAppUrl()}/index.html`,
      actionLabel: 'Open Makazi Go'
    }).catch(error => console.error('Google signup welcome email could not be queued:', error.message));
    if (['agent', 'property_owner'].includes(role)) {
      const label = role === 'agent' ? 'agent' : 'property owner';
      void notifyAdministrators({
        type: 'professional_registration_pending',
        title: `New ${label} registration needs review`,
        body: `${firstName} ${lastName} (${handoff.email}) submitted a ${label} registration for administrator review.`,
        data: { userId: created.insertId, role }
      }).catch(error => console.error('Professional registration notification failed:', error.message));
      return res.status(201).json({
        ok: true,
        role,
        roles: [role],
        pendingApproval: true,
        requiresLogin: true,
        message: `Your ${label} account is ready to sign in. Professional features remain restricted until an administrator approves your profile.`,
        approvalContact
      });
    }
    res.status(201).json({
      ok: true,
      role,
      roles: [role],
      requiresLogin: true,
      email: handoff.email
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That email or phone number is already registered. Try signing in.' });
    next(error);
  } finally { connection.release(); }
});

app.use('/api', requireCsrf);

const requireAuth = async (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.session.user.requirePasswordChange && req.path !== '/account/change-password' && req.originalUrl !== '/api/auth/logout') {
    return res.status(403).json({ error: 'Set a new password before continuing.', requirePasswordChange: true });
  }
  if (req.session.adminGate === true && req.session.user.roles?.includes('administrator')) return next();
  // Re-check account state so a suspended or pending account cannot keep using
  // a session that was created before an administrator changed its status.
  let accountUserId = agentOwnerId(req);
  if (req.session.user.isSubAgent) {
    const [[subaccount]] = await pool.query(
      `SELECT sa.id, sa.main_agent_user_id mainAgentId, sa.label, sa.status, u.status userStatus
       FROM agent_subaccounts sa JOIN users u ON u.id=sa.subagent_user_id
       WHERE sa.subagent_user_id=?`,
      [req.session.user.id]
    );
    if (!isActiveSubAgent(subaccount)) {
      req.session.destroy(() => {});
      return res.status(403).json({ error: 'Your sub-agent access is no longer active' });
    }
    req.session.user.mainAgentId = subaccount.mainAgentId;
    req.session.user.accountLabel = subaccount.label;
    accountUserId = subaccount.mainAgentId;
    const [permissionRows] = await pool.query(
      'SELECT permission_key permission FROM agent_subaccount_permissions WHERE subaccount_id=?',
      [subaccount.id]
    );
    req.session.user.permissions = permissionRows.map(row => row.permission);
  }
  if (req.session.user.id) {
    const [[account]] = await pool.query(
      `SELECT u.status, ap.approval_status professionalApprovalStatus,
              EXISTS(SELECT 1 FROM identity_verifications iv
                WHERE iv.user_id=u.id AND iv.status='approved'
                  AND (iv.expires_at IS NULL OR iv.expires_at>=CURRENT_DATE())) ownerIdentityApproved,
              GROUP_CONCAT(DISTINCT r.name ORDER BY r.name SEPARATOR ',') roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id=u.id
       LEFT JOIN roles r ON r.id=ur.role_id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       WHERE u.id=?
       GROUP BY u.id, u.status, ap.approval_status`,
      [accountUserId]
    );
    if (!account || account.status !== 'active') {
      req.session.destroy(() => {});
      return res.status(403).json({ error: account?.status === 'pending' ? 'Your account is awaiting founder approval' : 'Your account is not active' });
    }
    const roles = String(account.roles || '').split(',').filter(isSupportedRole);
    if (!roles.length) {
      req.session.destroy(() => {});
      return res.status(403).json({ error: 'Your account has no active role' });
    }
    req.session.user.roles = roles;
    req.session.user.professionalApprovalStatus = roles.some(role => professionalRoles.includes(role))
      ? account.professionalApprovalStatus || 'approved'
      : null;
    req.session.user.ownerIdentityApproved = Boolean(account.ownerIdentityApproved);
    req.session.user.professionalApprovalContact = roles.some(role => professionalRoles.includes(role))
      && req.session.user.professionalApprovalStatus !== 'approved'
      ? approvalContact
      : null;
  }
  next();
};
const requireRole = (role) => (req, res, next) =>
  hasRole(req.session.user?.roles, role) ? next() : res.status(403).json({ error: 'Insufficient permissions' });
const requireBookingCustomer = (req, res, next) =>
  canPlaceBooking(req.session.user)
    ? next()
    : res.status(403).json({ error: 'A tenant or professional account is required to make bookings' });
async function adminIpAllowed(ip) {
  const [rules] = await pool.query('SELECT rule_type, cidr FROM admin_ip_rules WHERE enabled=TRUE');
  const matches = rule => ipMatchesNetwork(ip, rule.cidr);
  const denied = rules.some(rule => rule.rule_type === 'deny' && matches(rule));
  const allowRules = rules.filter(rule => rule.rule_type === 'allow');
  return !denied && (!allowRules.length || allowRules.some(matches));
}
const requireAdminAccess = (feature) => async (req, res, next) => {
  if (!(req.session.user?.roles?.includes('administrator') || req.session.adminGate === true)) return res.status(403).json({ error: 'Administrator access required' });
  try {
    if (!(await adminIpAllowed(req.ip))) return res.status(403).json({ error: 'This administrator network is not allowed' });
    const isFounder = req.session.adminGate === true;
    const userId = positiveId(req.session.user?.id);
    if (!isFounder && userId) {
      const [[profile]] = await pool.query('SELECT user_id FROM admin_access_profiles WHERE user_id=?', [userId]);
      if (profile) {
        const [permissions] = await pool.query('SELECT permission_key FROM admin_access_permissions WHERE user_id=?', [userId]);
        const grantedFeatures = permissions.map(permission => permission.permission_key);
        if (!canAccessAdminFeature({ isFounder, hasProfile: true, grantedFeatures }, feature)) {
          return res.status(403).json({ error: 'You do not have access to this administrator feature' });
        }
      }
    }
    return next();
  } catch (error) {
    return next(error);
  }
};
const requireFounderAdminAccess = (req, res, next) => {
  if (req.session.adminGate !== true) return res.status(403).json({ error: 'Founder administrator access required' });
  return requireAdminAccess('access')(req, res, next);
};
const requireAdminProfileAccess = async (req, res, next) => {
  if (!(req.session.user?.roles?.includes('administrator') || req.session.adminGate === true)) {
    return res.status(403).json({ error: 'Administrator access required' });
  }
  try {
    if (!(await adminIpAllowed(req.ip))) return res.status(403).json({ error: 'This administrator network is not allowed' });
    return next();
  } catch (error) {
    return next(error);
  }
};
async function isAdministratorAccount(userId, executor = pool) {
  const [[row]] = await executor.query(
    `SELECT 1 administrator FROM user_roles ur
     JOIN roles r ON r.id=ur.role_id
     WHERE ur.user_id=? AND r.name='administrator' LIMIT 1`,
    [userId]
  );
  return Boolean(row);
}
const adminGateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('auth'),
});
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('api'),
  skip: req => req.path === '/health' || req.path === '/ready'
});
app.use('/api', apiLimiter);
app.use('/api', (req, res, next) => {
  res.once('finish', () => {
    if (![401, 403].includes(res.statusCode) || req.path === '/auth/login') return;
    recordSecurityAlertSafely('unauthorized_access', 'api', req);
  });
  next();
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('auth'),
});
const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('auth'),
});
const sensitiveActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('auth'),
});
const requireAgentAccess = (permission) => (req, res, next) => {
  if (!hasAgentPermission(req.session.user, permission) && !hasListingRolePermission(req.session.user, permission)) {
    if (!req.session.user?.roles?.some(role => professionalRoles.includes(role))) {
      return res.status(403).json({ error: 'Agent or property-owner permissions required' });
    }
    return res.status(403).json({ error: `Your sub-agent account is not allowed to perform: ${permission}` });
  }
  if (requiresProfessionalApprovalForUser(permission, req.method, req.session.user)) {
    const approvalError = professionalApprovalFailure(
      req.session.user.professionalApprovalStatus || 'pending',
      approvalContact
    );
    if (approvalError) return res.status(403).json(approvalError);
  }
  return next();
};
const requireOrganizationListingAccess = async (req, res, next) => {
  const listingId = positiveId(req.params.id);
  if (!listingId || !req.session.user?.id) return next();
  try {
    const [[listing]] = await pool.execute(
      'SELECT id,owner_user_id ownerId,business_id businessId,agent_user_id agentId,managing_agent_id managingAgentId FROM listings WHERE id=? AND deleted_at IS NULL',
      [listingId],
    );
    const userId = Number(agentOwnerId(req));
    if (!listing || Number(listing.ownerId) === userId || Number(listing.agentId) === userId) return next();
    if (Number(listing.managingAgentId) === userId) {
      const [[assignment]] = await pool.execute(
        `SELECT status,permissions_json permissions FROM listing_agent_invitations
         WHERE listing_id=? AND owner_user_id=? AND agent_user_id=?`,
        [listingId, listing.ownerId, userId],
      );
      let permissions = assignment?.permissions;
      if (typeof permissions === 'string') {
        try { permissions = JSON.parse(permissions); } catch { permissions = []; }
      }
      const requiredPermission = req.path.includes('/media') ? 'media.manage' : 'listings.manage';
      if (assignment?.status === 'accepted'
        && (permissions === null || permissions === undefined
          || Array.isArray(permissions) && permissions.includes(requiredPermission))) return next();
      return res.status(403).json({ error: `Your property access does not include ${requiredPermission}.` });
    }
    if (!listing.businessId) return next();
    const [[membership]] = await pool.execute(
      `SELECT status,organization_role role,
         can_manage_properties canManageProperties
       FROM business_agent_invitations
       WHERE business_id=? AND agent_user_id=?`,
      [listing.businessId, req.session.user.id],
    );
    if (membership?.status !== 'accepted') {
      return res.status(403).json({ error: 'You do not have active access to this organization.' });
    }
    if (membership.role === 'manager'
      || membership.canManageProperties === true || membership.canManageProperties === 1
      || Number(listing.agentId) === Number(req.session.user.id)) return next();
    return res.status(403).json({ error: 'This listing is not assigned to you.' });
  } catch (error) {
    return next(error);
  }
};
const requireOrganizationManager = async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  const userId = positiveId(req.session.user?.id);
  if (!businessId || !userId) return res.status(400).json({ error: 'Choose a valid organization.' });
  try {
    const [[access]] = await pool.execute(
      `SELECT business.id,business.owner_user_id ownerId,
         CASE WHEN business.owner_user_id=? THEN 'owner'
              ELSE invitation.organization_role END organizationRole
       FROM businesses business
       LEFT JOIN business_agent_invitations invitation
         ON invitation.business_id=business.id AND invitation.agent_user_id=?
            AND invitation.status='accepted'
       WHERE business.id=? AND business.business_type='owner'
         AND (business.owner_user_id=? OR
           (invitation.status='accepted' AND invitation.organization_role='manager'))`,
      [userId, userId, businessId, userId],
    );
    if (!access) return res.status(403).json({ error: 'Owner or organization-manager access is required.' });
    req.organizationAccess = access;
    return next();
  } catch (error) {
    return next(error);
  }
};
const requireOrganizationBookingAccess = async (req, res, next) => {
  const bookingId = positiveId(req.params.id);
  const userId = positiveId(req.session.user?.id);
  if (!bookingId || !userId) return next();
  try {
    const [[listing]] = await pool.execute(
      `SELECT l.id,l.owner_user_id ownerId,l.business_id businessId,l.agent_user_id agentId,
         l.managing_agent_id managingAgentId
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       WHERE b.id=? AND l.deleted_at IS NULL`,
      [bookingId],
    );
    const assignedAgentId = Number(agentOwnerId(req));
    if (!listing || Number(listing.ownerId) === assignedAgentId) return next();
    if (Number(listing.managingAgentId) === assignedAgentId) {
      const [[assignment]] = await pool.execute(
        'SELECT status,permissions_json permissions FROM listing_agent_invitations WHERE listing_id=? AND owner_user_id=? AND agent_user_id=?',
        [listing.id, listing.ownerId, assignedAgentId],
      );
      let permissions = assignment?.permissions;
      if (typeof permissions === 'string') {
        try { permissions = JSON.parse(permissions); } catch { permissions = []; }
      }
      if (assignment?.status === 'accepted'
        && (permissions == null || Array.isArray(permissions)
          && (permissions.includes('bookings.view') || permissions.includes('bookings.manage')))) return next();
      return res.status(403).json({ error: 'Your property access does not include booking management.' });
    }
    if (!listing.businessId) return next();
    const [[membership]] = await pool.execute(
      `SELECT status,organization_role role FROM business_agent_invitations
       WHERE business_id=? AND agent_user_id=?`,
      [listing.businessId, userId],
    );
    if (membership?.status === 'accepted'
      && (membership.role === 'manager' || Number(listing.agentId) === userId)) return next();
    return res.status(403).json({ error: 'You do not have active access to this organization lead.' });
  } catch (error) {
    return next(error);
  }
};
const requireMessagePermission = (req, res, next) => {
  if (!req.session.user?.roles?.includes('agent')) return next();
  return requireAgentAccess('messages.send')(req, res, next);
};
const SUB_AGENT_PERMISSIONS = [
  { key: 'listings.create', label: 'Create listings' },
  { key: 'listings.manage', label: 'Manage listings and location data' },
  { key: 'bookings.view', label: 'View booking requests' },
  { key: 'bookings.manage', label: 'Approve or decline bookings' },
  { key: 'messages.send', label: 'Send messages to tenants' },
  { key: 'media.manage', label: 'Manage listing media' },
  { key: 'identity.manage', label: 'Upload identity documents' },
  { key: 'profile.manage', label: 'Manage agent profile' }
];
const agentOwnerId = (req) => req.session.user?.isSubAgent ? req.session.user.mainAgentId : req.session.user?.id;
async function getPlanAudience(database, userId) {
  const [roles] = await database.execute(
    `SELECT r.name
     FROM user_roles ur JOIN roles r ON r.id=ur.role_id
     WHERE ur.user_id=? AND r.name IN ('property_owner','agent')
     ORDER BY CASE r.name WHEN 'property_owner' THEN 0 ELSE 1 END`,
    [userId]
  );
  if (roles.some(role => role.name === 'property_owner')) return 'owners';
  if (roles.some(role => role.name === 'agent')) return 'agents';
  return null;
}
async function getLeadVisibility(database, userId, query) {
  const audience = await getPlanAudience(database, userId);
  const pagination = boundedPage(query, { defaultLimit: 100, maxLimit: 100 });
  if (audience !== 'agents') return { ...pagination, total: null, hasMore: false };

  const entitlements = await getEntitlements(database, userId, 'agents');
  const fullInbox = entitlements.featureFlags.full_lead_inbox === true;
  const visibleLimit = entitlements.limits.visible_leads_limit;
  if (query.fullInbox === 'true') {
    await assertPlanFeature(database, entitlements, 'full_lead_inbox', entitlements.usage.leads);
  }
  if (!fullInbox && visibleLimit !== undefined
    && pagination.page > 1 && entitlements.usage.leads > visibleLimit) {
    await assertPlanLimit(
      database,
      entitlements,
      'visible_leads_limit',
      entitlements.usage.leads,
      0,
    );
  }
  const limit = !fullInbox && visibleLimit !== undefined
    ? Math.min(pagination.limit, visibleLimit)
    : pagination.limit;
  return {
    page: pagination.page,
    limit,
    offset: !fullInbox && visibleLimit !== undefined
      ? (pagination.page - 1) * limit
      : pagination.offset,
    total: entitlements.usage.leads,
    hasMore: !fullInbox && visibleLimit !== undefined && entitlements.usage.leads > limit,
  };
}
async function getOwnerOrganizationData(database, userId, businessId = null) {
  const businessQuery = businessId
    ? `SELECT id, business_type, legal_name, registration_number, license_number, tax_identifier,
              country_code, status, direct_publish_enabled, public_profile_enabled, public_description,
              profile_image_url profileImageUrl, created_at, updated_at
       FROM businesses WHERE owner_user_id=? AND business_type='owner' AND id=?`
    : `SELECT id, business_type, legal_name, registration_number, license_number, tax_identifier,
              country_code, status, direct_publish_enabled, public_profile_enabled, public_description,
              profile_image_url profileImageUrl, created_at, updated_at
       FROM businesses WHERE owner_user_id=? AND business_type='owner'
       ORDER BY updated_at DESC, id DESC LIMIT 1`;
  const [[business]] = await database.execute(
    businessQuery,
    businessId ? [userId, businessId] : [userId]
  );
  const [[identity]] = await database.execute(
    `SELECT id, status, expires_at, document_type
     FROM identity_verifications WHERE user_id=?
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [userId]
  );
  const documents = business
    ? (await database.execute(
      `SELECT id, document_type, original_filename, created_at
       FROM business_documents WHERE business_id=? AND is_current=TRUE
       ORDER BY document_type`,
      [business.id]
    ))[0]
    : [];
  const identityExpiresAt = identity?.expires_at
    ? `${identity.expires_at instanceof Date ? identity.expires_at.toISOString().slice(0, 10) : String(identity.expires_at).slice(0, 10)}T23:59:59.999Z`
    : null;
  const identityStatus = identity?.status === 'approved' && identityExpiresAt
    && new Date(identityExpiresAt).getTime() < Date.now()
    ? 'expired'
    : identity?.status || 'not_submitted';
  return {
    identity: {
      status: identityStatus,
      expiresAt: identity?.expires_at || null,
      documentType: identity?.document_type || null
    },
    business: business ? {
      id: Number(business.id),
      businessType: business.business_type,
      legalName: business.legal_name,
      registrationNumber: business.registration_number,
      licenseNumber: business.license_number,
      taxIdentifier: business.tax_identifier,
      countryCode: business.country_code,
      status: business.status,
      directPublishEnabled: business.direct_publish_enabled === true || business.direct_publish_enabled === 1,
      publicProfileEnabled: business.public_profile_enabled === true || business.public_profile_enabled === 1,
      publicDescription: business.public_description || '',
      profileImageUrl: business.profileImageUrl || null,
      createdAt: business.created_at,
      updatedAt: business.updated_at,
      documents: documents.map(document => ({
        id: Number(document.id),
        documentType: document.document_type,
        filename: document.original_filename,
        createdAt: document.created_at
      }))
    } : null,
    publication: {
      businessType: business?.business_type,
      businessStatus: business?.status,
      directPublishEnabled: business?.direct_publish_enabled === true || business?.direct_publish_enabled === 1,
      identityStatus,
      identityExpiresAt: identity?.expires_at || null,
      documentTypes: documents.map(document => document.document_type)
    }
  };
}

async function getOwnerOrganizationsData(database, userId) {
  const entitlements = await getEntitlements(database, userId, 'owners');
  const limit = entitlements.limits.max_organizations;
  const [businesses] = await database.execute(
    `SELECT id, legal_name legalName, registration_number registrationNumber,
       license_number licenseNumber, tax_identifier taxIdentifier, country_code countryCode,
       status, direct_publish_enabled directPublishEnabled,
       public_profile_enabled publicProfileEnabled, public_description publicDescription,
       profile_image_url profileImageUrl,
       created_at createdAt, updated_at updatedAt
     FROM businesses WHERE owner_user_id=? AND business_type='owner'
     ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  const businessIds = businesses.map((business) => Number(business.id));
  if (!businessIds.length) {
    return {
      organizations: [],
      organizationLimit: limit,
      subscription: {
        planName: entitlements.plan.name,
        planKey: entitlements.plan.planKey,
      },
    };
  }
  const placeholders = businessIds.map(() => '?').join(', ');
  const [documents] = await database.execute(
    `SELECT id, business_id businessId, document_type documentType,
       original_filename filename, created_at createdAt
     FROM business_documents WHERE business_id IN (${placeholders}) AND is_current=TRUE
     ORDER BY created_at DESC`,
    businessIds
  );
  const [properties] = await database.execute(
    `SELECT l.id, l.business_id businessId, l.title, l.slug, l.status,
       l.booking_mode bookingMode, l.transaction_type transactionType,
       pt.name propertyType, l.city, l.agent_user_id agentUserId
     FROM listings l JOIN property_types pt ON pt.id=l.property_type_id
     WHERE l.owner_user_id=? AND l.business_id IN (${placeholders}) AND l.deleted_at IS NULL
     ORDER BY l.updated_at DESC`,
    [userId, ...businessIds]
  );
  const [agents] = await database.execute(
    `SELECT sa.business_id businessId, sa.id assignmentId, sa.subagent_user_id userId,
       sa.label, sa.status, u.email, p.first_name firstName, p.last_name lastName,
       p.avatar_url profileImageUrl, p.city,
       'owner_created' source, 'agent' organizationRole, FALSE canManageOrganization, TRUE canManageProperties,
       NULL accessRequestStatus, NULL requestedOrganizationRole,
       NULL requestedCanManageProperties, NULL accessRequestedAt
     FROM agent_subaccounts sa JOIN users u ON u.id=sa.subagent_user_id
     JOIN user_profiles p ON p.user_id=u.id
     WHERE sa.main_agent_user_id=? AND sa.business_id IN (${placeholders})
     UNION ALL
     SELECT invitation.business_id businessId, invitation.id assignmentId,
       invitation.agent_user_id userId, 'Independent agent' label, invitation.status,
       u.email, p.first_name firstName, p.last_name lastName,
       COALESCE(NULLIF(ap.profile_image_url,''),p.avatar_url) profileImageUrl, p.city, 'independent' source,
       invitation.organization_role organizationRole,
       invitation.can_manage_organization canManageOrganization,
       invitation.can_manage_properties canManageProperties,
       invitation.access_request_status accessRequestStatus,
       invitation.requested_organization_role requestedOrganizationRole,
       invitation.requested_can_manage_properties requestedCanManageProperties,
       invitation.access_requested_at accessRequestedAt
     FROM business_agent_invitations invitation
     JOIN users u ON u.id=invitation.agent_user_id
     LEFT JOIN user_profiles p ON p.user_id=u.id
     LEFT JOIN agent_profiles ap ON ap.user_id=u.id
     WHERE invitation.business_id IN (${placeholders})
     ORDER BY businessId, lastName, firstName`,
    [userId, ...businessIds, ...businessIds]
  );
  return {
    organizations: businesses.map((business) => ({
      ...business,
      id: Number(business.id),
      directPublishEnabled: business.directPublishEnabled === true || business.directPublishEnabled === 1,
      publicProfileEnabled: business.publicProfileEnabled === true || business.publicProfileEnabled === 1,
      properties: properties.filter((property) => Number(property.businessId) === Number(business.id)),
      agents: agents.filter((agent) => Number(agent.businessId) === Number(business.id)).map((agent) => ({
        ...agent,
        assignmentId: Number(agent.assignmentId),
        userId: Number(agent.userId),
        organizationRole: agent.organizationRole || 'agent',
        canManageOrganization: agent.canManageOrganization === true || agent.canManageOrganization === 1,
        canManageProperties: agent.canManageProperties === true || agent.canManageProperties === 1,
        accessRequestStatus: agent.accessRequestStatus || null,
        requestedOrganizationRole: agent.requestedOrganizationRole || null,
        requestedCanManageProperties: agent.requestedCanManageProperties === null
          || agent.requestedCanManageProperties === undefined
          ? null
          : agent.requestedCanManageProperties === true || agent.requestedCanManageProperties === 1,
        accessRequestedAt: agent.accessRequestedAt || null,
      })),
      documents: documents.filter((document) => Number(document.businessId) === Number(business.id)).map((document) => ({
        ...document,
        id: Number(document.id),
      })),
    })),
    organizationLimit: limit,
    subscription: {
      planName: entitlements.plan.name,
      planKey: entitlements.plan.planKey,
    },
  };
}
async function notifyAdministrators(notification) {
  const [admins] = await pool.query(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
     WHERE u.status="active" AND r.name="administrator"`
  );
  const channels = notification.channels || ['email', 'in_app'];
  await Promise.all(admins.map(admin => notifyUser(admin.id, {
    ...notification,
    channels,
    bypassPreferences: true,
  })));
}

async function notifySecurityAdministrators(notification) {
  const [admins] = await pool.query(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
     WHERE u.status='active' AND r.name='administrator'`
  );
  await Promise.all(admins.map(admin => notifyUser(admin.id, {
    ...notification,
    dedupeKey: notification.dedupeKey
      ? `${notification.dedupeKey}:admin:${Number(admin.id)}`.slice(0, 190)
      : null,
    bypassPreferences: true,
  })));
}

securityAlerts = createSecurityAlertService({
  pool,
  notifyAdmins: notifySecurityAdministrators,
});

async function saveIdentityVerification(database, userId, submission) {
  const stored = await storePrivateDocument(submission.document, userId);
  const storedBack = submission.backDocument
    ? await storePrivateDocument(submission.backDocument, userId)
    : null;
  const storedSelfie = await storePrivateDocument(submission.selfie, userId);
  const [result] = await database.execute(
    `INSERT INTO identity_verifications
     (user_id,document_type,document_country,document_last4,document_file_key,encryption_version,
      id_number_encrypted,full_name,date_of_birth,back_document_file_key,selfie_file_key,consent_at,status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), "pending")`,
    [
      userId,
      submission.documentType,
      submission.documentCountry,
      submission.idNumber.slice(-4),
      stored.key,
      stored.encryptionVersion,
      encryptSecret(submission.idNumber),
      submission.fullName,
      submission.dateOfBirth,
      storedBack?.key || null,
      storedSelfie.key
    ]
  );
  return result.insertId;
}

app.post('/api/auth/register', signupLimiter, identityDocumentUpload, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    if (!(await isFeatureEnabled('new_registrations'))) return res.status(503).json({ error: 'New registrations are temporarily paused' });
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const firstName = String(req.body.firstName || '').trim();
    const lastName = String(req.body.lastName || '').trim();
    const role = String(req.body.role || 'tenant');
    const details = registrationDetails(req.body);
    const identity = ['agent', 'property_owner'].includes(role)
      ? validateIdentityDocuments(req.body, req.files)
      : null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !strongPassword(password)) return res.status(400).json({ error: 'Enter a valid email and a strong password with at least 12 characters, including three character types' });
    if (!firstName || !lastName) return res.status(400).json({ error: 'First name and last name are required' });
    if (!['tenant', 'property_owner', 'agent'].includes(role)) return res.status(400).json({ error: 'Choose Tenant, Property owner, or Agent' });
    if (identity?.error) return res.status(400).json({ error: identity.error });
    if (details.error) return res.status(400).json({ error: details.error });
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO users (email,phone,password_hash,status,email_verified_at)
       VALUES (?,?,?,'active',NULL)`,
      [email, details.phone || null, await bcrypt.hash(password, 12)]
    );
    await connection.execute('INSERT INTO user_profiles (user_id, first_name, last_name, avatar_url, city, bio) VALUES (?, ?, ?, ?, ?, ?)', [result.insertId, firstName, lastName, DEFAULT_PROFILE_AVATAR, details.city || null, details.bio || null]);
    await assignUserRoles(
      connection,
      result.insertId,
      role === 'property_owner' ? ['tenant', 'property_owner'] : [role]
    );
    if (['agent', 'property_owner'].includes(role)) {
      await connection.execute(
        'INSERT INTO agent_profiles (user_id, phone, bio, agency_name, approval_status) VALUES (?, ?, ?, ?, "pending")',
        [result.insertId, details.phone || null, details.bio || null, role === 'agent' ? details.agencyName || null : null]
      );
    }
    if (identity?.value) await saveIdentityVerification(connection, result.insertId, identity.value);
    await connection.commit();
    void sendEmailVerification(result.insertId, email, req.ip)
      .catch(error => console.error('Signup verification email could not be queued:', error.message));
    if (['agent', 'property_owner'].includes(role)) {
      const label = role === 'agent' ? 'agent' : 'property owner';
      void notifyAdministrators({
        type: 'professional_registration_pending',
        title: `New ${label} registration needs review`,
        body: `${firstName} ${lastName} (${email}) submitted a ${label} registration for administrator review.`,
        data: { userId: result.insertId, role }
      }).catch(error => console.error('Professional registration notification failed:', error.message));
      return res.status(201).json({
        ok: true,
        role,
        roles: [role],
        pendingApproval: true,
        requiresLogin: true,
        message: `Your ${label} account is ready. Check your email to verify your address. Professional features remain restricted until an administrator approves your profile.`,
        approvalContact
      });
    }
    res.status(201).json({ ok: true, role, roles: [role], requiresLogin: true, email, emailVerificationSent: true });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'An account with that email or phone already exists. Try signing in instead.' });
    next(error);
  } finally { connection.release(); }
});

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.username || '').toLowerCase().trim();
    const [rows] = await pool.execute(
      'SELECT u.id, u.status, u.password_hash, u.mfa_enabled, u.mfa_secret_encrypted, u.failed_login_count, u.failed_login_round, u.login_locked_until, MAX(u.last_failed_login_at) last_failed_login_at, u.require_password_change, p.first_name firstName, p.last_name lastName, GROUP_CONCAT(r.name ORDER BY CASE WHEN r.name="property_owner" THEN 0 ELSE 1 END, r.name) roles FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE (u.email=? OR u.username=? OR u.phone=?) AND u.status IN ("active","pending","suspended") GROUP BY u.id, u.status, p.first_name, p.last_name',
      [identifier, identifier, identifier]
    );
    const user = rows[0];
    const identifierHash = crypto.createHash('sha256').update(identifier).digest();
    const [ipFailures] = await pool.execute(
      'SELECT COUNT(*) failed FROM login_attempts WHERE ip_address=INET6_ATON(?) AND successful=FALSE AND attempted_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)',
      [req.ip]
    );
    const ipFailedCount = Number(ipFailures[0]?.failed || 0);
    if (ipFailedCount >= 5) {
      return res.status(429).json({ error: 'Too many sign-in attempts from this network. Try again in 15 minutes.' });
    }
    if (user?.login_locked_until && new Date(user.login_locked_until).getTime() > Date.now()) {
      const remainingMinutes = Math.max(1, Math.ceil((new Date(user.login_locked_until).getTime() - Date.now()) / 60000));
      return res.status(423).json({ error: `This sign-in is temporarily locked. Try again in ${remainingMinutes} minutes.` });
    }
    const submittedPassword = String(req.body.password || '');
    let passwordValid = false;
    let temporaryPassword = false;
    if (['active', 'pending'].includes(user?.status) && user.password_hash) {
      passwordValid = await bcrypt.compare(submittedPassword, user.password_hash);
    }
    if (!passwordValid && user?.status === 'active') {
      const [temporaryRows] = await pool.execute(
        'SELECT id, request_id, password_hash FROM temporary_passwords WHERE user_id=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP()',
        [user.id]
      );
      for (const temporary of temporaryRows) {
        if (await bcrypt.compare(submittedPassword, temporary.password_hash)) {
          temporaryPassword = true;
          passwordValid = true;
          await pool.execute('UPDATE temporary_passwords SET used_at=UTC_TIMESTAMP() WHERE id=?', [temporary.id]);
          await pool.execute(
            'UPDATE password_reset_requests SET status="completed" WHERE id=?',
            [temporary.request_id]
          );
          break;
        }
      }
    }
    if (!passwordValid) {
      await pool.execute(
        'INSERT INTO login_attempts (user_id, identifier_hash, ip_address, successful) VALUES (?, ?, INET6_ATON(?), FALSE)',
        [user?.id || null, identifierHash, req.ip]
      );
      await pool.execute('INSERT INTO security_events (event_type, ip_address, metadata) VALUES ("failed_login", INET6_ATON(?), ?)', [req.ip, JSON.stringify({ identifier: identifierHash.toString('hex') })]);
      let repeatedLogin = ipFailedCount + 1 >= 5;
      if (user) {
        const staleRound = user.last_failed_login_at
          && new Date(user.last_failed_login_at).getTime() < Date.now() - 24 * 60 * 60 * 1000;
        let failedCount = staleRound ? 1 : Number(user.failed_login_count || 0) + 1;
        let failedRound = staleRound ? 0 : Number(user.failed_login_round || 0);
        let lockedUntil = null;
        if (failedCount % 5 === 0) {
          repeatedLogin = true;
          const lockout = loginLockoutForFailureCount(failedCount, failedRound);
          failedRound = lockout.round;
          lockedUntil = new Date(Date.now() + lockout.minutes * 60 * 1000);
        }
        await pool.execute(
          'UPDATE users SET failed_login_count=?, failed_login_round=?, login_locked_until=?, last_failed_login_at=UTC_TIMESTAMP() WHERE id=?',
          [failedCount, failedRound, lockedUntil, user.id]
        );
      }
      if (repeatedLogin) {
        recordSecurityAlertSafely('repeated_failed_login', 'auth', req, '/api/auth/login');
      }
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const roles = user.roles ? user.roles.split(',').filter(isSupportedRole) : [];
    const [loginAttempt] = await pool.execute(
      'INSERT INTO login_attempts (user_id, identifier_hash, ip_address, successful) VALUES (?, ?, INET6_ATON(?), TRUE)',
      [user.id, identifierHash, req.ip]
    );
    await pool.execute(
      'UPDATE users SET failed_login_count=0, failed_login_round=0, login_locked_until=NULL, last_failed_login_at=NULL, require_password_change=IF(?=TRUE,TRUE,require_password_change) WHERE id=?',
      [temporaryPassword, user.id]
    );
    if (!temporaryPassword && /^\$2[aby]\$/.test(user.password_hash || '') && bcrypt.getRounds(user.password_hash) < 12) {
      await pool.execute('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(submittedPassword, 12), user.id]);
    }
    if (user.status === 'pending') {
      return res.status(403).json({ pendingApproval: true, error: 'Your team account is awaiting administrator approval. Contact Makazi Go support if you need an update.' });
    }
    if (!roles.some(isSupportedRole)) return res.status(403).json({ error: 'This account role is no longer supported. Contact Makazi Go support.' });
    if (user.mfa_enabled) {
      if (!req.body.mfaCode) return res.json({ mfaRequired: true });
      if (!user.mfa_secret_encrypted || !(await verify({ token: req.body.mfaCode, secret: decryptSecret(user.mfa_secret_encrypted) })).valid) return res.status(401).json({ error: 'Invalid MFA code' });
    }
    const [[recentFailures]] = await pool.query(
      `SELECT COUNT(*) failedCount FROM login_attempts
       WHERE user_id=? AND successful=FALSE AND attempted_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 15 MINUTE)`,
      [user.id]
    );
    if (Number(recentFailures?.failedCount || 0) >= 3) {
      void notifyUser(user.id, {
        type: 'security_suspicious_login',
        title: 'Security alert: unusual sign-in activity',
        body: 'A successful sign-in followed several failed attempts. If this was not you, secure your account and contact support.',
        data: { event: 'suspicious_login' },
        channels: ['email', 'push'],
        dedupeKey: `account-security:suspicious-login:${user.id}:${Math.floor(Date.now() / 900000)}`,
      }).catch(error => console.error('Suspicious-login alert could not be queued:', error.message));
    }
    const deviceHash = hashClientDeviceId(req.body.deviceId || req.get('x-makazi-device-id'));
    if (deviceHash) {
      void registerAuthenticatedDevice(user.id, deviceHash, req, '/api/auth/login')
        .catch(error => console.error(JSON.stringify({
          level: 'error',
          event: 'device_registration_failed',
          requestId: req.requestId || null,
          errorType: error?.name || 'Error',
        })));
    }
    await pool.execute('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?', [user.id]);
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.cookie.maxAge = req.body.rememberMe ? 1000 * 60 * 60 * 24 * 30 : 1000 * 60 * 60 * 8;
    const [[subaccount]] = await pool.query(
      `SELECT sa.id, sa.main_agent_user_id mainAgentId, sa.label, sa.status, sub.status userStatus
       FROM agent_subaccounts sa JOIN users sub ON sub.id=sa.subagent_user_id
       WHERE sa.subagent_user_id=?`,
      [user.id]
    );
    if (subaccount && !isActiveSubAgent(subaccount)) return res.status(403).json({ error: 'Your sub-agent access is no longer active' });
    let permissions = [];
    if (subaccount) {
      const [permissionRows] = await pool.query('SELECT permission_key permission FROM agent_subaccount_permissions WHERE subaccount_id=?', [subaccount.id]);
      permissions = permissionRows.map(row => row.permission);
    }
    req.session.user = { id: user.id, firstName: user.firstName || '', lastName: user.lastName || '', roles, isSubAgent: Boolean(subaccount), mainAgentId: subaccount?.mainAgentId || null, accountLabel: subaccount?.label || null, permissions, requirePasswordChange: temporaryPassword || Boolean(user.require_password_change) };
    res.json({ ok: true, roles: req.session.user.roles, requirePasswordChange: req.session.user.requirePasswordChange });
  } catch (error) { next(error); }
});

app.post('/api/auth/email-verification/confirm', recoveryLimiter, async (req, res, next) => {
  const token = typeof req.body.token === 'string' ? req.body.token : '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return res.status(400).json({ error: 'This verification link is invalid or expired.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[verification]] = await connection.query(
      `SELECT evt.id,evt.user_id,u.email_verified_at
       FROM email_verification_tokens evt JOIN users u ON u.id=evt.user_id
       WHERE evt.token_hash=? AND evt.used_at IS NULL AND evt.expires_at>UTC_TIMESTAMP() AND u.status<>'deleted'
       FOR UPDATE`,
      [hashResetToken(token)]
    );
    if (!verification) {
      await connection.rollback();
      return res.status(400).json({ error: 'This verification link is invalid or expired. Request a new one.' });
    }
    await connection.execute('UPDATE users SET email_verified_at=COALESCE(email_verified_at,UTC_TIMESTAMP()) WHERE id=?', [verification.user_id]);
    await connection.execute('UPDATE email_verification_tokens SET used_at=UTC_TIMESTAMP() WHERE id=?', [verification.id]);
    await connection.commit();
    res.json({ ok: true, message: 'Email verified. You can now sign in.' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/auth/email-verification/resend', recoveryLimiter, async (req, res, next) => {
  const genericResponse = { ok: true, message: 'If the account needs verification, a new link has been sent.' };
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.json(genericResponse);
    const [[user]] = await pool.query(
      'SELECT id,email,email_verified_at FROM users WHERE email=? AND status IN ("active","pending") LIMIT 1',
      [email]
    );
    if (!user || user.email_verified_at) return res.json(genericResponse);
    try {
      const sent = await sendEmailVerification(user.id, user.email, req.ip);
      if (!sent) console.warn('Email verification resend skipped: Resend email is not configured.');
    } catch (emailError) {
      console.error('Email verification resend failed:', emailError.message);
    }
    return res.json(genericResponse);
  } catch (error) { next(error); }
});

app.post('/api/auth/password-reset/request', recoveryLimiter, async (req, res, next) => {
  const genericResponse = { ok: true, message: 'If an account matches that email address, a password reset link has been sent.' };
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.phone || '').trim().toLowerCase();
    const note = String(req.body.note || '').trim().slice(0, 1000) || null;
    const [[user]] = await pool.query(
      'SELECT id,email FROM users WHERE (email=? OR phone=? OR username=?) AND status IN ("active","pending") LIMIT 1',
      [identifier, identifier, identifier]
    );
    await pool.execute(
      'INSERT INTO password_reset_requests (user_id, status, note, requested_ip) VALUES (?, "pending", ?, INET6_ATON(?))',
      [user?.id || null, note, req.ip]
    );
    if (user?.email) {
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.execute(
        'UPDATE password_reset_tokens SET used_at=COALESCE(used_at,UTC_TIMESTAMP()) WHERE user_id=? AND used_at IS NULL',
        [user.id]
      );
      await pool.execute(
        'INSERT INTO password_reset_tokens (user_id,token_hash,expires_at,requested_ip) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? MINUTE),?)',
        [user.id, hashResetToken(token), PASSWORD_RESET_TTL_MINUTES, req.ip]
      );
      await pool.execute(
        `UPDATE notification_delivery_jobs SET status='skipped',last_error='Superseded by a newer password reset link'
         WHERE user_id=? AND type='password_reset_requested' AND channel='email' AND status='queued'`,
        [user.id]
      );
      void queueEmail({
        userId: user.id,
        to: user.email,
        type: 'password_reset_requested',
        subject: 'Reset your Makazi Go password',
        text: `We received a request to reset your Makazi Go password. This secure link expires in ${PASSWORD_RESET_TTL_MINUTES} minutes. If you did not request it, you can ignore this email.`,
        actionUrl: `${publicAppUrl()}/index.html?reset=${encodeURIComponent(token)}`,
        actionLabel: 'Reset password'
      }).catch(error => console.error('Password reset email could not be queued:', error.message));
    }
    return res.json(genericResponse);
  } catch (error) { next(error); }
});

app.post('/api/auth/password-reset/complete', recoveryLimiter, async (req, res, next) => {
  const token = typeof req.body.token === 'string' ? req.body.token : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token) || !strongPassword(password)) {
    return res.status(400).json({ error: 'Use a valid reset link and a strong password with at least 12 characters, including three character types' });
  }
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[reset]] = await connection.query(
      `SELECT pr.id, pr.user_id, u.status, u.email
       FROM password_reset_tokens pr JOIN users u ON u.id=pr.user_id
       WHERE pr.token_hash=? AND pr.used_at IS NULL AND pr.expires_at>UTC_TIMESTAMP()
       FOR UPDATE`,
      [hashResetToken(token)]
    );
    if (!reset || !['active', 'pending'].includes(reset.status)) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({ error: 'This password reset link is invalid or expired. Request a new one.' });
    }
    await connection.execute('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(password, 12), reset.user_id]);
    await connection.execute('UPDATE password_reset_tokens SET used_at=UTC_TIMESTAMP() WHERE id=?', [reset.id]);
    await sessionStore.destroyUserSessions(reset.user_id, connection);
    await connection.commit();
    transactionStarted = false;
    req.session.destroy(() => {});
    void queueEmail({
      userId: reset.user_id,
      to: reset.email,
      type: 'password_changed',
      subject: 'Your Makazi Go password was changed',
      text: 'Your account password was changed successfully. If you did not make this change, contact Makazi Go support immediately.'
    }).catch(emailError => console.error('Password change email could not be queued:', emailError.message));
    recordSecurityAlertSafely('password_changed', 'auth', req, '/api/auth/password-reset/complete');
    res.json({ ok: true, message: 'Your password has been updated. Sign in with your new password.' });
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/auth/logout', requireAuth, (req, res, next) => req.session.destroy(error => error ? next(error) : res.status(204).end()));
app.get('/api/auth/me', (req, res, next) => req.session.user?.id ? requireAuth(req, res, next) : next(), async (req, res, next) => {
  try {
    if (req.get('x-staynest-guest') === '1') return res.json({ user: null, impersonating: false, guest: true });
    const sessionUser = req.session.user;
    if (!sessionUser?.id) return res.json({ user: sessionUser || null, impersonating: Boolean(req.session.impersonator) });
    const [[fresh]] = await pool.query(
      `SELECT u.id, p.first_name firstName, p.last_name lastName, p.avatar_url avatarUrl,
              u.mfa_enabled mfaEnabled,
              COALESCE(ap.profile_image_url, p.avatar_url) profileImageUrl,
              ap.approval_status professionalApprovalStatus,
              GROUP_CONCAT(r.name ORDER BY CASE WHEN r.name='property_owner' THEN 0 ELSE 1 END, r.name SEPARATOR ',') roles
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN user_roles ur ON ur.user_id=u.id
       LEFT JOIN roles r ON r.id=ur.role_id
       WHERE u.id=? AND u.status='active'
       GROUP BY u.id, p.first_name, p.last_name, p.avatar_url, u.mfa_enabled, ap.profile_image_url, ap.approval_status`,
      [sessionUser.id]
    );
    if (!fresh) return res.json({ user: null, impersonating: Boolean(req.session.impersonator) });
    const roles = sessionUser.isSubAgent ? sessionUser.roles : fresh.roles ? fresh.roles.split(',') : [];
    const activeRole = resolveActiveRole(sessionUser.activeRole, roles);
    req.session.user = {
      ...sessionUser,
      ...fresh,
      roles,
      activeRole,
      professionalApprovalStatus: roles.some(role => professionalRoles.includes(role))
        ? fresh.professionalApprovalStatus || 'approved'
        : null,
      professionalApprovalContact: roles.some(role => professionalRoles.includes(role))
        && (fresh.professionalApprovalStatus || 'approved') !== 'approved'
        ? approvalContact
        : null
    };
    res.json({ user: req.session.user, impersonating: Boolean(req.session.impersonator) });
  } catch (error) { next(error); }
});

app.post('/api/auth/active-role', requireAuth, async (req, res, next) => {
  const role = typeof req.body.role === 'string' ? req.body.role : '';
  const roles = Array.isArray(req.session.user.roles) ? req.session.user.roles : [];
  if (!['agent', 'property_owner'].includes(role)) {
    return res.status(400).json({ error: 'Choose a supported professional role.' });
  }
  if (!canSelectActiveRole(role, roles)) {
    return res.status(403).json({ error: 'This account does not have access to that role.' });
  }
  req.session.user.activeRole = role;
  try {
    await new Promise((resolve, reject) => {
      req.session.save(error => error ? reject(error) : resolve());
    });
    res.json({ user: req.session.user });
  } catch (error) {
    next(error);
  }
});

app.get('/api/tenant/profile', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const [[profile]] = await pool.query(
      'SELECT u.id, u.email, u.phone, p.first_name firstName, p.last_name lastName, p.avatar_url avatarUrl, p.bio, p.city FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=? AND u.status="active"',
      [req.session.user.id]
    );
    const [following] = await pool.query(
      `SELECT u.id, p.first_name firstName, p.last_name lastName, ap.profile_image_url profileImageUrl, ap.bio,
        COALESCE(ap.followers_count, 0) followers, MAX(ab.badge_label) badgeLabel
       FROM agent_follows f
       JOIN users u ON u.id=f.agent_user_id AND u.status="active"
       JOIN user_profiles p ON p.user_id=u.id
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id AND r.name="agent"
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
       WHERE f.follower_user_id=?        GROUP BY u.id, p.first_name, p.last_name, ap.profile_image_url, ap.bio, ap.followers_count, f.created_at ORDER BY f.created_at DESC`,
      [req.session.user.id]
    );
    const [wishlist] = await pool.query(
      `SELECT l.id, l.title, l.city, l.currency, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') coverUrl
       FROM saved_listings s JOIN listings l ON l.id=s.listing_id
       WHERE s.user_id=? AND ${listingPlanVisibilitySql('l')}
       ORDER BY s.created_at DESC`,
      [req.session.user.id]
    );
    res.json({ profile, following, wishlist });
  } catch (error) { next(error); }
});

app.post('/api/tenant/profile/photo', requireAuth, requireRole('tenant'), upload.single('profilePic'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, WebP, or AVIF profile image' });
    const stored = await storeUserProfileImage(req.file, req.session.user.id);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await persistProfileImageUrl(connection, req.session.user.id, stored.url);
      await audit(req, 'tenant_profile_photo_updated', 'user_profile', req.session.user.id, {}, connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    req.session.user.avatarUrl = stored.url;
    req.session.user.profileImageUrl = stored.url;
    res.json({ avatarUrl: stored.url, profileImageUrl: stored.url });
  } catch (error) { next(error); }
});

app.patch('/api/tenant/profile', requireAuth, requireRole('tenant'), async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const firstName = normalizeProfileName(req.body.firstName);
    const lastName = normalizeProfileName(req.body.lastName);
    const phone = String(req.body.phone || '').trim().slice(0, 32);
    const city = normalizeProfileName(String(req.body.city || '').trim()).slice(0, 100);
    const bio = normalizeProfileBio(req.body.bio);
    if (!firstName || !lastName) return res.status(400).json({ error: 'First name and last name are required' });
    if (phone && !/^\+?[0-9][0-9\s().-]{6,24}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number' });
    await connection.beginTransaction();
    await connection.execute('INSERT INTO user_profiles (user_id, first_name, last_name, display_name) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE first_name=VALUES(first_name), last_name=VALUES(last_name)', [req.session.user.id, firstName, lastName, `${firstName} ${lastName}`.slice(0, 160)]);
    await connection.execute('UPDATE users SET phone=? WHERE id=?', [phone || null, req.session.user.id]);
    await connection.execute('UPDATE user_profiles SET first_name=?, last_name=?, display_name=?, bio=?, city=? WHERE user_id=?', [firstName, lastName, `${firstName} ${lastName}`.slice(0, 160), bio, city || null, req.session.user.id]);
    await audit(req, 'tenant_profile_updated', 'user_profile', req.session.user.id, {}, connection);
    await connection.commit();
    req.session.user.firstName = firstName;
    req.session.user.lastName = lastName;
    res.json({ ok: true, profile: { firstName, lastName, phone, city, bio } });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That phone number is already in use' });
    next(error);
  } finally { connection.release(); }
});

app.get('/api/agents/:id/profile', async (req, res, next) => {
  try {
    const [[profile]] = await pool.query(
      `SELECT u.id, u.email, p.first_name firstName, p.last_name lastName, p.avatar_url avatarUrl, p.city,
        p.owner_profile_enabled ownerProfileEnabled,
        EXISTS(SELECT 1 FROM user_roles ownerRole JOIN roles ownerRoleName ON ownerRoleName.id=ownerRole.role_id
          WHERE ownerRole.user_id=u.id AND ownerRoleName.name='property_owner') isOwner,
        COALESCE(NULLIF(ap.phone,''),NULLIF(u.phone,'')) phone,
        ap.bio, ap.agency_name agencyName, COALESCE(NULLIF(ap.profile_image_url,''),NULLIF(p.avatar_url,'')) profileImageUrl,
        ap.specializations, ap.service_areas serviceAreas,
        COALESCE(ap.followers_count,0) followers, COALESCE(ap.following_count,0) following,
        (u.last_login_at >= UTC_TIMESTAMP() - INTERVAL 15 MINUTE) online,
        ab.badge_label badgeLabel, ab.expires_at badgeExpiresAt,
        (SELECT AVG(r.rating) FROM agent_reviews r WHERE r.agent_user_id=u.id AND r.status="published") agentRating,
        (SELECT COUNT(*) FROM agent_reviews r WHERE r.agent_user_id=u.id AND r.status="published") agentReviewCount,
        (SELECT AVG(TIMESTAMPDIFF(MINUTE, b.created_at, b.confirmed_at))/60 FROM bookings b WHERE b.host_user_id=u.id AND b.confirmed_at IS NOT NULL) responseHours
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
       JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.id=? AND u.status="active" AND r.name IN ("agent","property_owner","agency","developer")
       ORDER BY ab.created_at DESC LIMIT 1`,
      [req.params.id]
    );
    if (!profile) return res.status(404).json({ error: 'Agent profile not found' });
    profile.ownerProfileEnabled = Number(profile.ownerProfileEnabled) === 1;
    const viewingOwnProfile = Number(req.session.user?.id) === Number(req.params.id);
    if (profile.isOwner && !profile.ownerProfileEnabled && !viewingOwnProfile) {
      return res.status(404).json({ error: 'This owner profile is not public.' });
    }
    if (profile.isOwner) {
      profile.email = null;
      profile.phone = null;
    }
    const [posts] = await pool.query(
      `SELECT l.id, l.title, l.description, l.city, l.currency, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice, l.status,
        EXISTS(SELECT 1 FROM listing_featured_promotions featured
          WHERE featured.listing_id=l.id AND featured.starts_at<=UTC_TIMESTAMP()
            AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') coverUrl,
        (SELECT lm.media_type FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) mediaType,
        (SELECT lm.caption FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) mediaCaption,
        (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id) likes,
        EXISTS(SELECT 1 FROM listing_likes myll WHERE myll.listing_id=l.id AND myll.user_id=?) liked,
        (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id) views,
        ROUND((LOG10(1 + (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id)) * 3) +
          (LOG10(1 + (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id)) * 0.75) +
          GREATEST(0, 2 - TIMESTAMPDIFF(DAY, COALESCE(l.published_at, l.created_at), UTC_TIMESTAMP()) / 30), 3) rankScore
       FROM listings l
       WHERE (l.agent_user_id=? OR l.owner_user_id=?)
         AND (?=0 OR l.status='published')
         AND (l.status="published" OR (l.status="pending_review" AND ?=?))
         AND (l.status<>"published" OR ${listingPlanVisibilitySql('l')})
       ORDER BY isFeatured DESC, rankScore DESC, l.created_at DESC`,
      [req.session.user?.id || 0, req.params.id, req.params.id, Number(Boolean(profile.isOwner)), req.session.user?.id || 0, req.params.id]
    );
    const [organizations] = profile.isOwner
      ? await pool.query(
        `SELECT id,legal_name legalName,profile_image_url profileImageUrl,public_description publicDescription
         FROM businesses WHERE owner_user_id=? AND business_type='owner'
           AND status='verified' AND public_profile_enabled=TRUE
         ORDER BY legal_name`,
        [req.params.id],
      )
      : [[]];
    let following = false;
    if (req.session.user) {
      const [[follow]] = await pool.query('SELECT 1 AS followed FROM agent_follows WHERE follower_user_id=? AND agent_user_id=?', [req.session.user.id, req.params.id]);
      following = Boolean(follow);
    }
    const [reviews] = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.agent_reply agentReply, TRUE verifiedInteraction,
        r.created_at createdAt, l.title listingTitle,
        COALESCE(p.first_name,'Makazi Go') firstName, COALESCE(p.last_name,'guest') lastName
       FROM agent_reviews r
       JOIN bookings b ON b.id=r.booking_id
       JOIN listings l ON l.id=b.listing_id
       LEFT JOIN user_profiles p ON p.user_id=r.author_user_id
       WHERE r.agent_user_id=? AND r.status="published"
       ORDER BY r.created_at DESC LIMIT 10`,
      [req.params.id]
    );
    res.json({ profile, listings: posts, posts, reviews, following, organizations });
  } catch (error) { next(error); }
});

app.get('/api/agents/:id/followers', async (req, res, next) => {
  try {
    const [users] = await pool.execute(
      'SELECT u.id, p.first_name firstName, p.last_name lastName, r.name role, ap.profile_image_url profileImageUrl FROM agent_follows f JOIN users u ON u.id=f.follower_user_id JOIN user_profiles p ON p.user_id=u.id LEFT JOIN agent_profiles ap ON ap.user_id=u.id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE f.agent_user_id=? ORDER BY f.created_at DESC LIMIT 100',
      [req.params.id]
    );
    res.json({ users });
  } catch (error) { next(error); }
});

app.get('/api/agents/:id/following', async (req, res, next) => {
  try {
    const [users] = await pool.execute(
      'SELECT u.id, p.first_name firstName, p.last_name lastName, r.name role, ap.profile_image_url profileImageUrl FROM agent_follows f JOIN users u ON u.id=f.agent_user_id JOIN user_profiles p ON p.user_id=u.id LEFT JOIN agent_profiles ap ON ap.user_id=u.id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE f.follower_user_id=? ORDER BY f.created_at DESC LIMIT 100',
      [req.params.id]
    );
    res.json({ users });
  } catch (error) { next(error); }
});

app.get('/api/agents', async (req, res, next) => {
  try {
    const { page, limit, offset } = boundedPage(req.query, { defaultLimit: 30, maxLimit: 100 });
    const directory = createProfessionalDirectoryPlan(req.query);
    if (directory.error) return res.status(400).json({ error: directory.error });
    const organizationSearch = directory.query
      ? `AND (
          CONCAT(p.first_name,' ',p.last_name) LIKE ? OR p.city LIKE ?
          OR ap.agency_name LIKE ? OR ap.bio LIKE ? OR sa.label LIKE ?
          OR EXISTS (
            SELECT 1 FROM business_agent_invitations searchableInvitation
            JOIN businesses searchableBusiness ON searchableBusiness.id=searchableInvitation.business_id
            WHERE searchableInvitation.agent_user_id=u.id AND searchableInvitation.status='accepted'
              AND searchableBusiness.status='verified' AND searchableBusiness.public_profile_enabled=TRUE
              AND (searchableBusiness.legal_name LIKE ? OR searchableBusiness.public_description LIKE ?)
          )
        )`
      : '';
    const [agents] = await pool.query(
      `SELECT u.id, COALESCE(p.first_name, 'Makazi Go') firstName, COALESCE(p.last_name, 'Agent') lastName, p.city,
        COALESCE(NULLIF(ap.profile_image_url,''),NULLIF(p.avatar_url,'')) profileImageUrl,
        ap.bio, ap.agency_name agencyName,
        (SELECT GROUP_CONCAT(DISTINCT publicBusiness.legal_name ORDER BY publicBusiness.legal_name SEPARATOR ', ')
         FROM business_agent_invitations publicInvitation
         JOIN businesses publicBusiness ON publicBusiness.id=publicInvitation.business_id
         WHERE publicInvitation.agent_user_id=u.id AND publicInvitation.status='accepted'
           AND publicBusiness.status='verified' AND publicBusiness.public_profile_enabled=TRUE) organizationNames,
        (SELECT COUNT(DISTINCT publicInvitation.business_id)
         FROM business_agent_invitations publicInvitation
         JOIN businesses publicBusiness ON publicBusiness.id=publicInvitation.business_id
         WHERE publicInvitation.agent_user_id=u.id AND publicInvitation.status='accepted'
           AND publicBusiness.status='verified' AND publicBusiness.public_profile_enabled=TRUE) organizationCount,
        (u.last_login_at >= UTC_TIMESTAMP() - INTERVAL 15 MINUTE) online,
        MAX(ab.badge_label) badgeLabel,
        ap.followers_count followers,
        COUNT(DISTINCT l.id) listings,
        COALESCE(ar.average_rating, 0) rating,
        COALESCE(ar.review_count, 0) reviewCount,
        ROUND((LOG10(1 + ap.followers_count) * 3) + (LOG10(1 + COUNT(DISTINCT l.id)) * 2) +
          (COALESCE(ar.average_rating, 0) * 1.5) + (LOG10(1 + COALESCE(SUM(ll.likes), 0)) * 1.5), 3) rankScore
       FROM users u
       JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id
       LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
       LEFT JOIN listings l ON l.agent_user_id=u.id AND l.status="published"
       LEFT JOIN (SELECT listing_id, COUNT(*) likes FROM listing_likes GROUP BY listing_id) ll ON ll.listing_id=l.id
       LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id AND sa.status='active'
       LEFT JOIN (
         SELECT agent_user_id,AVG(rating) average_rating,COUNT(*) review_count
         FROM agent_reviews WHERE status='published' GROUP BY agent_user_id
       ) ar ON ar.agent_user_id=u.id
       WHERE u.status="active" AND r.name="agent"
         ${organizationSearch}
       GROUP BY u.id, p.first_name, p.last_name, p.city, p.avatar_url, u.last_login_at, ap.profile_image_url, ap.bio, ap.agency_name, ap.followers_count, ar.average_rating, ar.review_count
       ORDER BY ${directory.orderBy} LIMIT ${limit} OFFSET ${offset}`,
      directory.like ? Array(7).fill(directory.like) : [],
    );
    res.json({
      agents,
      page,
      limit,
      sort: directory.sort,
      query: directory.query,
      algorithm: 'followers+listings+ratings+engagement'
    });
  } catch (error) { next(error); }
});

app.get('/api/owners', async (req, res, next) => {
  try {
    const { page, limit, offset } = boundedPage(req.query, { defaultLimit: 30, maxLimit: 100 });
    const directory = createProfessionalDirectoryPlan(req.query);
    if (directory.error) return res.status(400).json({ error: directory.error });
    const organizationSearch = directory.query
      ? `AND (
          CONCAT(p.first_name,' ',p.last_name) LIKE ? OR p.city LIKE ?
          OR COALESCE(NULLIF(ap.bio,''),p.bio,'') LIKE ?
          OR EXISTS (
            SELECT 1 FROM businesses searchableBusiness
            WHERE searchableBusiness.owner_user_id=u.id AND searchableBusiness.business_type='owner'
              AND searchableBusiness.status='verified' AND searchableBusiness.public_profile_enabled=TRUE
              AND (searchableBusiness.legal_name LIKE ? OR searchableBusiness.public_description LIKE ?)
          )
        )`
      : '';
    const [owners] = await pool.query(
      `SELECT u.id, p.first_name firstName, p.last_name lastName, p.city,
         COALESCE(NULLIF(ap.profile_image_url,''),NULLIF(p.avatar_url,'')) profileImageUrl,
         COALESCE(NULLIF(ap.bio,''),p.bio,'') bio,
         (SELECT GROUP_CONCAT(DISTINCT publicBusiness.legal_name ORDER BY publicBusiness.legal_name SEPARATOR ', ')
          FROM businesses publicBusiness
          WHERE publicBusiness.owner_user_id=u.id AND publicBusiness.business_type='owner'
            AND publicBusiness.status='verified' AND publicBusiness.public_profile_enabled=TRUE) organizationNames,
         (SELECT COUNT(*) FROM businesses publicBusiness
          WHERE publicBusiness.owner_user_id=u.id AND publicBusiness.business_type='owner'
            AND publicBusiness.status='verified' AND publicBusiness.public_profile_enabled=TRUE) organizationCount,
         (SELECT COUNT(*) FROM listings publicListing
          WHERE publicListing.owner_user_id=u.id AND publicListing.status='published' AND publicListing.deleted_at IS NULL
            AND ${listingPlanVisibilitySql('publicListing')}) propertyCount,
         ROUND(
           (SELECT COUNT(*) FROM businesses rankedBusiness
            WHERE rankedBusiness.owner_user_id=u.id AND rankedBusiness.business_type='owner'
              AND rankedBusiness.status='verified' AND rankedBusiness.public_profile_enabled=TRUE) * 3
           + LOG10(1 + (SELECT COUNT(*) FROM listings rankedListing
             WHERE rankedListing.owner_user_id=u.id AND rankedListing.status='published'
               AND rankedListing.deleted_at IS NULL AND ${listingPlanVisibilitySql('rankedListing')})) * 2,
           3
         ) rankScore
       FROM users u
       JOIN user_profiles p ON p.user_id=u.id
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       WHERE u.status='active' AND r.name='property_owner' AND p.owner_profile_enabled=TRUE
         ${organizationSearch}
       GROUP BY u.id,p.first_name,p.last_name,p.city,p.avatar_url,p.bio,ap.profile_image_url,ap.bio,u.created_at
       ORDER BY ${directory.orderBy} LIMIT ${limit} OFFSET ${offset}`,
      directory.like ? Array(directory.query ? 5 : 0).fill(directory.like) : [],
    );
    res.json({
      owners,
      page,
      limit,
      sort: directory.sort,
      query: directory.query
    });
  } catch (error) { next(error); }
});

app.get('/api/discover', async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim().slice(0, 100);
    const location = String(req.query.location || '').trim().slice(0, 100);
    const userId = req.session.user?.id || 0;
    const textLike = `%${query}%`;
    const locationLike = `%${location}%`;
    const [listings] = await pool.execute(
      `SELECT l.id, l.title, l.city, l.currency, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        l.agent_user_id agentId, l.average_rating rating, l.review_count reviewCount,
        (SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) coverUrl,
        ROUND(
          (CASE WHEN ? <> "" AND (l.title LIKE ? OR l.description LIKE ? OR l.city LIKE ? OR l.neighborhood LIKE ?) THEN 8 ELSE 0 END) +
          (CASE WHEN ? <> "" AND (l.city LIKE ? OR l.neighborhood LIKE ? OR l.address_line1 LIKE ?) THEN 7 ELSE 0 END) +
          (CASE WHEN l.city = (SELECT city FROM user_profiles WHERE user_id=?) THEN 5 ELSE 0 END) +
          (COALESCE(l.average_rating, 0) * 2) + (LOG10(1 + l.review_count) * 1.5) +
          (LOG10(1 + (SELECT COUNT(*) FROM listing_likes x WHERE x.listing_id=l.id)) * 2) +
          (LOG10(1 + (SELECT COUNT(*) FROM listing_views v WHERE v.listing_id=l.id)) * 0.75) +
          (CASE WHEN EXISTS (SELECT 1 FROM agent_follows f WHERE f.follower_user_id=? AND f.agent_user_id=l.agent_user_id) THEN 6 ELSE 0 END) +
          (CASE WHEN EXISTS (SELECT 1 FROM saved_listings s JOIN listings sl ON sl.id=s.listing_id WHERE s.user_id=? AND sl.city=l.city) THEN 4 ELSE 0 END) +
          GREATEST(0, 2 - TIMESTAMPDIFF(DAY, COALESCE(l.published_at, l.created_at), UTC_TIMESTAMP()) / 30), 3
        ) rankScore
       FROM listings l
       WHERE l.status="published" AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}
       ORDER BY rankScore DESC, l.published_at DESC LIMIT 40`,
      [query, textLike, textLike, textLike, textLike, location, locationLike, locationLike, locationLike, userId, userId, userId]
    );
    res.json({ listings, algorithm: 'relevance+location+freshness+engagement+personalized-affinity' });
  } catch (error) { next(error); }
});

app.get('/api/showcase/posts', async (_req, res, next) => {
  try {
    const [posts] = await pool.query(
      `SELECT l.id, l.agent_user_id agentId, l.title, l.description, l.city, l.currency,
        EXISTS(SELECT 1 FROM listing_featured_promotions featured
          WHERE featured.listing_id=l.id AND featured.starts_at<=UTC_TIMESTAMP()
            AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
        l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        l.average_rating rating, l.review_count reviewCount,
        p.first_name firstName, p.last_name lastName, ap.profile_image_url profileImageUrl,
        ap.followers_count followers, sa.label subagentLabel,
        ab.badge_label badgeLabel,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') coverUrl,
        (SELECT lm.media_type FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) mediaType,
        (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id) likes,
        (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id) views,
        ROUND(
          (COALESCE(l.average_rating, 0) * 2) +
          (LOG10(1 + l.review_count) * 1.5) +
          (LOG10(1 + (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id)) * 2) +
          (LOG10(1 + (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id)) * .75) +
          (LOG10(1 + COALESCE(ap.followers_count, 0)) * .5) +
          GREATEST(0, 2 - TIMESTAMPDIFF(DAY, COALESCE(l.published_at, l.created_at), UTC_TIMESTAMP()) / 30), 3
        ) rankScore
       FROM listings l
       JOIN users u ON u.id=l.agent_user_id AND u.status="active"
       JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
       LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id AND sa.status="active"
       WHERE l.status="published" AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}
       ORDER BY isFeatured DESC, rankScore DESC, l.published_at DESC, l.created_at DESC
       LIMIT 12`
    );
    res.json({ posts, algorithm: 'quality+engagement+freshness+agent-trust' });
  } catch (error) { next(error); }
});

app.get('/api/agent/posts/listings', requireAuth, requireAgentAccess('listings.create'), async (req, res, next) => {
  try {
    const [listings] = await pool.query(
      `SELECT l.id, l.title, l.description, l.city, l.currency, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        (SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) coverUrl
       FROM listings l WHERE l.agent_user_id=? AND l.status='published' AND l.deleted_at IS NULL ORDER BY l.published_at DESC, l.created_at DESC`,
      [agentOwnerId(req)]
    );
    res.json({ listings });
  } catch (error) { next(error); }
});

app.post('/api/agent/posts', requireAuth, requireAgentAccess('listings.create'), async (req, res, next) => {
  try {
    const listingId = Number(req.body?.listingId);
    const postType = String(req.body?.postType || '');
    const caption = String(req.body?.caption || '').trim().slice(0, 5000);
    const allowedTypes = new Set(['new_listing', 'price_drop', 'fresh_photos', 'now_available']);
    if (!Number.isSafeInteger(listingId) || !allowedTypes.has(postType) || !caption) return res.status(400).json({ error: 'Choose a listing, post type, and caption' });
    const amenityTags = Array.isArray(req.body?.amenityTags) ? req.body.amenityTags.map(tag => ({
      en: String(tag?.en || '').trim().slice(0, 80),
      sw: String(tag?.sw || '').trim().slice(0, 80)
    })).filter(tag => tag.en || tag.sw).slice(0, 12) : [];
    const [[listing]] = await pool.query('SELECT id FROM listings WHERE id=? AND agent_user_id=? AND status="published" AND deleted_at IS NULL', [listingId, agentOwnerId(req)]);
    if (!listing) return res.status(404).json({ error: 'Choose one of your published listings' });
    const [result] = await pool.execute('INSERT INTO posts (listing_id, post_type, caption, amenity_tags, status) VALUES (?, ?, ?, ?, "pending_review")', [listingId, postType, caption, JSON.stringify(amenityTags)]);
    await audit(req, 'agent_post_created', 'post', result.insertId, { listingId, postType });
    void notifyAdministrators({ type: 'post_pending_moderation', title: 'New agent post needs moderation', body: `A ${postType.replaceAll('_', ' ')} post is ready for review.`, data: { postId: result.insertId, listingId } }).catch(error => console.error('Post moderation notification failed:', error.message));
    res.status(201).json({ id: result.insertId, status: 'pending_review' });
  } catch (error) { next(error); }
});

app.get('/api/posts', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const sort = String(req.query.sort || 'rank');
    const order = sort === 'recent' ? 'po.created_at DESC' : sort === 'trusted' ? 'COALESCE(ap.followers_count, 0) DESC, rankScore DESC, po.created_at DESC' : 'rankScore DESC, po.created_at DESC';
    const [posts] = await pool.query(
      `SELECT po.id postId, po.listing_id listingId, po.post_type postType, po.caption, po.amenity_tags amenityTags,
        l.agent_user_id agentId, l.title, l.description, l.city, l.currency,
        l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        l.average_rating rating, l.review_count reviewCount,
        p.first_name firstName, p.last_name lastName, ap.profile_image_url profileImageUrl,
        ab.badge_label badgeLabel,
        EXISTS(SELECT 1 FROM identity_verifications iv WHERE iv.user_id=l.agent_user_id AND iv.status='approved' AND (iv.expires_at IS NULL OR iv.expires_at>=CURRENT_DATE)) verifiedAgent,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') mediaUrl,
        (SELECT lm.media_type FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) mediaType,
        (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id) likes,
        (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id) views,
        ROUND((COALESCE(l.average_rating, 0) * 2) + (LOG10(1 + l.review_count) * 1.5) + (LOG10(1 + (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id)) * 2) + (LOG10(1 + COALESCE(ap.followers_count, 0)) * 1.5), 3) rankScore,
        0 liked, 0 saved
       FROM posts po JOIN listings l ON l.id=po.listing_id AND l.status='published' AND l.deleted_at IS NULL
       JOIN users u ON u.id=l.agent_user_id AND u.status='active'
       JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
       WHERE po.status='published' ORDER BY ${order} LIMIT 60`
    );
    const [legacyPosts] = await pool.query(
      `SELECT NULL postId, l.id listingId, 'new_listing' postType, l.description caption, NULL amenityTags,
        l.agent_user_id agentId, l.title, l.description, l.city, l.currency,
        l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        l.average_rating rating, l.review_count reviewCount, p.first_name firstName, p.last_name lastName,
        ap.profile_image_url profileImageUrl, ab.badge_label badgeLabel,
        EXISTS(SELECT 1 FROM identity_verifications iv WHERE iv.user_id=l.agent_user_id AND iv.status='approved' AND (iv.expires_at IS NULL OR iv.expires_at>=CURRENT_DATE)) verifiedAgent,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') mediaUrl,
        (SELECT lm.media_type FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) mediaType,
        (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id) likes, (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id) views, 0 liked, 0 saved
       FROM listings l JOIN users u ON u.id=l.agent_user_id AND u.status='active' JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
       WHERE l.status='published' AND l.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM posts po WHERE po.listing_id=l.id AND po.status='published')
       ORDER BY l.published_at DESC, l.created_at DESC LIMIT 60`
    );
    const combined = [...posts, ...legacyPosts].slice(0, 60);
    res.json({ posts: combined, algorithm: posts.length ? 'posts+published-listings+engagement+agent-trust' : 'published-agents-basic-fallback', personalized: false });
  } catch (error) {
    if (error.code !== 'ER_NO_SUCH_TABLE') return next(error);
    try {
      const [posts] = await pool.query(
        `SELECT NULL postId, l.id listingId, 'new_listing' postType, l.description caption, NULL amenityTags,
          l.agent_user_id agentId, l.title, l.description, l.city, l.currency,
          l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
          l.average_rating rating, l.review_count reviewCount, p.first_name firstName, p.last_name lastName,
          ap.profile_image_url profileImageUrl, ab.badge_label badgeLabel,
          EXISTS(SELECT 1 FROM identity_verifications iv WHERE iv.user_id=l.agent_user_id AND iv.status='approved' AND (iv.expires_at IS NULL OR iv.expires_at>=CURRENT_DATE)) verifiedAgent,
          COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') mediaUrl,
          (SELECT lm.media_type FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) mediaType,
          (SELECT COUNT(*) FROM listing_likes ll WHERE ll.listing_id=l.id) likes, (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id) views, 0 liked, 0 saved
         FROM listings l JOIN users u ON u.id=l.agent_user_id AND u.status='active' JOIN user_profiles p ON p.user_id=u.id
         LEFT JOIN agent_profiles ap ON ap.user_id=u.id LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
         WHERE l.status='published' AND l.deleted_at IS NULL ORDER BY l.published_at DESC, l.created_at DESC LIMIT 60`
      );
      return res.json({ posts, algorithm: 'published-agents-legacy-fallback', personalized: false });
    } catch (fallbackError) { next(fallbackError); }
  }
});

async function recommendationPersonalizationEnabled(userId) {
  if (!userId) return false;
  const [[preference]] = await pool.query(
    'SELECT is_enabled enabled FROM recommendation_preferences WHERE user_id=?',
    [userId]
  );
  return preference ? Number(preference.enabled) === 1 : true;
}

app.get('/api/me/recommendation-preferences', requireAuth, async (req, res, next) => {
  try {
    res.json({
      enabled: await recommendationPersonalizationEnabled(req.session.user.id)
    });
  } catch (error) { next(error); }
});

app.patch('/api/me/recommendation-preferences', requireAuth, async (req, res, next) => {
  try {
    if (typeof req.body.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether recommendations may use your activity.' });
    }
    await pool.execute(
      `INSERT INTO recommendation_preferences (user_id,is_enabled)
       VALUES (?,?)
       ON DUPLICATE KEY UPDATE is_enabled=VALUES(is_enabled),updated_at=UTC_TIMESTAMP()`,
      [req.session.user.id, req.body.enabled]
    );
    if (!req.body.enabled) {
      await pool.execute(
        'DELETE FROM recommendation_search_event_queue WHERE user_id=?',
        [req.session.user.id]
      );
    }
    res.json({ enabled: req.body.enabled });
  } catch (error) { next(error); }
});

app.delete('/api/me/recommendation-history', requireAuth, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      'DELETE FROM recommendation_search_event_queue WHERE user_id=?',
      [req.session.user.id]
    );
    const [searches] = await connection.execute(
      'DELETE FROM recommendation_search_events WHERE user_id=?',
      [req.session.user.id]
    );
    const [views] = await connection.execute(
      'DELETE FROM listing_views WHERE viewer_user_id=?',
      [req.session.user.id]
    );
    const [feedback] = await connection.execute(
      'DELETE FROM recommendation_listing_feedback WHERE user_id=?',
      [req.session.user.id]
    );
    await connection.commit();
    res.json({
      cleared: true,
      searches: searches.affectedRows,
      views: views.affectedRows,
      feedback: feedback.affectedRows
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/recommendations/feedback', requireAuth, async (req, res, next) => {
  try {
    const listingId = Number(req.body.listingId);
    if (!Number.isSafeInteger(listingId) || listingId < 1 || req.body.feedback !== 'not_interested') {
      return res.status(400).json({ error: 'Choose a valid property and recommendation feedback.' });
    }
    const [[listing]] = await pool.execute(
      `SELECT l.id FROM listings l
       WHERE l.id=? AND l.status='published' AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}`,
      [listingId]
    );
    if (!listing) return res.status(404).json({ error: 'This property is not available for recommendation feedback.' });
    await pool.execute(
      `INSERT INTO recommendation_listing_feedback (user_id,listing_id,feedback)
       VALUES (?,?,'not_interested')
       ON DUPLICATE KEY UPDATE feedback=VALUES(feedback),created_at=UTC_TIMESTAMP()`,
      [req.session.user.id, listingId]
    );
    res.json({ listingId, feedback: 'not_interested' });
  } catch (error) { next(error); }
});

app.delete('/api/recommendations/feedback/:listingId', requireAuth, async (req, res, next) => {
  try {
    const listingId = Number(req.params.listingId);
    if (!Number.isSafeInteger(listingId) || listingId < 1) {
      return res.status(400).json({ error: 'Choose a valid property.' });
    }
    await pool.execute(
      'DELETE FROM recommendation_listing_feedback WHERE user_id=? AND listing_id=?',
      [req.session.user.id, listingId]
    );
    res.json({ listingId, feedback: null });
  } catch (error) { next(error); }
});

app.get('/api/listings/discover', async (req, res, next) => {
  try {
    const plan = createDiscoveryPlan(req.query);
    if (plan.error) return res.status(400).json({ error: plan.error });
    const userId = Number(req.session.user?.id) || 0;
    const searchIntent = createSearchIntent(plan.filters);
    const personalizationEnabled = userId
      && (plan.filters.sort === 'recommended' || searchIntent)
      ? await recommendationPersonalizationEnabled(userId)
      : false;
    if (personalizationEnabled && plan.filters.page === 1 && searchIntent) {
      const intentKey = crypto.createHash('sha256')
        .update([searchIntent.area || '', searchIntent.propertyType || '', searchIntent.transactionType || ''].join('\u001f'))
        .digest('hex');
      await pool.execute(
        `INSERT INTO recommendation_search_event_queue
          (user_id,intent_key,search_area,property_type,transaction_type,search_day)
         VALUES (?,?,?,?,?,UTC_DATE())`,
        [userId, intentKey, searchIntent.area, searchIntent.propertyType, searchIntent.transactionType]
      );
    }
    let recommendationLocation = plan.filters.location
      || plan.filters.neighborhood
      || plan.filters.district
      || plan.filters.ward
      || plan.filters.region
      || '';
    if (personalizationEnabled && plan.filters.sort === 'recommended' && !recommendationLocation) {
      const [[profile]] = await pool.query('SELECT city FROM user_profiles WHERE user_id=?', [userId]);
      recommendationLocation = profile?.city || '';
    }
    const ranking = buildListingRanking(plan.filters.sort, {
      userId: personalizationEnabled ? userId : 0,
      location: personalizationEnabled ? recommendationLocation : plan.filters.location
        || plan.filters.neighborhood || plan.filters.district || plan.filters.ward || plan.filters.region || '',
      availabilityRequested: Boolean(plan.filters.availableFrom)
    });
    const feedbackPredicate = userId && ranking
      ? `AND NOT EXISTS (
          SELECT 1 FROM recommendation_listing_feedback feedback
          WHERE feedback.user_id=? AND feedback.listing_id=l.id
            AND feedback.feedback='not_interested'
        )`
      : '';
    const feedbackParams = feedbackPredicate ? [userId] : [];
    const groupedPredicate = groupedDiscoveryPredicate(plan.whereSql);
    const [[count]] = await pool.execute(
      `SELECT COUNT(*) total
       FROM listings l JOIN property_types pt ON pt.id=l.property_type_id
       LEFT JOIN property_groups pg ON pg.id=l.property_group_id
       WHERE ${plan.whereSql} AND ${listingPlanVisibilitySql('l')}
         AND ${groupedPredicate} ${feedbackPredicate}`,
      [...plan.params, ...plan.params, ...feedbackParams]
    );
    const total = Number(count.total) || 0;
    const totalPages = Math.ceil(total / plan.limit);
    const page = totalPages ? Math.min(plan.filters.page, totalPages) : 1;
    const paginationSql = buildDiscoveryPaginationSql(plan.limit, page);
    plan.filters.page = page;
    const savedUserId = userId;
    const [listingRows] = await pool.execute(
      `SELECT l.id, COALESCE(pg.name,l.title) title,
        COALESCE(pg.description,l.description) description,
        COALESCE(pg.city,l.city) city, l.neighborhood,
        COALESCE(pg.region,l.region) region, l.currency,
        l.property_group_id propertyGroupId, pg.name propertyGroupName,
        (SELECT COUNT(*) FROM listings group_unit
         WHERE group_unit.property_group_id=pg.id
           AND group_unit.status='published' AND group_unit.deleted_at IS NULL) propertyGroupUnitCount,
        CASE WHEN pg.id IS NULL THEN NULL
          WHEN business.public_profile_enabled=TRUE THEN business.legal_name
          ELSE 'Property owner' END propertyGroupOwnerName,
        l.district, l.ward, l.property_size propertySize, l.furnished,
        l.approximate_latitude, l.approximate_longitude, l.latitude, l.longitude,
        l.transaction_type transactionType, l.sale_price salePrice,
        l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        l.rental_mode rentalMode, pt.name propertyType, l.structure_type structureType, l.privacy_type privacyType,
        l.plot_size plotSize, l.plot_size_unit plotSizeUnit, l.land_use landUse, l.title_status titleStatus,
        l.floor_area floorArea, l.commercial_use commercialUse, l.category_details categoryDetails,
        l.venue_type venueType, l.seated_capacity seatedCapacity, l.standing_capacity standingCapacity,
        l.venue_room_count venueRoomCount, l.venue_details venueDetails, l.venue_rules venueRules,
        l.venue_pricing venuePricing,l.venue_availability venueAvailability,
        l.beds, l.bedrooms, l.bathrooms, l.max_guests maxGuests,
        (SELECT GROUP_CONCAT(la.name ORDER BY la.name SEPARATOR ',') FROM listing_amenity_map lam JOIN listing_amenities la ON la.id=lam.amenity_id WHERE lam.listing_id=l.id) amenities,
        l.average_rating rating, l.review_count reviewCount, l.agent_user_id agentId,
        CASE WHEN lv.verification_status='verified' AND lv.expires_at<CURRENT_DATE() THEN 'expired'
             ELSE COALESCE(lv.verification_status, 'unverified') END propertyVerificationStatus,
        EXISTS(SELECT 1 FROM identity_verifications iv WHERE iv.user_id=l.agent_user_id AND iv.status="approved" AND (iv.expires_at IS NULL OR iv.expires_at>=CURRENT_DATE())) verifiedAgent,
        EXISTS(SELECT 1 FROM saved_listings s WHERE s.user_id=? AND s.listing_id=l.id) saved,
        EXISTS(SELECT 1 FROM listing_featured_promotions featured
          WHERE featured.listing_id=l.id AND featured.starts_at<=UTC_TIMESTAMP()
            AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
        up.first_name agentFirstName, up.last_name agentLastName, ap.agency_name agencyName,
        COALESCE(
          (SELECT group_media.public_url
           FROM listings group_unit
           JOIN listing_media group_media ON group_media.listing_id=group_unit.id
           WHERE group_unit.property_group_id=pg.id
             AND group_unit.status='published' AND group_unit.deleted_at IS NULL
           ORDER BY group_unit.published_at DESC, group_media.is_cover DESC,
             group_media.sort_order, group_media.id
           LIMIT 1),
          (SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id
           ORDER BY lm.is_cover DESC, lm.sort_order ASC, lm.id ASC LIMIT 1)
        ) coverUrl
        ${ranking ? `,${ranking.selectSql}` : ''}
        ${ranking?.diversitySql ? `,${ranking.diversitySql}` : ''}
       FROM listings l
       JOIN property_types pt ON pt.id=l.property_type_id
       LEFT JOIN property_groups pg ON pg.id=l.property_group_id
       LEFT JOIN businesses business ON business.id=pg.business_id
       LEFT JOIN listing_verifications lv ON lv.listing_id=l.id
       LEFT JOIN user_profiles up ON up.user_id=l.agent_user_id
       LEFT JOIN agent_profiles ap ON ap.user_id=l.agent_user_id
       ${ranking?.joinsSql || ''}
       WHERE ${plan.whereSql} AND ${listingPlanVisibilitySql('l')}
         AND ${groupedPredicate} ${feedbackPredicate}
       ORDER BY isFeatured DESC, ${ranking?.orderBy || plan.orderBy}
       ${paginationSql}`,
       [savedUserId, ...(ranking?.selectParams || []), ...plan.params, ...plan.params, ...feedbackParams, ...plan.orderParams]
    );
    const listings = listingRows.map(({ recommendationOwnerRank, ...listing }) => (
      withPublicListingCoordinates(listing)
    ));
    res.json({
      listings,
      filters: plan.filters,
      pagination: {
        page,
        limit: plan.limit,
        total,
        totalPages,
        hasPrevious: page > 1 && totalPages > 0,
        hasNext: page < totalPages
      }
    });
  } catch (error) { next(error); }
});

app.get('/api/recommendations/professionals', async (req, res, next) => {
  try {
    const userId = Number(req.session.user?.id) || 0;
    const personalizationEnabled = userId
      ? await recommendationPersonalizationEnabled(userId)
      : false;
    let location = String(req.query.location || '').trim().slice(0, 100);
    if (!location && personalizationEnabled) {
      const [[profile]] = await pool.query('SELECT city FROM user_profiles WHERE user_id=?', [userId]);
      location = profile?.city || '';
    }

    const [agents] = await pool.query(
      `SELECT u.id,'agent' role,p.first_name firstName,p.last_name lastName,p.city,
        COALESCE(NULLIF(ap.profile_image_url,''),NULLIF(p.avatar_url,'')) profileImageUrl,
        COALESCE(agent_reviews.rating,0) rating,COALESCE(agent_reviews.reviewCount,0) reviewCount,
        COALESCE(activity.listingCount,0) listingCount,COALESCE(activity.viewCount,0) viewCount,
        COALESCE(activity.inquiryCount,0) inquiryCount,
        COALESCE(activity.bookingCount,0) bookingCount,
        COALESCE(activity.completedBookingCount,0) completedBookingCount,
        (SELECT COALESCE(SUM(search.search_count),0) FROM recommendation_search_events search
         WHERE search.last_searched_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 60 DAY)
           AND search.search_area IS NOT NULL AND LOWER(search.search_area)=LOWER(p.city)
           AND NOT EXISTS (SELECT 1 FROM recommendation_preferences disabled
             WHERE disabled.user_id=search.user_id AND disabled.is_enabled=FALSE)) searchCount,
        EXISTS(SELECT 1 FROM identity_verifications identity
          WHERE identity.user_id=u.id AND identity.status='approved'
            AND (identity.expires_at IS NULL OR identity.expires_at>=CURRENT_DATE())) identityVerified
       FROM users u
       JOIN user_profiles p ON p.user_id=u.id
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN (
         SELECT agent_user_id,AVG(rating) rating,COUNT(*) reviewCount
         FROM agent_reviews WHERE status='published' GROUP BY agent_user_id
       ) agent_reviews ON agent_reviews.agent_user_id=u.id
       LEFT JOIN (
         SELECT l.agent_user_id userId,COUNT(DISTINCT l.id) listingCount,
           SUM(COALESCE(views.viewCount,0)) viewCount,
           SUM(COALESCE(bookings.inquiryCount,0)) inquiryCount,
           SUM(COALESCE(bookings.bookingCount,0)) bookingCount,
           SUM(COALESCE(bookings.completedBookingCount,0)) completedBookingCount
         FROM listings l
         LEFT JOIN (SELECT listing_id,COUNT(*) viewCount FROM listing_views
           WHERE viewed_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY) GROUP BY listing_id) views
           ON views.listing_id=l.id
         LEFT JOIN (
           SELECT listing_id,
             SUM(CASE WHEN status IN ('pending','payment_pending','confirmed','completed')
               AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 90 DAY) THEN 1 ELSE 0 END) inquiryCount,
             SUM(CASE WHEN status IN ('confirmed','completed')
               AND confirmed_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 180 DAY) THEN 1 ELSE 0 END) bookingCount,
             SUM(CASE WHEN status='completed'
               AND updated_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 180 DAY) THEN 1 ELSE 0 END) completedBookingCount
           FROM bookings
           WHERE (status IN ('pending','payment_pending','confirmed','completed')
               AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 90 DAY))
             OR (status='completed' AND updated_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 180 DAY))
           GROUP BY listing_id
         ) bookings
           ON bookings.listing_id=l.id
         WHERE l.status='published' AND l.deleted_at IS NULL
           AND ${listingPlanVisibilitySql('l')}
         GROUP BY l.agent_user_id
       ) activity ON activity.userId=u.id
       WHERE u.status='active' AND r.name='agent' AND COALESCE(activity.listingCount,0)>0
       GROUP BY u.id,p.first_name,p.last_name,p.city,p.avatar_url,ap.profile_image_url,
         agent_reviews.rating,agent_reviews.reviewCount,activity.listingCount,activity.viewCount,
         activity.inquiryCount,activity.bookingCount,activity.completedBookingCount
       ORDER BY completedBookingCount DESC,bookingCount DESC,inquiryCount DESC,reviewCount DESC,listingCount DESC,u.id DESC LIMIT 100`
    );
    const [owners] = await pool.query(
      `SELECT u.id,'property_owner' role,p.first_name firstName,p.last_name lastName,p.city,
        COALESCE(NULLIF(ap.profile_image_url,''),NULLIF(p.avatar_url,'')) profileImageUrl,
        COALESCE(owner_reviews.rating,0) rating,COALESCE(owner_reviews.reviewCount,0) reviewCount,
        COALESCE(activity.listingCount,0) listingCount,COALESCE(activity.viewCount,0) viewCount,
        COALESCE(activity.inquiryCount,0) inquiryCount,
        COALESCE(activity.bookingCount,0) bookingCount,
        COALESCE(activity.completedBookingCount,0) completedBookingCount,
        (SELECT COALESCE(SUM(search.search_count),0) FROM recommendation_search_events search
         WHERE search.last_searched_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 60 DAY)
           AND search.search_area IS NOT NULL AND LOWER(search.search_area)=LOWER(p.city)
           AND NOT EXISTS (SELECT 1 FROM recommendation_preferences disabled
             WHERE disabled.user_id=search.user_id AND disabled.is_enabled=FALSE)) searchCount,
        EXISTS(SELECT 1 FROM identity_verifications identity
          WHERE identity.user_id=u.id AND identity.status='approved'
            AND (identity.expires_at IS NULL OR identity.expires_at>=CURRENT_DATE())) identityVerified
       FROM users u
       JOIN user_profiles p ON p.user_id=u.id AND p.owner_profile_enabled=TRUE
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       LEFT JOIN (
         SELECT l.owner_user_id,AVG(reviews.rating) rating,COUNT(reviews.id) reviewCount
         FROM listings l JOIN reviews ON reviews.listing_id=l.id AND reviews.status='published'
         GROUP BY l.owner_user_id
       ) owner_reviews ON owner_reviews.owner_user_id=u.id
       LEFT JOIN (
         SELECT l.owner_user_id userId,COUNT(DISTINCT l.id) listingCount,
           SUM(COALESCE(views.viewCount,0)) viewCount,
           SUM(COALESCE(bookings.inquiryCount,0)) inquiryCount,
           SUM(COALESCE(bookings.bookingCount,0)) bookingCount,
           SUM(COALESCE(bookings.completedBookingCount,0)) completedBookingCount
         FROM listings l
         LEFT JOIN (SELECT listing_id,COUNT(*) viewCount FROM listing_views
           WHERE viewed_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY) GROUP BY listing_id) views
           ON views.listing_id=l.id
         LEFT JOIN (
           SELECT listing_id,
             SUM(CASE WHEN status IN ('pending','payment_pending','confirmed','completed')
               AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 90 DAY) THEN 1 ELSE 0 END) inquiryCount,
             SUM(CASE WHEN status IN ('confirmed','completed')
               AND confirmed_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 180 DAY) THEN 1 ELSE 0 END) bookingCount,
             SUM(CASE WHEN status='completed'
               AND updated_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 180 DAY) THEN 1 ELSE 0 END) completedBookingCount
           FROM bookings
           WHERE (status IN ('pending','payment_pending','confirmed','completed')
               AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 90 DAY))
             OR (status='completed' AND updated_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 180 DAY))
           GROUP BY listing_id
         ) bookings
           ON bookings.listing_id=l.id
         WHERE l.status='published' AND l.deleted_at IS NULL
           AND ${listingPlanVisibilitySql('l')}
         GROUP BY l.owner_user_id
       ) activity ON activity.userId=u.id
       WHERE u.status='active' AND r.name='property_owner' AND COALESCE(activity.listingCount,0)>0
       GROUP BY u.id,p.first_name,p.last_name,p.city,p.avatar_url,ap.profile_image_url,
         owner_reviews.rating,owner_reviews.reviewCount,activity.listingCount,activity.viewCount,
         activity.inquiryCount,activity.bookingCount,activity.completedBookingCount
       ORDER BY completedBookingCount DESC,bookingCount DESC,inquiryCount DESC,reviewCount DESC,listingCount DESC,u.id DESC LIMIT 100`
    );

    const byUser = new Map();
    for (const candidate of [...agents, ...owners]) {
      const ranked = scoreProfessional(candidate, location);
      const professional = {
        id: Number(candidate.id),
        role: candidate.role,
        firstName: candidate.firstName || '',
        lastName: candidate.lastName || '',
        city: candidate.city || null,
        profileImageUrl: candidate.profileImageUrl || null,
        rating: Number(candidate.rating) || 0,
        reviewCount: Number(candidate.reviewCount) || 0,
        listingCount: Number(candidate.listingCount) || 0,
        identityVerified: Boolean(candidate.identityVerified),
        rankScore: ranked.score,
        recommendationReason: ranked.recommendationReason
      };
      const existing = byUser.get(professional.id);
      if (!existing || professional.role === 'property_owner') byUser.set(professional.id, professional);
    }
    const rankedProfessionals = [...byUser.values()]
      .sort((left, right) => right.rankScore - left.rankScore || left.id - right.id)
      ;
    const hasAgents = rankedProfessionals.some(person => person.role === 'agent');
    const hasOwners = rankedProfessionals.some(person => person.role === 'property_owner');
    const roleCounts = new Map();
    let professionals = hasAgents && hasOwners
      ? rankedProfessionals.filter(person => {
        const roleCount = roleCounts.get(person.role) || 0;
        if (roleCount >= 6) return false;
        roleCounts.set(person.role, roleCount + 1);
        return true;
      }).slice(0, 12)
      : rankedProfessionals.slice(0, 12);
    if (professionals.length < 12 && hasAgents && hasOwners) {
      const selectedIds = new Set(professionals.map(person => person.id));
      professionals = [
        ...professionals,
        ...rankedProfessionals.filter(person => !selectedIds.has(person.id))
          .slice(0, 12 - professionals.length)
      ].sort((left, right) => right.rankScore - left.rankScore || left.id - right.id);
    }
    res.json({
      professionals,
      location: location || null,
      personalized: personalizationEnabled,
      algorithm: 'bayesian-reviews+completed-bookings+qualified-requests+local-demand+role-diversity-v2'
    });
  } catch (error) { next(error); }
});

app.get('/api/search', async (req, res, next) => {
  try {
    const rawQuery = String(req.query.q || '').trim().slice(0, 100);
    const type = String(req.query.type || 'estate').toLowerCase();
    if (!['estate', 'location', 'amenity', 'price', 'agent', 'tenant'].includes(type)) return res.status(400).json({ error: 'Choose a valid search category' });
    if (type === 'tenant') {
      if (!req.session.user?.roles?.includes('agent')) return res.status(403).json({ error: 'Tenant search is available to agents only' });
      if (rawQuery.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search' });
      const like = `%${rawQuery}%`;
      const [tenants] = await pool.execute(
        `SELECT u.id, p.first_name firstName, p.last_name lastName, p.city,
                COALESCE(NULLIF(p.avatar_url, ''), NULL) avatarUrl
         FROM users u
         JOIN user_profiles p ON p.user_id=u.id
         JOIN user_roles ur ON ur.user_id=u.id
         JOIN roles r ON r.id=ur.role_id
         WHERE u.status='active' AND r.name='tenant'
           AND (CONCAT(p.first_name, ' ', p.last_name) LIKE ? OR p.city LIKE ?)
         ORDER BY p.first_name ASC, p.last_name ASC
         LIMIT 30`,
        [like, like]
      );
      return res.json({ type, tenants });
    }
    if (type === 'price') {
      const priceText = rawQuery.replace(/[$,\s]/g, '');
      if (!priceText || !Number.isFinite(Number(priceText)) || Number(priceText) < 0) return res.status(400).json({ error: 'Enter a valid maximum price, for example 1200' });
    } else if (rawQuery.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search' });
    const query = type === 'price' ? rawQuery.replace(/[$,\s]/g, '') : rawQuery;
    const like = `%${query}%`;
    if (type === 'agent') {
      const [agents] = await pool.execute(
        `SELECT u.id, p.first_name firstName, p.last_name lastName, p.city,
          COALESCE(NULLIF(ap.profile_image_url,''),NULLIF(p.avatar_url,'')) profileImageUrl,
          ap.bio, ap.agency_name agencyName,
          (SELECT GROUP_CONCAT(DISTINCT publicBusiness.legal_name ORDER BY publicBusiness.legal_name SEPARATOR ', ')
           FROM business_agent_invitations publicInvitation
           JOIN businesses publicBusiness ON publicBusiness.id=publicInvitation.business_id
           WHERE publicInvitation.agent_user_id=u.id AND publicInvitation.status='accepted'
             AND publicBusiness.status='verified' AND publicBusiness.public_profile_enabled=TRUE) organizationNames,
          ap.followers_count followers, MAX(ab.badge_label) badgeLabel, MAX(sa.label) subagentLabel
         FROM users u
         JOIN user_profiles p ON p.user_id=u.id
         LEFT JOIN agent_profiles ap ON ap.user_id=u.id
         JOIN user_roles ur ON ur.user_id=u.id
         JOIN roles r ON r.id=ur.role_id
         LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
         LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id AND sa.status="active"
         WHERE u.status="active" AND r.name="agent"
           AND (CONCAT(p.first_name, " ", p.last_name) LIKE ? OR ap.agency_name LIKE ? OR ap.bio LIKE ? OR sa.label LIKE ?
             OR EXISTS (
               SELECT 1 FROM business_agent_invitations searchableInvitation
               JOIN businesses searchableBusiness ON searchableBusiness.id=searchableInvitation.business_id
               WHERE searchableInvitation.agent_user_id=u.id AND searchableInvitation.status='accepted'
                 AND searchableBusiness.status='verified' AND searchableBusiness.public_profile_enabled=TRUE
                 AND (searchableBusiness.legal_name LIKE ? OR searchableBusiness.public_description LIKE ?)
             ))
         GROUP BY u.id, p.first_name, p.last_name, p.city, p.avatar_url, ap.profile_image_url, ap.bio, ap.agency_name, ap.followers_count
         ORDER BY p.first_name, p.last_name LIMIT 30`,
        [like, like, like, like, like, like]
      );
      return res.json({ type, agents });
    }
    const { where, params } = createMarketplaceListingSearch(type, like, type === 'price' ? Number(query) : undefined);
    const [listings] = await pool.execute(
      `SELECT l.id, l.title, l.city, l.neighborhood, l.region, l.currency,
        l.sale_price salePrice, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice,
        l.yearly_price yearlyPrice, l.transaction_type transactionType, pt.name propertyType,
        l.beds, l.bedrooms, l.bathrooms, l.max_guests maxGuests,
        l.average_rating rating, l.review_count reviewCount, l.updated_at updatedAt,
        EXISTS(SELECT 1 FROM listing_featured_promotions featured
          WHERE featured.listing_id=l.id AND featured.starts_at<=UTC_TIMESTAMP()
            AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
        up.first_name agentFirstName, up.last_name agentLastName,
        (SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) coverUrl,
        ROUND((CASE WHEN l.title LIKE ? THEN 10 ELSE 0 END) + (CASE WHEN l.city LIKE ? THEN 8 ELSE 0 END) + (CASE WHEN pt.name LIKE ? THEN 5 ELSE 0 END) +
          (COALESCE(l.average_rating, 0) * 2) + LOG10(1 + l.review_count) +
          LOG10(1 + (SELECT COUNT(*) FROM listing_likes x WHERE x.listing_id=l.id)) * 2 +
          GREATEST(0, 2 - TIMESTAMPDIFF(DAY, COALESCE(l.published_at, l.created_at), UTC_TIMESTAMP()) / 30), 3) rankScore
       FROM listings l JOIN property_types pt ON pt.id=l.property_type_id
       LEFT JOIN user_profiles up ON up.user_id=l.agent_user_id
       WHERE ${where} AND ${listingPlanVisibilitySql('l')}
       ORDER BY isFeatured DESC, rankScore DESC, l.updated_at DESC LIMIT 30`,
      [like, like, like, ...params]
    );
    res.json({ type, listings });
  } catch (error) { next(error); }
});

app.post('/api/agents/:id/follow', requireAuth, async (req, res, next) => {
  try {
    const agentId = positiveId(req.params.id);
    if (!agentId) return res.status(400).json({ error: 'Choose a valid agent profile' });
    if (agentId === req.session.user.id) return res.status(400).json({ error: 'You cannot follow your own profile' });
    const [[agent]] = await pool.query(
      `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.id=? AND u.status="active" AND r.name="agent"`,
      [agentId]
    );
    if (!agent) return res.status(404).json({ error: 'Agent profile not found' });
    await pool.execute('INSERT IGNORE INTO agent_follows (follower_user_id, agent_user_id) VALUES (?, ?)', [req.session.user.id, agentId]);
    await pool.execute('UPDATE agent_profiles SET followers_count=(SELECT COUNT(*) FROM agent_follows WHERE agent_user_id=?) WHERE user_id=?', [agentId, agentId]);
    void notifyUser(agentId, {
      type: 'agent_followed',
      title: 'You have a new follower',
      body: 'Someone followed your Makazi Go agent profile.',
      data: { followerId: req.session.user.id }
    }).catch(error => console.error('Follow notification failed:', error.message));
    const [[count]] = await pool.query('SELECT followers_count followers FROM agent_profiles WHERE user_id=?', [agentId]);
    res.json({ following: true, followers: Number(count?.followers || 0) });
  } catch (error) { next(error); }
});

app.delete('/api/agents/:id/follow', requireAuth, async (req, res, next) => {
  try {
    const agentId = positiveId(req.params.id);
    if (!agentId) return res.status(400).json({ error: 'Choose a valid agent profile' });
    await pool.execute('DELETE FROM agent_follows WHERE follower_user_id=? AND agent_user_id=?', [req.session.user.id, agentId]);
    await pool.execute('UPDATE agent_profiles SET followers_count=(SELECT COUNT(*) FROM agent_follows WHERE agent_user_id=?) WHERE user_id=?', [agentId, agentId]);
    const [[count]] = await pool.query('SELECT followers_count followers FROM agent_profiles WHERE user_id=?', [agentId]);
    res.json({ following: false, followers: Number(count?.followers || 0) });
  } catch (error) { next(error); }
});

app.post('/api/messages', requireAuth, requireMessagePermission, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    if (!(await isFeatureEnabled('messaging'))) return res.status(503).json({ error: 'Messaging is temporarily unavailable' });
    const recipientId = Number(req.body.recipientId);
    const body = String(req.body.body || '').trim();
    if (!Number.isInteger(recipientId) || recipientId <= 0 || recipientId === req.session.user.id) return res.status(400).json({ error: 'Choose a valid recipient' });
    if (!body || body.length > 2000) return res.status(400).json({ error: 'Message must be between 1 and 2000 characters' });
    let blocked;
    try {
      [[blocked]] = await connection.query(
        'SELECT 1 FROM user_blocks WHERE (blocker_user_id=? AND blocked_user_id=?) OR (blocker_user_id=? AND blocked_user_id=?) LIMIT 1',
        [req.session.user.id, recipientId, recipientId, req.session.user.id]
      );
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
      console.warn('User block table unavailable; continuing without block lookup.');
    }
    if (blocked) return res.status(403).json({ error: 'Messaging is unavailable for this user' });
    const [[recipient]] = await connection.query(
      `SELECT u.id,
        COALESCE(NULLIF(p.display_name,''), NULLIF(CONCAT_WS(' ', NULLIF(p.first_name,''), NULLIF(p.last_name,'')),''), u.email) displayName
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE u.id=? AND u.status="active"`,
      [recipientId]
    );
    if (!recipient) return res.status(404).json({ error: 'Recipient not found' });
    await connection.beginTransaction();
    const [[existing]] = await connection.query(
      'SELECT c.id FROM conversations c JOIN conversation_members a ON a.conversation_id=c.id AND a.user_id=? JOIN conversation_members b ON b.conversation_id=c.id AND b.user_id=? WHERE c.listing_id IS NULL AND c.booking_id IS NULL LIMIT 1',
      [req.session.user.id, recipientId]
    );
    let conversationId = existing?.id;
    if (!conversationId) {
      const [created] = await connection.execute('INSERT INTO conversations () VALUES ()');
      conversationId = created.insertId;
      await connection.execute('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?), (?, ?)', [conversationId, req.session.user.id, conversationId, recipientId]);
    }
    const [message] = await connection.execute('INSERT INTO messages (conversation_id, sender_user_id, body) VALUES (?, ?, ?)', [conversationId, req.session.user.id, body]);
    await connection.commit();
    const senderName = `${req.session.user.firstName || ''} ${req.session.user.lastName || ''}`.trim()
      || req.session.user.displayName || req.session.user.email || 'Makazi Go member';
    void notifyUser(recipient.id, {
      type: 'new_message',
      title: `New message from ${senderName}`,
      body: body.length > 160 ? `${body.slice(0, 157)}...` : body,
      data: { conversationId, messageId: message.insertId, senderId: req.session.user.id }
    }).catch(error => console.error('Message notification failed:', error.message));
    res.status(201).json({ conversationId, messageId: message.insertId });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.get('/api/messages', requireAuth, async (req, res, next) => {
  try {
    const { page, limit, offset } = boundedPage(req.query, { defaultLimit: 50, maxLimit: 100 });
    const [conversations] = await pool.execute(
      `SELECT c.id conversationId, c.created_at createdAt,
        MAX(m.created_at) lastMessageAt, SUBSTRING_INDEX(GROUP_CONCAT(m.body ORDER BY m.created_at DESC SEPARATOR '||'), '||', 1) lastMessage,
        other.id otherUserId,
        COALESCE(NULLIF(otherProfile.display_name,''), NULLIF(CONCAT_WS(' ', NULLIF(otherProfile.first_name,''), NULLIF(otherProfile.last_name,'')),''), other.email) otherDisplayName,
        otherProfile.first_name otherFirstName, otherProfile.last_name otherLastName,
        COALESCE(NULLIF(otherAgentProfile.profile_image_url,''), otherProfile.avatar_url) otherProfileImageUrl,
        SUM(CASE WHEN m.sender_user_id<>? AND m.created_at>COALESCE(member.last_read_at,'1000-01-01') THEN 1 ELSE 0 END) unread
       FROM conversations c
       JOIN conversation_members member ON member.conversation_id=c.id AND member.user_id=?
       JOIN conversation_members otherMember ON otherMember.conversation_id=c.id AND otherMember.user_id<>?
       JOIN users other ON other.id=otherMember.user_id
       LEFT JOIN user_profiles otherProfile ON otherProfile.user_id=other.id
       LEFT JOIN agent_profiles otherAgentProfile ON otherAgentProfile.user_id=other.id
       LEFT JOIN messages m ON m.conversation_id=c.id AND m.deleted_at IS NULL AND m.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY
       GROUP BY c.id, c.created_at, other.id, other.email, otherProfile.display_name,
        otherProfile.first_name, otherProfile.last_name, otherProfile.avatar_url,
        otherAgentProfile.profile_image_url, member.last_read_at
       HAVING MAX(m.created_at) IS NOT NULL
       ORDER BY lastMessageAt DESC, c.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      [req.session.user.id, req.session.user.id, req.session.user.id]
    );
    res.json({ conversations, page, limit });
  } catch (error) { next(error); }
});

app.get('/api/messages/unread-count', requireAuth, async (req, res, next) => {
  try {
    const [[row]] = await pool.query(
      `SELECT COUNT(*) unread
       FROM messages m
       JOIN conversation_members member ON member.conversation_id=m.conversation_id AND member.user_id=?
       WHERE m.sender_user_id<>? AND m.deleted_at IS NULL
       AND m.created_at>COALESCE(member.last_read_at,'1000-01-01')`,
      [req.session.user.id, req.session.user.id]
    );
    res.json({ unread: Number(row?.unread || 0) });
  } catch (error) { next(error); }
});

app.get('/api/messages/:conversationId', requireAuth, async (req, res, next) => {
  try {
    const conversationId = positiveId(req.params.conversationId);
    if (!conversationId) return res.status(400).json({ error: 'Choose a valid conversation' });
    const { page, limit, offset } = boundedPage(req.query, { defaultLimit: 100, maxLimit: 100 });
    const [[member]] = await pool.execute('SELECT 1 FROM conversation_members WHERE conversation_id=? AND user_id=?', [conversationId, req.session.user.id]);
    if (!member) return res.status(403).json({ error: 'You do not have access to this conversation' });
    const [messages] = await pool.execute(
      `SELECT m.id, m.body, m.sender_user_id senderId, m.created_at createdAt,
        COALESCE(NULLIF(p.first_name,''), u.email, 'Makazi Go member') firstName,
        COALESCE(p.last_name,'') lastName,
        COALESCE(NULLIF(ap.profile_image_url,''), p.avatar_url) profileImageUrl
       FROM messages m JOIN users u ON u.id=m.sender_user_id
       LEFT JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       WHERE m.conversation_id=? AND m.deleted_at IS NULL AND m.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY ORDER BY m.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      [conversationId]
    );
    await pool.execute('UPDATE conversation_members SET last_read_at=UTC_TIMESTAMP() WHERE conversation_id=? AND user_id=?', [conversationId, req.session.user.id]);
    res.json({ messages: messages.reverse(), page, limit });
  } catch (error) { next(error); }
});

app.get('/api/notifications', requireAuth, async (req, res, next) => {
  try {
    const { page, limit, offset } = boundedPage(req.query);
    const [notifications] = await pool.execute(
      `SELECT id, type, title, body, data, read_at readAt, created_at createdAt FROM notifications WHERE user_id=? AND type<>"new_message" ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
      [req.session.user.id]
    );
    const [[counts]] = await pool.query('SELECT COUNT(*) unread FROM notifications WHERE user_id=? AND type<>"new_message" AND read_at IS NULL', [req.session.user.id]);
    res.json({ notifications, unread: counts.unread, page, limit });
  } catch (error) { next(error); }
});

app.get('/api/notifications/unread-count', requireAuth, async (req, res, next) => {
  try {
    const [[row]] = await pool.query(
      `SELECT COUNT(*) unread
       FROM notifications
       WHERE user_id=? AND type<>"new_message"
       AND read_at IS NULL`,
      [req.session.user.id]
    );
    res.json({ unread: Number(row?.unread || 0) });
  } catch (error) { next(error); }
});

app.post('/api/notifications/read', requireAuth, async (req, res, next) => {
  try {
    await pool.execute('UPDATE notifications SET read_at=COALESCE(read_at, UTC_TIMESTAMP()) WHERE user_id=? AND type<>"new_message"', [req.session.user.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/notifications/device', requireAuth, async (req, res, next) => {
  try {
    const token = typeof req.body.token === 'string' ? req.body.token.trim() : '';
    const platform = req.body.platform;
    if (!/^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]{8,230}\]$/.test(token)
      || (platform !== 'ios' && platform !== 'android')) {
      return res.status(400).json({ error: 'Choose a valid Expo push token and platform' });
    }
    await pool.execute(
      `INSERT INTO notification_devices (user_id, expo_push_token, platform, enabled)
       VALUES (?, ?, ?, TRUE)
       ON DUPLICATE KEY UPDATE user_id=VALUES(user_id), platform=VALUES(platform), enabled=TRUE`,
      [req.session.user.id, token, platform]
    );
    res.status(201).json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/notifications/device', requireAuth, async (req, res, next) => {
  try {
    const [[device]] = await pool.execute(
      'SELECT 1 enabled FROM notification_devices WHERE user_id=? AND enabled=TRUE LIMIT 1',
      [req.session.user.id]
    );
    res.json({ enabled: Boolean(device) });
  } catch (error) { next(error); }
});

app.delete('/api/notifications/device', requireAuth, async (req, res, next) => {
  try {
    const token = typeof req.body.token === 'string' ? req.body.token.trim() : '';
    if (!/^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]{8,230}\]$/.test(token)) {
      return res.status(400).json({ error: 'Choose a valid Expo push token' });
    }
    await pool.execute(
      'UPDATE notification_devices SET enabled=FALSE WHERE user_id=? AND expo_push_token=?',
      [req.session.user.id, token]
    );
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/users/:id/block', requireAuth, async (req, res, next) => {
  try {
    const blockedUserId = positiveId(req.params.id);
    if (!blockedUserId || blockedUserId === req.session.user.id) return res.status(400).json({ error: 'Choose a valid user' });
    const [[block]] = await pool.execute(
      'SELECT 1 FROM user_blocks WHERE blocker_user_id=? AND blocked_user_id=? LIMIT 1',
      [req.session.user.id, blockedUserId]
    );
    res.json({ blocked: Boolean(block) });
  } catch (error) { next(error); }
});

app.post('/api/users/:id/block', requireAuth, async (req, res, next) => {
  try {
    const blockedUserId = positiveId(req.params.id);
    if (!blockedUserId || blockedUserId === req.session.user.id) return res.status(400).json({ error: 'Choose a valid user' });
    await pool.execute('INSERT IGNORE INTO user_blocks (blocker_user_id, blocked_user_id) VALUES (?, ?)', [req.session.user.id, blockedUserId]);
    await audit(req, 'user_blocked', 'user', blockedUserId);
    res.json({ blocked: true });
  } catch (error) { next(error); }
});

app.delete('/api/users/:id/block', requireAuth, async (req, res, next) => {
  try {
    const blockedUserId = positiveId(req.params.id);
    if (!blockedUserId) return res.status(400).json({ error: 'Choose a valid user' });
    await pool.execute('DELETE FROM user_blocks WHERE blocker_user_id=? AND blocked_user_id=?', [req.session.user.id, blockedUserId]);
    await audit(req, 'user_unblocked', 'user', blockedUserId);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get('/api/agent/geocode', requireAuth, requireAgentAccess('listings.create'), async (req, res, next) => {
  try {
    const address = String(req.query.address || '').trim();
    if (!address || address.length > 240) return res.status(400).json({ error: 'Enter a valid address to search' });
    const result = await geocodeAddress(address);
    if (!result) return res.status(404).json({ error: 'No OpenStreetMap result found for that address' });
    res.json({ location: result });
  } catch (error) { next(error); }
});

app.post('/api/reports', requireAuth, async (req, res, next) => {
  try {
    const entityType = nonEmptyString(req.body.entityType, 40);
    const reason = nonEmptyString(req.body.reason, 120);
    const entityId = req.body.entityId == null ? null : positiveId(req.body.entityId);
    const details = req.body.details ? nonEmptyString(req.body.details, 1000) : null;
    const reportTargets = {
      listing: {
        sql: 'SELECT owner_user_id, agent_user_id FROM listings WHERE id=? AND status="published" AND deleted_at IS NULL',
        reportedUser: target => target.agent_user_id || target.owner_user_id
      },
      review: {
        sql: 'SELECT l.owner_user_id, l.agent_user_id FROM reviews r JOIN listings l ON l.id=r.listing_id WHERE r.id=? AND r.status="published"',
        reportedUser: target => target.agent_user_id || target.owner_user_id
      },
      agent_review: {
        sql: 'SELECT agent_user_id FROM agent_reviews WHERE id=? AND status="published"',
        reportedUser: target => target.agent_user_id
      },
      post: {
        sql: 'SELECT l.owner_user_id, l.agent_user_id FROM posts p JOIN listings l ON l.id=p.listing_id WHERE p.id=? AND p.status="published"',
        reportedUser: target => target.agent_user_id || target.owner_user_id
      },
      user: {
        sql: 'SELECT id FROM users WHERE id=? AND status="active"',
        reportedUser: target => target.id
      },
      agent: {
        sql: 'SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=? AND u.status="active" AND r.name="agent"',
        reportedUser: target => target.id
      }
    };
    const targetConfig = reportTargets[entityType];
    if (!targetConfig || !reason || !entityId) {
      return res.status(400).json({ error: 'Choose a supported report target and provide a reason' });
    }
    const [[target]] = await pool.execute(targetConfig.sql, [entityId]);
    if (!target) return res.status(404).json({ error: 'The item you are reporting is no longer available' });
    const resolvedReportedUserId = targetConfig.reportedUser(target);
    const requestedReportedUserId = req.body.reportedUserId == null ? null : positiveId(req.body.reportedUserId);
    if (req.body.reportedUserId != null && requestedReportedUserId !== resolvedReportedUserId) {
      return res.status(400).json({ error: 'Reported user does not match the selected item' });
    }
    if (Number(resolvedReportedUserId) === Number(req.session.user.id)) {
      return res.status(400).json({ error: 'You cannot report your own account or listing' });
    }
    const [[existing]] = await pool.execute(
      'SELECT id FROM user_reports WHERE reporter_user_id=? AND entity_type=? AND entity_id=? AND status IN ("open","reviewing") LIMIT 1',
      [req.session.user.id, entityType, entityId]
    );
    if (existing) return res.status(409).json({ error: 'You already have an open report for this item' });
    const [result] = await pool.execute(
      'INSERT INTO user_reports (reporter_user_id, reported_user_id, entity_type, entity_id, reason, details) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.user.id, resolvedReportedUserId, entityType, entityId, reason, details]
    );
    void notifyAdministrators({
      type: 'safety_report',
      title: 'New safety report requires review',
      body: `${entityType} report: ${reason}`,
      data: { reportId: Number(result.insertId), entityType, entityId }
    }).catch(error => console.error('Administrator report notification failed:', error.message));
    await audit(req, 'report_created', entityType, entityId, { reportedUserId: resolvedReportedUserId, reason });
    res.status(201).json({ id: result.insertId, status: 'open' });
  } catch (error) { next(error); }
});

app.post('/api/listings/:id/view', async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const [[listing]] = await pool.query(
      'SELECT id FROM listings WHERE id=? AND deleted_at IS NULL AND status="published"',
      [listingId]
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const viewerId = req.session.user?.id ? Number(req.session.user.id) : null;
    let viewed = false;
    if (viewerId) {
      const [[existing]] = await pool.query(
        'SELECT 1 FROM listing_views WHERE listing_id=? AND viewer_user_id=? LIMIT 1',
        [listingId, viewerId]
      );
      if (!existing) {
        await pool.execute(
          'INSERT INTO listing_views (listing_id, viewer_user_id) VALUES (?, ?)',
          [listingId, viewerId]
        );
        viewed = true;
      }
    }
    const [[row]] = await pool.query(
      'SELECT COUNT(*) views FROM listing_views WHERE listing_id=?',
      [listingId]
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json({ listingId, viewed, views: Number(row.views) });
  } catch (error) { next(error); }
});

app.post('/api/listings/:id/like', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const [[listing]] = await pool.query(
      'SELECT id FROM listings WHERE id=? AND deleted_at IS NULL AND status="published"',
      [listingId],
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    await pool.execute(
      'INSERT IGNORE INTO listing_likes (user_id, listing_id) VALUES (?, ?)',
      [req.session.user.id, listingId],
    );
    const [[row]] = await pool.query(
      'SELECT COUNT(*) likes FROM listing_likes WHERE listing_id=?',
      [listingId],
    );
    res.json({ liked: true, likes: Number(row.likes) });
  } catch (error) { next(error); }
});

app.delete('/api/listings/:id/like', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const [[listing]] = await pool.query(
      'SELECT id FROM listings WHERE id=? AND deleted_at IS NULL',
      [listingId],
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    await pool.execute(
      'DELETE FROM listing_likes WHERE user_id=? AND listing_id=?',
      [req.session.user.id, listingId],
    );
    const [[row]] = await pool.query(
      'SELECT COUNT(*) likes FROM listing_likes WHERE listing_id=?',
      [listingId],
    );
    res.json({ liked: false, likes: Number(row.likes) });
  } catch (error) { next(error); }
});

app.patch('/api/agent/profile', requireAuth, requireAgentAccess('profile.manage'), async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const firstName = normalizeProfileName(req.body.firstName);
    const lastName = normalizeProfileName(req.body.lastName);
    const phone = String(req.body.phone || '').trim().slice(0, 32);
    const city = normalizeProfileName(String(req.body.city || '').trim()).slice(0, 100);
    const bio = normalizeProfileBio(req.body.bio);
    if (!firstName || !lastName) return res.status(400).json({ error: 'First name and last name are required' });
    if (phone && !/^\+?[0-9][0-9\s().-]{6,24}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number' });
    await connection.beginTransaction();
    await connection.execute('INSERT INTO user_profiles (user_id, first_name, last_name, display_name) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE first_name=VALUES(first_name), last_name=VALUES(last_name)', [req.session.user.id, firstName, lastName, `${firstName} ${lastName}`.slice(0, 160)]);
    await connection.execute('INSERT INTO agent_profiles (user_id, phone, bio) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE phone=VALUES(phone), bio=VALUES(bio)', [req.session.user.id, phone || null, bio]);
    await connection.execute('UPDATE user_profiles SET first_name=?, last_name=?, display_name=?, city=? WHERE user_id=?', [firstName, lastName, `${firstName} ${lastName}`.slice(0, 160), city || null, req.session.user.id]);
    await connection.execute('UPDATE agent_profiles SET phone=?, bio=? WHERE user_id=?', [phone || null, bio, req.session.user.id]);
    await audit(req, 'agent_profile_updated', 'agent_profile', req.session.user.id, {}, connection);
    await connection.commit();
    req.session.user.firstName = firstName;
    req.session.user.lastName = lastName;
    res.json({ ok: true, profile: { firstName, lastName, phone, city, bio } });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That phone number is already in use' });
    next(error);
  } finally { connection.release(); }
});

app.post('/api/agent/profile/photo', requireAuth, requireAgentAccess('profile.manage'), upload.single('profilePic'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, WebP, or AVIF profile image' });
    const stored = await storeAgentProfileImage(req.file, req.session.user.id);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await persistProfileImageUrl(connection, req.session.user.id, stored.url);
      await audit(req, 'agent_profile_photo_updated', 'agent_profile', req.session.user.id, {}, connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    req.session.user.profileImageUrl = stored.url;
    req.session.user.avatarUrl = stored.url;
    res.json({ profileImageUrl: stored.url, avatarUrl: stored.url });
  } catch (error) { next(error); }
});

app.get('/api/owner/dashboard', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  try {
    const ownerId = req.session.user.id;
    const organization = await getOwnerOrganizationData(pool, ownerId);
    const [[ownerProfile]] = await pool.execute(
      'SELECT owner_profile_enabled publicProfileEnabled FROM user_profiles WHERE user_id=?',
      [ownerId],
    );
    const [[summary]] = await pool.execute(
      `SELECT
        COUNT(*) totalListings,
        SUM(l.status='published') publishedListings,
        SUM(l.status='pending_review') pendingListings,
        (SELECT COUNT(*) FROM agent_subaccounts sa WHERE sa.main_agent_user_id=? AND sa.status IN ('active','pending')) teamMembers,
        (SELECT COUNT(*) FROM bookings b WHERE b.host_user_id=? AND b.status IN ('pending','payment_pending')) pendingBookings
       FROM listings l WHERE l.owner_user_id=? AND l.deleted_at IS NULL`,
      [ownerId, ownerId, ownerId]
    );
    const [listings] = await pool.execute(
      `SELECT l.id, l.title, l.slug, l.status, l.city, l.updated_at updatedAt,
              l.property_group_id propertyGroupId, pg.name propertyGroupName,
              COALESCE(v.verification_status, 'unverified') propertyVerificationStatus,
              (SELECT lai.status FROM listing_agent_invitations lai
               WHERE lai.listing_id=l.id AND lai.owner_user_id=?
                 AND lai.status IN ('pending','accepted')
               ORDER BY lai.invited_at DESC LIMIT 1) agentInvitationStatus,
              (SELECT lai.agent_user_id FROM listing_agent_invitations lai
               WHERE lai.listing_id=l.id AND lai.owner_user_id=?
                 AND lai.status IN ('pending','accepted')
               ORDER BY lai.invited_at DESC LIMIT 1) managingAgentId
       FROM listings l
       LEFT JOIN property_groups pg ON pg.id=l.property_group_id
       LEFT JOIN listing_verifications v ON v.listing_id=l.id
       WHERE l.owner_user_id=? AND l.deleted_at IS NULL
       ORDER BY l.updated_at DESC LIMIT 50`,
      [ownerId, ownerId, ownerId]
    );
    res.json({
      identity: organization.identity,
      organization: organization.business,
      publicProfileEnabled: ownerProfile?.publicProfileEnabled === true || ownerProfile?.publicProfileEnabled === 1,
      canPublishDirectly: canOwnerPublishDirectly({
          role: 'property_owner',
          ...organization.publication
        }),
      summary: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, Number(value || 0)])),
      listings
    });
  } catch (error) { next(error); }
});

app.get('/api/owner/profile', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  try {
    const [[profile]] = await pool.execute(
      `SELECT u.id, u.email, u.phone, p.first_name firstName, p.last_name lastName,
         p.avatar_url avatarUrl, p.bio, p.city, p.owner_profile_enabled publicProfileEnabled
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE u.id=? AND u.status='active'`,
      [req.session.user.id],
    );
    if (!profile) return res.status(404).json({ error: 'Your owner profile could not be found.' });
    profile.publicProfileEnabled = Number(profile.publicProfileEnabled) === 1;
    res.json({ profile });
  } catch (error) { next(error); }
});

app.post('/api/owner/profile/photo', requireAuth, requireRole('property_owner'), upload.single('profilePic'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, WebP, or AVIF profile image' });
    const stored = await storeUserProfileImage(req.file, req.session.user.id);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await persistProfileImageUrl(connection, req.session.user.id, stored.url);
      await audit(req, 'owner_profile_photo_updated', 'user_profile', req.session.user.id, {}, connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    req.session.user.avatarUrl = stored.url;
    req.session.user.profileImageUrl = stored.url;
    res.json({ avatarUrl: stored.url });
  } catch (error) { next(error); }
});

app.patch('/api/owner/profile', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  const enabled = req.body?.publicProfileEnabled;
  const hasProfileFields = ['firstName', 'lastName', 'phone', 'city', 'bio']
    .some(field => Object.prototype.hasOwnProperty.call(req.body || {}, field));
  if (typeof enabled !== 'boolean' && !hasProfileFields) {
    return res.status(400).json({ error: 'Choose profile details or a public profile setting to update.' });
  }
  const profileInput = hasProfileFields ? {
    firstName: normalizeProfileName(req.body.firstName),
    lastName: normalizeProfileName(req.body.lastName),
    phone: String(req.body.phone || '').trim().slice(0, 32),
    city: normalizeProfileName(String(req.body.city || '').trim()).slice(0, 100),
    bio: normalizeProfileBio(req.body.bio),
  } : null;
  if (profileInput && (!profileInput.firstName || !profileInput.lastName)) {
    return res.status(400).json({ error: 'First name and last name are required.' });
  }
  if (profileInput?.phone && !/^\+?[0-9][0-9\s().-]{6,24}$/.test(profileInput.phone)) {
    return res.status(400).json({ error: 'Enter a valid phone number.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let profile = null;
    if (hasProfileFields) {
      await connection.execute(
        `INSERT INTO user_profiles (user_id,first_name,last_name,display_name,bio,city)
         VALUES (?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE first_name=VALUES(first_name),last_name=VALUES(last_name),
           display_name=VALUES(display_name),bio=VALUES(bio),city=VALUES(city)`,
        [req.session.user.id, profileInput.firstName, profileInput.lastName, `${profileInput.firstName} ${profileInput.lastName}`.slice(0, 160), profileInput.bio, profileInput.city || null],
      );
      await connection.execute('UPDATE users SET phone=? WHERE id=?', [profileInput.phone || null, req.session.user.id]);
      profile = profileInput;
      req.session.user.firstName = profileInput.firstName;
      req.session.user.lastName = profileInput.lastName;
      await audit(req, 'owner_profile_updated', 'user_profile', req.session.user.id, {}, connection);
    }
    if (typeof enabled === 'boolean') {
      await connection.execute(
        'UPDATE user_profiles SET owner_profile_enabled=? WHERE user_id=?',
        [enabled, req.session.user.id],
      );
      await audit(req, 'owner_public_profile_updated', 'user_profile', req.session.user.id, { enabled }, connection);
    }
    if (!hasProfileFields) {
      const [[existing]] = await connection.execute('SELECT user_id FROM user_profiles WHERE user_id=?', [req.session.user.id]);
      if (!existing) {
        await connection.rollback();
        return res.status(404).json({ error: 'Your owner profile could not be found.' });
      }
    }
    await connection.commit();
    res.json({
      ok: true,
      ...(typeof enabled === 'boolean' ? { publicProfileEnabled: enabled } : {}),
      ...(profile ? { profile } : {}),
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That phone number is already in use.' });
    next(error);
  } finally { connection.release(); }
});

app.get('/api/owner/organizations', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  try {
    const data = await getOwnerOrganizationsData(pool, req.session.user.id);
    res.json(data);
  } catch (error) { next(error); }
});

app.get('/api/owner/property-groups', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  try {
    const [groups] = await pool.execute(
      `SELECT pg.id, pg.name, pg.description, pg.city, pg.region,
        pt.name propertyType, pg.business_id businessId, b.legal_name businessName,
        COUNT(l.id) unitCount,
        SUM(l.status='published') publishedUnitCount,
        (SELECT lm.public_url
         FROM listings cover_listing
         JOIN listing_media lm ON lm.listing_id=cover_listing.id
         WHERE cover_listing.property_group_id=pg.id AND cover_listing.deleted_at IS NULL
         ORDER BY (cover_listing.status='published') DESC, cover_listing.id,
           lm.is_cover DESC, lm.sort_order, lm.id
         LIMIT 1) coverUrl
       FROM property_groups pg
       JOIN property_types pt ON pt.id=pg.property_type_id
       LEFT JOIN businesses b ON b.id=pg.business_id
       LEFT JOIN listings l ON l.property_group_id=pg.id AND l.deleted_at IS NULL
       WHERE pg.owner_user_id=?
       GROUP BY pg.id, pg.name, pg.description, pg.city, pg.region,
         pt.name, pg.business_id, b.legal_name
       ORDER BY pg.updated_at DESC, pg.id DESC`,
      [req.session.user.id]
    );
    res.json({ groups: groups.map(group => ({
      ...group,
      id: Number(group.id),
      businessId: group.businessId == null ? null : Number(group.businessId),
      unitCount: Number(group.unitCount) || 0,
      publishedUnitCount: Number(group.publishedUnitCount) || 0
    })) });
  } catch (error) { next(error); }
});

app.post('/api/owner/property-groups', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  const name = String(req.body.name || '').trim().slice(0, 180);
  const description = String(req.body.description || '').trim().slice(0, 5000) || null;
  const city = String(req.body.city || '').trim().slice(0, 100) || null;
  const region = String(req.body.region || '').trim().slice(0, 100) || null;
  const propertyType = String(req.body.propertyType || '').trim();
  const businessId = req.body.businessId ? positiveId(req.body.businessId) : null;
  if (!name || !propertyType) return res.status(400).json({ error: 'A property name and category are required.' });
  if (req.body.businessId && !businessId) return res.status(400).json({ error: 'Choose a valid owner organization.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [req.session.user.id]);
    const [[type]] = await connection.execute('SELECT id FROM property_types WHERE name=?', [propertyType]);
    if (!type) {
      await connection.rollback();
      return res.status(400).json({ error: 'Choose a supported property category.' });
    }
    if (businessId) {
      const [[business]] = await connection.execute(
        'SELECT id FROM businesses WHERE id=? AND owner_user_id=? AND business_type="owner"',
        [businessId, req.session.user.id]
      );
      if (!business) {
        await connection.rollback();
        return res.status(403).json({ error: 'You cannot link this property group to that organization.' });
      }
    }
    const [result] = await connection.execute(
      `INSERT INTO property_groups
        (owner_user_id, business_id, property_type_id, name, description, city, region)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.session.user.id, businessId, type.id, name, description, city, region]
    );
    await connection.commit();
    res.status(201).json({
      group: {
        id: Number(result.insertId),
        name,
        description,
        city,
        region,
        propertyType,
        businessId,
        unitCount: 0,
        publishedUnitCount: 0,
        coverUrl: null
      }
    });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
});

app.get('/api/owner/organization', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  try {
    const organization = await getOwnerOrganizationData(pool, req.session.user.id);
    res.json({ identity: organization.identity, organization: organization.business });
  } catch (error) { next(error); }
});

const saveOwnerOrganization = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const requestedBusinessId = req.body.businessId ? positiveId(req.body.businessId) : null;
    if (req.body.businessId && !requestedBusinessId) return res.status(400).json({ error: 'Choose a valid organization.' });
    const createNew = req.path.endsWith('/organizations') && !requestedBusinessId;
    const legalName = String(req.body.legalName || '').trim().slice(0, 190);
    const registrationNumber = String(req.body.registrationNumber || '').trim().slice(0, 100);
    const licenseNumber = String(req.body.licenseNumber || '').trim().slice(0, 100);
    const taxIdentifier = String(req.body.taxIdentifier || '').trim().slice(0, 100);
    const countryCode = String(req.body.countryCode || 'TZ').trim().toUpperCase();
    const files = Object.fromEntries(OWNER_BUSINESS_DOCUMENT_TYPES.map(type => [type, req.files?.[type]?.[0]]));
    if (!legalName || !registrationNumber || !licenseNumber || !taxIdentifier
      || !/^[A-Z]{2}$/.test(countryCode)) {
      return res.status(400).json({ error: 'Enter the registered organization name, registration number, business license number, tax identifier, and a valid country code.' });
    }
    const missingDocument = OWNER_BUSINESS_DOCUMENT_TYPES.find(type => !files[type]);
    if (missingDocument) {
      const labels = {
        registration_certificate: 'organization registration certificate',
        tax_certificate: 'TRA/tax certificate',
        business_license: 'business license'
      };
      return res.status(400).json({ error: `Upload the ${labels[missingDocument]} to submit the organization for review.` });
    }

    await connection.beginTransaction();
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [req.session.user.id]);
    const entitlements = await getEntitlements(connection, req.session.user.id, 'owners');
    const [[existing]] = requestedBusinessId
      ? await connection.execute(
        "SELECT id FROM businesses WHERE id=? AND owner_user_id=? AND business_type='owner' FOR UPDATE",
        [requestedBusinessId, req.session.user.id]
      )
      : createNew
        ? [[]]
        : await connection.execute(
          "SELECT id FROM businesses WHERE owner_user_id=? AND business_type='owner' ORDER BY updated_at DESC, id DESC LIMIT 1 FOR UPDATE",
          [req.session.user.id]
        );
    if (requestedBusinessId && !existing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Organization not found.' });
    }
    if (existing) {
      await connection.rollback();
      return res.status(409).json({ error: 'Submitted organization registration details and documents are view-only. Contact Makazi Go support if a correction is required.' });
    }
    await assertPlanLimit(
      connection,
      entitlements,
      'max_organizations',
      entitlements.usage.organizations,
    );
    const [created] = await connection.execute(
      `INSERT INTO businesses
       (business_type, owner_user_id, legal_name, registration_number, license_number, tax_identifier, country_code, status)
       VALUES ('owner', ?, ?, ?, ?, ?, ?, 'pending')`,
      [req.session.user.id, legalName, registrationNumber, licenseNumber, taxIdentifier, countryCode]
    );
    const businessId = Number(created.insertId);
    for (const documentType of OWNER_BUSINESS_DOCUMENT_TYPES) {
      const stored = await storePrivateDocument(files[documentType], req.session.user.id);
      await connection.execute(
        'UPDATE business_documents SET is_current=FALSE WHERE business_id=? AND document_type=? AND is_current=TRUE',
        [businessId, documentType]
      );
      await connection.execute(
        `INSERT INTO business_documents
         (business_id, document_type, storage_key, encryption_version, original_filename, is_current)
         VALUES (?, ?, ?, ?, ?, TRUE)`,
        [
          businessId,
          documentType,
          stored.key,
          stored.encryptionVersion,
          path.basename(String(files[documentType].originalname || documentType)).replace(/[\r\n"]/g, '').slice(0, 255) || documentType
        ]
      );
    }
    await audit(req, 'owner_business_submitted', 'business', businessId, {}, connection);
    await connection.commit();
    void notifyAdministrators({
      type: 'owner_business_pending',
      title: 'Owner organization needs review',
      body: `${legalName} submitted organization documents for owner publishing access.`,
      data: { businessId, ownerId: req.session.user.id }
    }).catch(error => console.error('Owner organization review notification failed:', error.message));
    void notifyUser(req.session.user.id, {
      type: 'owner_business_submitted',
      title: 'Organization submitted for review',
      body: 'Your organization documents are with the Makazi Go team for review. Direct publishing remains off until identity and organization checks are approved.',
      data: { businessId }
    }).catch(error => console.error('Owner organization confirmation notification failed:', error.message));
    const organization = await getOwnerOrganizationData(pool, req.session.user.id, businessId);
    res.status(201).json({ identity: organization.identity, organization: organization.business });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
};

app.post('/api/owner/organization', requireAuth, requireRole('property_owner'), businessDocumentUpload, saveOwnerOrganization);
app.post('/api/owner/organizations', requireAuth, requireRole('property_owner'), businessDocumentUpload, saveOwnerOrganization);

app.patch('/api/owner/organizations/:id', requireAuth, requireRole('property_owner'), async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  if (!businessId || typeof req.body.publicProfileEnabled !== 'boolean') {
    return res.status(400).json({ error: 'Choose a valid organization and public profile setting.' });
  }
  try {
    const [[business]] = await pool.execute(
      "SELECT id, status FROM businesses WHERE id=? AND owner_user_id=? AND business_type='owner'",
      [businessId, req.session.user.id]
    );
    if (!business) return res.status(404).json({ error: 'Organization not found.' });
    if (req.body.publicProfileEnabled && business.status !== 'verified') {
      return res.status(409).json({ error: 'Organization visibility is available after its registration documents are verified.' });
    }
    const publicDescription = typeof req.body.publicDescription === 'string'
      ? req.body.publicDescription.trim().slice(0, 500)
      : undefined;
    await pool.execute(
      `UPDATE businesses SET public_profile_enabled=?,
       public_description=COALESCE(?, public_description) WHERE id=? AND owner_user_id=?`,
      [req.body.publicProfileEnabled, publicDescription ?? null, businessId, req.session.user.id]
    );
    await audit(req, 'owner_organization_publicity_updated', 'business', businessId, {
      publicProfileEnabled: req.body.publicProfileEnabled,
    });
    res.json({
      ok: true,
      publicProfileEnabled: req.body.publicProfileEnabled,
      publicUrl: req.body.publicProfileEnabled ? `/organization.html?id=${businessId}` : null,
    });
  } catch (error) { next(error); }
});

app.post('/api/owner/organizations/:id/profile-image', requireAuth, requireRole('property_owner'), upload.single('profilePic'), async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  if (!businessId) return res.status(400).json({ error: 'Choose a valid organization.' });
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, WebP, or AVIF organization profile image.' });
  try {
    const [[business]] = await pool.execute(
      "SELECT id FROM businesses WHERE id=? AND owner_user_id=? AND business_type='owner'",
      [businessId, req.session.user.id]
    );
    if (!business) return res.status(404).json({ error: 'Organization not found.' });
    const stored = await storeOrganizationProfileImage(req.file, businessId);
    await pool.execute(
      'UPDATE businesses SET profile_image_url=? WHERE id=? AND owner_user_id=?',
      [stored.url, businessId, req.session.user.id]
    );
    await audit(req, 'owner_organization_profile_image_updated', 'business', businessId, {});
    res.json({ ok: true, profileImageUrl: stored.url });
  } catch (error) { next(error); }
});

app.patch('/api/owner/organizations/:id/properties/:listingId', requireAuth, requireOrganizationManager, async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  const listingId = positiveId(req.params.listingId);
  if (!businessId || !listingId || typeof req.body.linked !== 'boolean') {
    return res.status(400).json({ error: 'Choose a valid organization, property, and link setting.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[listing]] = await connection.execute(
      'SELECT id, property_group_id propertyGroupId FROM listings WHERE id=? AND owner_user_id=? AND deleted_at IS NULL FOR UPDATE',
      [listingId, req.organizationAccess.ownerId]
    );
    if (!listing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Property not found.' });
    }
    if (listing.propertyGroupId) {
      const [[group]] = await connection.execute(
        'SELECT business_id businessId FROM property_groups WHERE id=? AND owner_user_id=? FOR UPDATE',
        [listing.propertyGroupId, req.organizationAccess.ownerId]
      );
      if (!group || (group.businessId && Number(group.businessId) !== businessId)) {
        await connection.rollback();
        return res.status(409).json({ error: 'Unlink a named property from its current organization before changing its organization.' });
      }
      const nextBusinessId = req.body.linked ? businessId : null;
      await connection.execute(
        'UPDATE property_groups SET business_id=? WHERE id=? AND owner_user_id=?',
        [nextBusinessId, listing.propertyGroupId, req.organizationAccess.ownerId]
      );
      await connection.execute(
        'UPDATE listings SET business_id=? WHERE property_group_id=? AND owner_user_id=?',
        [nextBusinessId, listing.propertyGroupId, req.organizationAccess.ownerId]
      );
    } else {
      await connection.execute(
        'UPDATE listings SET business_id=? WHERE id=? AND owner_user_id=?',
        [req.body.linked ? businessId : null, listingId, req.organizationAccess.ownerId]
      );
    }
    await connection.commit();
    await audit(req, req.body.linked ? 'owner_property_linked_to_organization' : 'owner_property_unlinked_from_organization', 'listing', listingId, {
      businessId,
    });
    res.json({ ok: true, businessId: req.body.linked ? businessId : null });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
});

app.patch('/api/owner/organizations/:id/properties/:listingId/agent', requireAuth, requireOrganizationManager, async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  const listingId = positiveId(req.params.listingId);
  const agentId = req.body.agentId === null ? null : positiveId(req.body.agentId);
  if (!businessId || !listingId || (req.body.agentId !== null && !agentId)) {
    return res.status(400).json({ error: 'Choose a valid organization, listing, and agent assignment.' });
  }
  if (Number(req.organizationAccess.ownerId) !== Number(req.session.user.id)) {
    return res.status(403).json({ error: 'Only the property owner can assign or remove listing agents.' });
  }
  try {
    const [[listing]] = await pool.execute(
      `SELECT id FROM listings WHERE id=? AND business_id=? AND owner_user_id=?
       AND deleted_at IS NULL`,
      [listingId, businessId, req.organizationAccess.ownerId],
    );
    if (!listing) return res.status(404).json({ error: 'Organization listing not found.' });
    if (agentId) {
      const [[membership]] = await pool.execute(
        `SELECT id FROM business_agent_invitations
         WHERE business_id=? AND agent_user_id=? AND status='accepted'`,
        [businessId, agentId],
      );
      if (!membership) return res.status(400).json({ error: 'Assign the listing to an agent who has accepted this organization invitation.' });
    }
    await pool.execute(
      'UPDATE listings SET agent_user_id=? WHERE id=? AND business_id=? AND owner_user_id=?',
      [agentId, listingId, businessId, req.organizationAccess.ownerId],
    );
    await audit(req, 'owner_organization_listing_agent_assigned', 'listing', listingId, {
      businessId,
      agentId,
    });
    res.json({ ok: true, listingId, agentId });
  } catch (error) { next(error); }
});

app.post('/api/owner/organizations/:id/agents', requireAuth, requireOrganizationManager, async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  let agentId = positiveId(req.body.agentId);
  const contact = String(req.body.contact || '').trim().slice(0, 254);
  const organizationRole = ['manager', 'agent'].includes(req.body.organizationRole)
    ? req.body.organizationRole
    : req.body.canManageOrganization === true ? 'manager' : 'agent';
  if (!businessId || (!agentId && !contact)) {
    return res.status(400).json({ error: 'Choose an existing agent or enter their registered email or phone.' });
  }
  if (!req.body.organizationRole
    && !contact
    && (typeof req.body.canManageOrganization !== 'boolean' || typeof req.body.canManageProperties !== 'boolean')) {
    return res.status(400).json({ error: 'Choose the organization role and property permissions.' });
  }
  const canManageOrganization = organizationRole === 'manager';
  const canManageProperties = organizationRole === 'manager' || req.body.canManageProperties === true;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[business]] = await connection.execute(
      "SELECT id, legal_name, owner_user_id ownerId FROM businesses WHERE id=? AND business_type='owner' FOR UPDATE",
      [businessId]
    );
    if (!business) {
      await connection.rollback();
      return res.status(404).json({ error: 'Organization not found.' });
    }
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [business.ownerId]);
    const entitlements = await getEntitlements(connection, business.ownerId, 'owners');
    if (!agentId && contact) {
      const [[matchedAgent]] = await connection.execute(
        `SELECT u.id FROM users u
         JOIN user_roles ur ON ur.user_id=u.id
         JOIN roles r ON r.id=ur.role_id
         WHERE (LOWER(u.email)=LOWER(?) OR u.phone=?)
           AND u.status='active' AND r.name='agent' LIMIT 1 FOR UPDATE`,
        [contact, contact],
      );
      agentId = positiveId(matchedAgent?.id);
    }
    if (!agentId || agentId === Number(req.session.user.id)) {
      await connection.rollback();
      return res.status(404).json({ error: 'No active agent account matches that email or phone.' });
    }
    const [[agent]] = await connection.execute(
      `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id
       WHERE u.id=? AND u.status='active' AND r.name='agent'`,
      [agentId]
    );
    if (!agent) {
      await connection.rollback();
      return res.status(400).json({ error: 'Choose an active independent agent account.' });
    }
    const [[existingInvitation]] = await connection.execute(
      `SELECT id, status FROM business_agent_invitations
       WHERE business_id=? AND agent_user_id=? FOR UPDATE`,
      [businessId, agentId],
    );
    if (['pending', 'accepted', 'suspended'].includes(existingInvitation?.status)) {
      await connection.rollback();
      return res.status(409).json({
        error: existingInvitation.status === 'pending'
          ? 'An invitation is already waiting for this agent.'
          : existingInvitation.status === 'suspended'
            ? 'This agent has suspended membership. Reactivate it from organization access controls.'
            : 'This agent already has access to the organization.',
      });
    }
    const alreadyCounted = ['pending', 'accepted'].includes(existingInvitation?.status);
    await assertPlanLimit(
      connection,
      entitlements,
      'max_agents_across_organizations',
      entitlements.usage.agents,
      alreadyCounted ? 0 : 1,
    );
    const [result] = await connection.execute(
      `INSERT INTO business_agent_invitations
       (business_id, agent_user_id, invited_by_user_id, status, organization_role,
        can_manage_organization, can_manage_properties)
       VALUES (?, ?, ?, 'pending', ?, ?, ?)
       ON DUPLICATE KEY UPDATE invited_by_user_id=VALUES(invited_by_user_id),
         organization_role=VALUES(organization_role),
         status='pending', can_manage_organization=VALUES(can_manage_organization),
         can_manage_properties=VALUES(can_manage_properties),
         access_request_status=NULL, requested_organization_role=NULL,
         requested_can_manage_properties=NULL, access_requested_at=NULL,
         access_resolved_at=NULL, access_resolved_by_user_id=NULL,
         invited_at=UTC_TIMESTAMP(), responded_at=NULL`,
      [businessId, agentId, req.session.user.id, organizationRole, canManageOrganization, canManageProperties]
    );
    const [[invitation]] = await connection.execute(
      'SELECT id FROM business_agent_invitations WHERE business_id=? AND agent_user_id=?',
      [businessId, agentId]
    );
    await audit(
      req,
      'owner_organization_agent_invited',
      'business_agent_invitation',
      invitation.id,
      { businessId, agentId },
      connection,
    );
    await connection.commit();
    void notifyUser(agentId, {
      type: 'organization_agent_invitation',
      title: 'Organization management invitation',
      body: `You have been invited to work with ${business.legal_name}. Review the requested access.`,
      data: { organizationInvitationId: Number(invitation.id), businessId },
    }).catch(error => console.error('Organization agent invitation notification failed:', error.message));
    void notifyUser(req.session.user.id, {
      type: 'organization_agent_invitation_sent',
      title: 'Agent invitation sent',
      body: `Your invitation to join ${business.legal_name} is pending the agent's response.`,
      data: { organizationInvitationId: Number(invitation.id), businessId, agentId },
    }).catch(error => console.error('Organization invitation owner notification failed:', error.message));
    if (Number(business.ownerId) !== Number(req.session.user.id)) {
      void notifyUser(business.ownerId, {
        type: 'organization_agent_invitation_sent',
        title: 'Organization agent invited',
        body: `An organization manager invited an agent to join ${business.legal_name}.`,
        data: { organizationInvitationId: Number(invitation.id), businessId, agentId },
      }).catch(error => console.error('Organization owner invitation notification failed:', error.message));
    }
    res.status(result.affectedRows === 1 ? 201 : 200).json({ ok: true, invitationId: Number(invitation.id), status: 'pending' });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
});

app.patch('/api/owner/organizations/:id/agents/:invitationId', requireAuth, requireOrganizationManager, async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  const invitationId = positiveId(req.params.invitationId);
  const status = ['revoked', 'suspended', 'accepted'].includes(req.body.status) ? req.body.status : null;
  const organizationRole = ['manager', 'agent'].includes(req.body.organizationRole)
    ? req.body.organizationRole
    : null;
  const permissionUpdate = typeof req.body.canManageOrganization === 'boolean'
    && typeof req.body.canManageProperties === 'boolean';
  const accessRequestDecision = ['approved', 'declined'].includes(req.body.accessRequestDecision)
    ? req.body.accessRequestDecision
    : null;
  if (!businessId || !invitationId
    || (!status && !organizationRole && !permissionUpdate && !accessRequestDecision)
    || (accessRequestDecision && (status || organizationRole || permissionUpdate))) {
    return res.status(400).json({ error: 'Choose a valid organization-agent update.' });
  }
  try {
    const [[result]] = await pool.execute(
      `SELECT invitation.id, invitation.agent_user_id agentUserId,
         invitation.status currentStatus, invitation.access_request_status accessRequestStatus,
         invitation.requested_organization_role requestedOrganizationRole,
         invitation.requested_can_manage_properties requestedCanManageProperties,
         business.owner_user_id ownerId
       FROM business_agent_invitations invitation
       JOIN businesses business ON business.id=invitation.business_id
       WHERE invitation.id=? AND invitation.business_id=?
         AND business.business_type='owner'`,
      [invitationId, businessId]
    );
    if (!result) return res.status(404).json({ error: 'Organization agent assignment not found.' });
    if (accessRequestDecision
      && (result.accessRequestStatus !== 'pending' || result.currentStatus !== 'accepted')) {
      return res.status(409).json({ error: 'This organization access request is no longer pending.' });
    }
    if (status === 'accepted' && result.currentStatus !== 'suspended') {
      return res.status(409).json({ error: 'Only a suspended organization agent can be reactivated.' });
    }
    if (accessRequestDecision) {
      const [update] = await pool.execute(
        `UPDATE business_agent_invitations SET
           access_request_status=?, access_resolved_at=UTC_TIMESTAMP(),
           access_resolved_by_user_id=?,
           organization_role=IF(?='approved',COALESCE(requested_organization_role,organization_role),organization_role),
           can_manage_organization=IF(?='approved',COALESCE(requested_organization_role='manager',can_manage_organization),can_manage_organization),
           can_manage_properties=IF(?='approved',COALESCE(requested_can_manage_properties,can_manage_properties),can_manage_properties)
         WHERE id=? AND business_id=? AND access_request_status='pending'`,
        [accessRequestDecision, req.session.user.id, accessRequestDecision,
          accessRequestDecision, accessRequestDecision, invitationId, businessId],
      );
      if (!update.affectedRows) {
        return res.status(409).json({ error: 'This organization access request is no longer pending.' });
      }
      await audit(req, `owner_organization_access_request_${accessRequestDecision}`,
        'business_agent_invitation', invitationId,
        { businessId, agentId: Number(result.agentUserId) });
      void notifyUser(result.agentUserId, {
        type: `organization_access_request_${accessRequestDecision}`,
        title: accessRequestDecision === 'approved' ? 'Organization access updated' : 'Access request declined',
        body: accessRequestDecision === 'approved'
          ? 'Your organization access request was approved.'
          : 'Your organization access request was declined.',
        data: { organizationId: businessId, invitationId },
      }).catch(error => console.error('Organization access-request notification failed:', error.message));
    } else if (status === 'suspended' || status === 'accepted') {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [result.ownerId]);
        if (status === 'accepted') {
          const entitlements = await getEntitlements(connection, result.ownerId, 'owners');
          await assertPlanLimit(
            connection,
            entitlements,
            'max_agents_across_organizations',
            entitlements.usage.agents,
          );
        }
        await connection.execute(
          `UPDATE business_agent_invitations SET status=?,responded_at=UTC_TIMESTAMP(),
             access_request_status=NULL,requested_organization_role=NULL,
             requested_can_manage_properties=NULL,access_requested_at=NULL,
             access_resolved_at=NULL,access_resolved_by_user_id=NULL
           WHERE id=? AND business_id=?`,
          [status, invitationId, businessId],
        );
        await audit(req, `owner_organization_agent_${status}`, 'business_agent_invitation',
          invitationId, { businessId, agentId: Number(result.agentUserId) }, connection);
        await connection.commit();
      } catch (error) {
        try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
        if (error.code === 'PLAN_LIMIT_REACHED') {
          return res.status(403).json({ error: error.message, ...planLimitResponse(error) });
        }
        throw error;
      } finally { connection.release(); }
    } else {
      const managedRole = organizationRole || null;
      const canManageOrganization = organizationRole
        ? organizationRole === 'manager'
        : permissionUpdate ? req.body.canManageOrganization : null;
      const canManageProperties = organizationRole
        ? organizationRole === 'manager' || (permissionUpdate && req.body.canManageProperties)
        : permissionUpdate ? req.body.canManageProperties : null;
      await pool.execute(
        `UPDATE business_agent_invitations SET
         status=COALESCE(?, status),
         can_manage_organization=COALESCE(?, can_manage_organization),
         can_manage_properties=COALESCE(?, can_manage_properties),
         organization_role=COALESCE(?, organization_role),
         responded_at=IF(? IS NULL, responded_at, UTC_TIMESTAMP())
         WHERE id=? AND business_id=?`,
        [status, canManageOrganization, canManageProperties, managedRole,
          status, invitationId, businessId],
      );
      await audit(req, status ? 'owner_organization_agent_revoked' : 'owner_organization_agent_permissions_updated',
        'business_agent_invitation', invitationId, { businessId, agentId: Number(result.agentUserId) });
    }
    if (status) {
      void notifyUser(result.agentUserId, {
        type: `organization_agent_${status}`,
        title: status === 'suspended' ? 'Organization access suspended'
          : status === 'accepted' ? 'Organization access restored' : 'Organization access ended',
        body: status === 'suspended' ? 'Your access to this organization was suspended by its owner.'
          : status === 'accepted' ? 'Your access to this organization was restored by its owner.'
            : 'Your access to this organization was removed by its owner.',
        data: { organizationId: businessId },
      }).catch(error => console.error('Organization access notification failed:', error.message));
    }
    if (status === 'suspended') {
      void notifyUser(result.ownerId, {
        type: 'organization_agent_suspended',
        title: 'Agent suspended',
        body: 'The selected agent no longer has access to this organization.',
        data: { organizationId: businessId, agentId: Number(result.agentUserId) },
      }).catch(error => console.error('Organization suspension notification failed:', error.message));
    }
    res.json({
      ok: true,
      status: accessRequestDecision || status || 'updated',
      accessRequestStatus: accessRequestDecision || undefined,
    });
  } catch (error) { next(error); }
});

app.get('/api/agent/organization-invitations', requireAuth, requireRole('agent'), async (req, res, next) => {
  try {
    const [invitations] = await pool.execute(
      `SELECT invitation.id, invitation.business_id organizationId,
         invitation.status, invitation.organization_role organizationRole,
         invitation.can_manage_organization canManageOrganization,
         invitation.can_manage_properties canManageProperties, invitation.invited_at invitedAt,
         invitation.responded_at respondedAt,
         invitation.access_request_status accessRequestStatus,
         invitation.requested_organization_role requestedOrganizationRole,
         invitation.requested_can_manage_properties requestedCanManageProperties,
         invitation.access_requested_at accessRequestedAt,
         business.legal_name organizationName, business.status organizationStatus,
         business.profile_image_url profileImageUrl, business.owner_user_id ownerId,
         ownerProfile.first_name ownerFirstName, ownerProfile.last_name ownerLastName,
         inviterProfile.first_name inviterFirstName, inviterProfile.last_name inviterLastName
       FROM business_agent_invitations invitation
       JOIN businesses business ON business.id=invitation.business_id
       LEFT JOIN user_profiles ownerProfile ON ownerProfile.user_id=business.owner_user_id
       LEFT JOIN user_profiles inviterProfile ON inviterProfile.user_id=invitation.invited_by_user_id
       WHERE invitation.agent_user_id=?
       ORDER BY FIELD(invitation.status,'pending','accepted','suspended','declined','revoked'),
         invitation.invited_at DESC`,
      [req.session.user.id]
    );
    res.json({
      invitations: invitations.map(invitation => ({
        ...invitation,
        canManageOrganization: invitation.canManageOrganization === true || invitation.canManageOrganization === 1,
        canManageProperties: invitation.canManageProperties === true || invitation.canManageProperties === 1,
        requestedCanManageProperties: invitation.requestedCanManageProperties === null
          || invitation.requestedCanManageProperties === undefined
          ? null
          : invitation.requestedCanManageProperties === true || invitation.requestedCanManageProperties === 1,
        ownerName: [invitation.ownerFirstName, invitation.ownerLastName].filter(Boolean).join(' ') || 'Organization owner',
        inviterName: [invitation.inviterFirstName, invitation.inviterLastName].filter(Boolean).join(' ') || 'Organization manager',
      })),
    });
  } catch (error) { next(error); }
});

app.get('/api/agent/organizations/:id', requireAuth, requireRole('agent'), async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  if (!businessId) return res.status(404).json({ error: 'Accepted organization not found.' });
  try {
    const [[membership]] = await pool.execute(
      `SELECT invitation.id invitationId, invitation.organization_role organizationRole,
         invitation.can_manage_organization canManageOrganization,
         invitation.can_manage_properties canManageProperties,
         invitation.access_request_status accessRequestStatus,
         invitation.requested_organization_role requestedOrganizationRole,
         invitation.requested_can_manage_properties requestedCanManageProperties,
         invitation.access_requested_at accessRequestedAt,
         business.legal_name legalName, business.public_description publicDescription,
         business.profile_image_url profileImageUrl, business.country_code countryCode,
         business.status organizationStatus, business.owner_user_id ownerId,
         ownerProfile.first_name ownerFirstName, ownerProfile.last_name ownerLastName
       FROM business_agent_invitations invitation
       JOIN businesses business ON business.id=invitation.business_id
       LEFT JOIN user_profiles ownerProfile ON ownerProfile.user_id=business.owner_user_id
       WHERE invitation.business_id=? AND invitation.agent_user_id=?
         AND invitation.status='accepted' AND business.business_type='owner'`,
      [businessId, req.session.user.id],
    );
    if (!membership) return res.status(404).json({ error: 'Accepted organization not found.' });

    const canManageOrganization = membership.organizationRole === 'manager'
      || membership.canManageOrganization === true || membership.canManageOrganization === 1;
    const canManageProperties = canManageOrganization
      || membership.canManageProperties === true || membership.canManageProperties === 1;
    const [properties] = await pool.execute(
      `SELECT listing.id, listing.title, listing.city, listing.status,
         listing.transaction_type transactionType, listing.booking_mode bookingMode,
         listing.agent_user_id assignedAgentId, propertyType.name propertyType
       FROM listings listing
       JOIN property_types propertyType ON propertyType.id=listing.property_type_id
       WHERE listing.business_id=? AND listing.deleted_at IS NULL
         AND (?=1 OR listing.agent_user_id=?)
       ORDER BY listing.updated_at DESC`,
      [businessId, canManageProperties ? 1 : 0, req.session.user.id],
    );
    const [members] = await pool.execute(
      `SELECT invitation.id, invitation.agent_user_id userId, invitation.status,
         invitation.organization_role organizationRole,
         invitation.can_manage_organization canManageOrganization,
         invitation.can_manage_properties canManageProperties,
         invitation.access_request_status accessRequestStatus,
         invitation.requested_organization_role requestedOrganizationRole,
         invitation.requested_can_manage_properties requestedCanManageProperties,
         invitation.access_requested_at accessRequestedAt,
         profile.first_name firstName, profile.last_name lastName,
         COALESCE(NULLIF(agentProfile.profile_image_url,''),profile.avatar_url) profileImageUrl
       FROM business_agent_invitations invitation
       LEFT JOIN user_profiles profile ON profile.user_id=invitation.agent_user_id
       LEFT JOIN agent_profiles agentProfile ON agentProfile.user_id=invitation.agent_user_id
       WHERE invitation.business_id=? AND (?=1 OR invitation.agent_user_id=?)
       ORDER BY invitation.status='accepted' DESC, profile.last_name, profile.first_name`,
      [businessId, canManageOrganization ? 1 : 0, req.session.user.id],
    );
    res.json({
      organization: {
        id: businessId,
        legalName: membership.legalName,
        publicDescription: membership.publicDescription,
        profileImageUrl: membership.profileImageUrl,
        countryCode: membership.countryCode,
        status: membership.organizationStatus,
        ownerId: Number(membership.ownerId),
        ownerName: [membership.ownerFirstName, membership.ownerLastName].filter(Boolean).join(' ') || 'Organization owner',
      },
      access: {
        invitationId: Number(membership.invitationId),
        organizationRole: membership.organizationRole,
        canManageOrganization,
        canManageProperties,
        accessRequestStatus: membership.accessRequestStatus || null,
        requestedOrganizationRole: membership.requestedOrganizationRole || null,
        requestedCanManageProperties: membership.requestedCanManageProperties === null
          || membership.requestedCanManageProperties === undefined
          ? null
          : membership.requestedCanManageProperties === true || membership.requestedCanManageProperties === 1,
        accessRequestedAt: membership.accessRequestedAt || null,
      },
      properties: properties.map(property => ({
        ...property,
        canManage: canManageProperties || Number(property.assignedAgentId) === Number(req.session.user.id),
      })),
      members: members.map(member => ({
        ...member,
        canManageOrganization: member.canManageOrganization === true || member.canManageOrganization === 1,
        canManageProperties: member.canManageProperties === true || member.canManageProperties === 1,
        requestedCanManageProperties: member.requestedCanManageProperties === null
          || member.requestedCanManageProperties === undefined
          ? null
          : member.requestedCanManageProperties === true || member.requestedCanManageProperties === 1,
        name: [member.firstName, member.lastName].filter(Boolean).join(' ') || 'Agent',
      })),
    });
  } catch (error) { next(error); }
});

app.post('/api/agent/organizations/:id/access-requests', requireAuth, requireRole('agent'), async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  const requestedRole = ['manager', 'agent'].includes(req.body.organizationRole)
    ? req.body.organizationRole
    : null;
  if (!businessId || !requestedRole || typeof req.body.canManageProperties !== 'boolean') {
    return res.status(400).json({ error: 'Choose a valid additional organization access request.' });
  }
  try {
    const [[membership]] = await pool.execute(
      `SELECT invitation.id, invitation.organization_role organizationRole,
         invitation.can_manage_properties canManageProperties,
         invitation.access_request_status accessRequestStatus,
         business.owner_user_id ownerId, business.legal_name legalName
       FROM business_agent_invitations invitation
       JOIN businesses business ON business.id=invitation.business_id
       WHERE invitation.business_id=? AND invitation.agent_user_id=?
         AND invitation.status='accepted' AND business.business_type='owner'`,
      [businessId, req.session.user.id],
    );
    if (!membership) return res.status(404).json({ error: 'Accepted organization not found.' });
    if (membership.accessRequestStatus === 'pending') {
      return res.status(409).json({ error: 'An organization access request is already pending.' });
    }
    const requestsManager = requestedRole === 'manager' && membership.organizationRole !== 'manager';
    const requestsPropertyControl = req.body.canManageProperties
      && membership.canManageProperties !== true && membership.canManageProperties !== 1;
    if (!requestsManager && !requestsPropertyControl) {
      return res.status(400).json({ error: 'Request access that is not already granted.' });
    }
    const roleToRequest = requestsManager ? 'manager' : membership.organizationRole;
    const propertiesToRequest = requestsPropertyControl
      || membership.canManageProperties === true || membership.canManageProperties === 1;
    const [update] = await pool.execute(
      `UPDATE business_agent_invitations SET
         access_request_status='pending', requested_organization_role=?,
         requested_can_manage_properties=?, access_requested_at=UTC_TIMESTAMP(),
         access_resolved_at=NULL, access_resolved_by_user_id=NULL
       WHERE id=? AND status='accepted'
         AND (access_request_status IS NULL OR access_request_status IN ('approved','declined'))`,
      [roleToRequest, propertiesToRequest, membership.id],
    );
    if (!update.affectedRows) {
      return res.status(409).json({ error: 'An organization access request is already pending.' });
    }
    await audit(req, 'agent_organization_access_requested', 'business_agent_invitation',
      membership.id, { businessId, requestedRole: roleToRequest, canManageProperties: propertiesToRequest });
    const [managers] = await pool.execute(
      `SELECT agent_user_id userId FROM business_agent_invitations
       WHERE business_id=? AND status='accepted' AND can_manage_organization=TRUE`,
      [businessId],
    );
    const notificationRecipients = new Set([
      Number(membership.ownerId),
      ...managers.map(manager => Number(manager.userId)),
    ]);
    for (const recipientId of notificationRecipients) {
      if (!recipientId) continue;
      void notifyUser(recipientId, {
        type: 'organization_access_request',
        title: 'Organization access requested',
        body: `${req.session.user.firstName || 'An agent'} requested additional access to ${membership.legalName}.`,
        data: { organizationId: businessId, invitationId: Number(membership.id), agentId: req.session.user.id },
      }).catch(error => console.error('Organization access-request notification failed:', error.message));
    }
    res.status(201).json({
      ok: true,
      accessRequestStatus: 'pending',
      requestedOrganizationRole: roleToRequest,
      requestedCanManageProperties: propertiesToRequest,
    });
  } catch (error) { next(error); }
});

app.post('/api/agent/organization-invitations/:id/decision', requireAuth, requireRole('agent'), async (req, res, next) => {
  const invitationId = positiveId(req.params.id);
  const status = ['accepted', 'declined'].includes(req.body.status) ? req.body.status : null;
  if (!invitationId || !status) return res.status(400).json({ error: 'Choose whether to accept or decline the organization invitation.' });
  try {
    const [result] = await pool.execute(
      `UPDATE business_agent_invitations SET status=?, responded_at=UTC_TIMESTAMP()
       WHERE id=? AND agent_user_id=? AND status='pending'`,
      [status, invitationId, req.session.user.id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Pending organization invitation not found.' });
    const outcomeTitle = status === 'accepted' ? 'Organization invitation accepted' : 'Organization invitation declined';
    const outcomeBody = status === 'accepted'
      ? 'You accepted the organization invitation. Your assigned organization access is now active.'
      : 'You declined the organization invitation.';
    try {
      await pool.execute(
        `UPDATE notifications SET type=?,title=?,body=?,read_at=COALESCE(read_at,UTC_TIMESTAMP())
         WHERE user_id=? AND type='organization_agent_invitation'
           AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.organizationInvitationId'))=?`,
        [`organization_agent_invitation_${status}_confirmed`, outcomeTitle, outcomeBody, req.session.user.id, String(invitationId)],
      );
    } catch (notificationError) {
      console.error('Organization invitation notification could not be updated:', notificationError.message);
    }
    const [[invitation]] = await pool.execute(
      `SELECT invitation.business_id businessId, invitation.invited_by_user_id inviterId,
         business.owner_user_id ownerId
       FROM business_agent_invitations invitation
       JOIN businesses business ON business.id=invitation.business_id
       WHERE invitation.id=?`,
      [invitationId]
    );
    await audit(req, `organization_agent_invitation_${status}`, 'business_agent_invitation', invitationId, invitation);
    const recipients = new Set([Number(invitation.ownerId), Number(invitation.inviterId)]);
    for (const recipientId of recipients) {
      if (!recipientId) continue;
      void notifyUser(recipientId, {
      type: `organization_agent_invitation_${status}`,
      title: status === 'accepted' ? 'Agent accepted organization invitation' : 'Agent declined organization invitation',
      body: `${req.session.user.firstName || 'An agent'} ${status} your organization invitation.`,
      data: { organizationInvitationId: invitationId, businessId: Number(invitation.businessId), agentId: req.session.user.id },
      }).catch(error => console.error('Organization invitation decision notification failed:', error.message));
    }
    void notifyUser(req.session.user.id, {
      type: `organization_agent_invitation_${status}_confirmed`,
      title: status === 'accepted' ? 'Organization invitation accepted' : 'Organization invitation declined',
      body: status === 'accepted'
        ? 'You now have access to your assigned organization listings and leads.'
        : 'You declined the organization invitation.',
      data: { organizationInvitationId: invitationId, businessId: Number(invitation.businessId) },
    }).catch(error => console.error('Organization invitation agent notification failed:', error.message));
    res.json({ ok: true, status, organizationId: Number(invitation.businessId) });
  } catch (error) { next(error); }
});

app.get('/api/organizations/:id', async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  if (!businessId) return res.status(404).json({ error: 'Organization not found.' });
  try {
    const [[organization]] = await pool.execute(
      `SELECT business.id, business.legal_name legalName, business.public_description publicDescription,
         business.profile_image_url profileImageUrl, business.country_code countryCode, business.owner_user_id ownerId,
         ownerProfile.first_name ownerFirstName, ownerProfile.last_name ownerLastName
       FROM businesses business JOIN user_profiles ownerProfile ON ownerProfile.user_id=business.owner_user_id
       WHERE business.id=? AND business.business_type='owner' AND business.status='verified'
         AND business.public_profile_enabled=TRUE`,
      [businessId]
    );
    if (!organization) return res.status(404).json({ error: 'Public organization not found.' });
    const [properties] = await pool.execute(
      `SELECT listing.id, listing.title, listing.slug, listing.city, listing.booking_mode bookingMode,
         listing.transaction_type transactionType, listing.nightly_price nightlyPrice,
         listing.monthly_price monthlyPrice, listing.yearly_price yearlyPrice,
         EXISTS(SELECT 1 FROM listing_featured_promotions featured
           WHERE featured.listing_id=listing.id AND featured.starts_at<=UTC_TIMESTAMP()
             AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
         listing.sale_price salePrice, listing.currency, propertyType.name propertyType
       FROM listings listing JOIN property_types propertyType ON propertyType.id=listing.property_type_id
       WHERE listing.business_id=? AND listing.status='published' AND listing.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('listing')}
       ORDER BY isFeatured DESC, listing.updated_at DESC`,
      [businessId]
    );
    const [agents] = await pool.execute(
      `SELECT u.id, profile.first_name firstName, profile.last_name lastName,
         profile.avatar_url avatarUrl, profile.city,
         'independent' source
       FROM business_agent_invitations invitation
       JOIN users u ON u.id=invitation.agent_user_id AND u.status='active'
       JOIN user_profiles profile ON profile.user_id=u.id
       WHERE invitation.business_id=? AND invitation.status='accepted'
       UNION ALL
       SELECT u.id, profile.first_name firstName, profile.last_name lastName,
         profile.avatar_url avatarUrl, profile.city, 'owner_created' source
       FROM agent_subaccounts subaccount
       JOIN users u ON u.id=subaccount.subagent_user_id AND u.status='active'
       JOIN user_profiles profile ON profile.user_id=u.id
       WHERE subaccount.business_id=? AND subaccount.status='active'
       ORDER BY lastName, firstName`,
      [businessId, businessId]
    );
    res.json({
      organization: {
        id: Number(organization.id),
        legalName: organization.legalName,
        publicDescription: organization.publicDescription || '',
        profileImageUrl: organization.profileImageUrl || null,
        countryCode: organization.countryCode,
        owner: {
          id: Number(organization.ownerId),
          firstName: organization.ownerFirstName || '',
          lastName: organization.ownerLastName || '',
        },
        properties,
        agents: agents.map((agent) => ({ ...agent, id: Number(agent.id) })),
      },
    });
  } catch (error) { next(error); }
});

app.get('/api/account/bookings', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT b.id, b.booking_code, b.booking_kind, b.appointment_at, b.check_in, b.check_out,
        b.rental_period, b.rental_periods, b.rental_rate, b.start_time, b.end_time, b.event_type,
        b.total_amount, b.currency, b.status, b.payment_status, b.created_at, l.id listing_id, l.title, l.slug,
        (SELECT p.provider_payment_id FROM payments p
          WHERE p.booking_id=b.id AND p.provider='selcom' AND p.status='pending'
          ORDER BY p.id DESC LIMIT 1) pending_payment_order_id,
        (SELECT p.payment_method FROM payments p
          WHERE p.booking_id=b.id AND p.provider='selcom' AND p.status='pending'
          ORDER BY p.id DESC LIMIT 1) pending_payment_method,
        (SELECT p.checkout_url FROM payments p
          WHERE p.booking_id=b.id AND p.provider='selcom' AND p.status='pending'
          ORDER BY p.id DESC LIMIT 1) pending_payment_checkout_url,
        b.host_user_id agent_id,
        lr.id listing_review_id,lr.status listing_review_status,
        lr.rating listing_review_rating,lr.comment listing_review_comment,
        ar.id agent_review_id,ar.status agent_review_status,
        ar.rating agent_review_rating,ar.comment agent_review_comment
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       LEFT JOIN reviews lr ON lr.booking_id=b.id AND lr.author_user_id=b.guest_user_id
       LEFT JOIN agent_reviews ar ON ar.booking_id=b.id AND ar.author_user_id=b.guest_user_id
       WHERE b.guest_user_id=? ORDER BY b.created_at DESC`,
      [req.session.user.id]
    );
    res.json({ bookings: rows, onlinePaymentAvailable: isSelcomConfigured() });
  } catch (error) { next(error); }
});

app.get('/api/bookings/:id', requireAuth, async (req, res, next) => {
  try {
    const [[booking]] = await pool.query(
      `SELECT b.id, b.booking_code bookingCode, b.booking_kind bookingKind, b.appointment_at appointmentAt,
        b.check_in checkIn, b.check_out checkOut, b.rental_period rentalPeriod,
        b.rental_periods rentalPeriods, b.rental_rate rentalRate, b.start_time startTime, b.end_time endTime,
        b.event_type eventType, b.guests, b.total_amount totalAmount, b.currency, b.status,
        b.payment_status paymentStatus,
        b.created_at createdAt, l.id listingId, l.title, l.city,
        IF(b.guest_user_id=? AND b.status NOT IN ("confirmed","completed"), NULL, l.address_line1) addressLine1,
        u.id tenantId, COALESCE(NULLIF(p.first_name,''), u.email, 'Guest') firstName,
        COALESCE(p.last_name,'') lastName, u.email, u.phone
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       JOIN users u ON u.id=b.guest_user_id LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE b.id=? AND (b.guest_user_id=? OR b.host_user_id=? OR l.agent_user_id=?)`,
      [req.session.user.id, req.params.id, req.session.user.id, req.session.user.id, agentOwnerId(req) || 0]
    );
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    res.json({ booking });
  } catch (error) { next(error); }
});

app.get('/api/account/summary', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const [[counts]] = await pool.query(
      'SELECT (SELECT COUNT(*) FROM bookings WHERE guest_user_id=? AND status IN ("pending","payment_pending","confirmed")) upcomingBookings, (SELECT COUNT(*) FROM saved_listings WHERE user_id=?) savedHomes, (SELECT COUNT(*) FROM search_alerts WHERE user_id=? AND is_active=TRUE) searchAlerts',
      [req.session.user.id, req.session.user.id, req.session.user.id]
    );
    res.json({ role: 'tenant', ...counts });
  } catch (error) { next(error); }
});

app.get('/api/subscription-plans', async (_req, res, next) => {
  try {
    res.json({ plans: await getPublicSubscriptionPlans(pool) });
  } catch (error) {
    next(error);
  }
});

app.get('/api/me/entitlements', requireAuth, async (req, res, next) => {
  try {
    res.json({ entitlements: await getEntitlements(pool, agentOwnerId(req)) });
  } catch (error) { next(error); }
});

app.get('/api/account/monetization-plans', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const catalog = await getSubscriptionCatalog(pool, req.session.user.id, 'tenants');
    res.json(catalog);
  } catch (error) { next(error); }
});

app.get('/api/account/subscriptions', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const catalog = await getSubscriptionCatalog(pool, req.session.user.id, 'tenants');
    res.json({
      audience: catalog.audience,
      currentSubscription: catalog.currentSubscription,
      subscriptions: catalog.subscriptions,
      checkoutAvailable: catalog.checkoutAvailable,
    });
  } catch (error) { next(error); }
});

app.post('/api/account/monetization-plans/:planKey/checkout', requireAuth, requireRole('tenant'), async (req, res, next) => {
  if (!isSelcomConfigured()) return res.status(503).json({ error: 'Online payments are not configured yet. Contact support for help.' });
  try {
    const checkout = await createSubscriptionCheckout({
      pool,
      userId: req.session.user.id,
      audience: 'tenants',
      planKey: String(req.params.planKey || ''),
      method: req.body.method,
    });
    res.status(checkout.status === 'pending' ? 201 : 200).json(checkout);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

app.get('/api/host/listings', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const audience = req.query.audience === undefined ? 'all' : String(req.query.audience);
    if (!['all', 'agents', 'owners'].includes(audience)) {
      return res.status(400).json({ error: 'Choose a valid inventory audience.' });
    }
    if (audience === 'owners'
      && (!req.session.user.roles.includes('property_owner') || req.session.user.isSubAgent)) {
      return res.status(403).json({ error: 'Owner inventory is only available to property owners.' });
    }
    if (audience === 'agents' && !req.session.user.roles.includes('agent')) {
      return res.status(403).json({ error: 'Agent inventory is only available to agent accounts.' });
    }

    let listingScope;
    let scopeParams;
    if (audience === 'owners') {
      listingScope = 'l.owner_user_id=?';
      scopeParams = [req.session.user.id];
    } else if (req.session.user.isSubAgent) {
      const [[subaccount]] = await pool.execute(
        `SELECT business_id businessId,status FROM agent_subaccounts
         WHERE subagent_user_id=? AND main_agent_user_id=?`,
        [req.session.user.id, req.session.user.mainAgentId],
      );
      if (!subaccount || subaccount.status !== 'active') {
        return res.status(403).json({ error: 'This sub-agent account is not active.' });
      }
      listingScope = `(l.owner_user_id=? OR l.agent_user_id=? OR l.managing_agent_id=?
        OR EXISTS (SELECT 1 FROM business_agent_invitations manager
          WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
            AND manager.status='accepted' AND manager.organization_role='manager'))
        AND l.business_id <=> ?`;
      scopeParams = [
        req.session.user.mainAgentId,
        req.session.user.mainAgentId,
        req.session.user.mainAgentId,
        req.session.user.mainAgentId,
        subaccount.businessId,
      ];
    } else {
      listingScope = `(l.owner_user_id=? OR l.agent_user_id=?
        OR (l.managing_agent_id=? AND EXISTS (
          SELECT 1 FROM listing_agent_invitations access
          WHERE access.listing_id=l.id AND access.owner_user_id=l.owner_user_id
            AND access.agent_user_id=l.managing_agent_id AND access.status='accepted'))
        OR EXISTS (SELECT 1 FROM business_agent_invitations manager
          WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
            AND manager.status='accepted' AND manager.organization_role='manager'))
        AND (l.business_id IS NULL OR l.owner_user_id=? OR l.managing_agent_id=?
          OR EXISTS (SELECT 1 FROM business_agent_invitations active_team
            WHERE active_team.business_id=l.business_id AND active_team.agent_user_id=?
              AND active_team.status='accepted'
              AND (active_team.organization_role='manager' OR l.agent_user_id=?)))`;
      scopeParams = [
        agentOwnerId(req),
        agentOwnerId(req),
        agentOwnerId(req),
        req.session.user.id,
        agentOwnerId(req),
        agentOwnerId(req),
        req.session.user.id,
        req.session.user.id,
      ];
    }
    const [rows] = await pool.execute(
      `SELECT l.id, l.title, l.slug, l.status, l.rental_mode, l.transaction_type, l.currency,
              l.sale_price, l.nightly_price, l.monthly_price, l.yearly_price, l.average_rating,
              l.review_count, l.updated_at, l.description, l.address_line1, l.neighborhood,
              l.district, l.ward, l.city, l.region, l.property_size, l.furnished, l.latitude, l.longitude,
              l.business_id business_id,
              COALESCE(l.managing_agent_id,l.agent_user_id) assigned_agent_id,
              NULLIF(CONCAT_WS(' ', NULLIF(assignedProfile.first_name,''), NULLIF(assignedProfile.last_name,'')), '') assigned_agent_name,
              (SELECT invitation.status FROM listing_agent_invitations invitation
               WHERE invitation.listing_id=l.id AND invitation.owner_user_id=l.owner_user_id
                 AND invitation.status IN ('pending','accepted')
               ORDER BY invitation.invited_at DESC LIMIT 1) agent_invitation_status,
              CASE
                WHEN l.status='archived' OR l.deleted_at IS NOT NULL THEN 'archived'
                WHEN l.status='unpublished' THEN 'unavailable'
                WHEN l.status='published' AND EXISTS (
                  SELECT 1 FROM bookings current_booking
                  WHERE current_booking.listing_id=l.id AND current_booking.status='confirmed'
                    AND current_booking.booking_kind IN ('stay','rental','venue')
                    AND current_booking.check_in<=UTC_DATE() AND current_booking.check_out>UTC_DATE()
                ) THEN 'booked'
                ELSE l.status
              END inventory_status,
              COALESCE((SELECT GROUP_CONCAT(la.name ORDER BY la.name SEPARATOR ',')
                FROM listing_amenity_map lam JOIN listing_amenities la ON la.id=lam.amenity_id
                WHERE lam.listing_id=l.id), '') amenities,
              l.plot_size, l.plot_size_unit, l.land_use, l.title_status, l.floor_area,
              l.commercial_use, l.category_details, l.advertising_authorization,
              l.authorization_notes, l.authorization_attested_at, l.bedrooms, l.beds, l.bathrooms, l.max_guests,
              l.structure_type, l.privacy_type, l.booking_mode, pt.name property_type,
              CASE WHEN v.verification_status='verified' AND v.expires_at<CURRENT_DATE() THEN 'expired'
                   ELSE COALESCE(v.verification_status, 'unverified') END property_verification_status
       FROM listings l
       JOIN property_types pt ON pt.id=l.property_type_id
       LEFT JOIN user_profiles assignedProfile
         ON assignedProfile.user_id=COALESCE(l.managing_agent_id,l.agent_user_id)
       LEFT JOIN listing_verifications v ON v.listing_id=l.id
       WHERE ${listingScope}
       ORDER BY l.updated_at DESC, l.id DESC`,
      scopeParams,
    );
    res.json({ listings: rows });
  } catch (error) { next(error); }
});

app.patch('/api/agent/listings/:id', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Choose a valid listing and provide its updated details' });
    }
    await connection.beginTransaction();
    const [[listing]] = await connection.execute(
      `SELECT l.*, pt.name propertyType, groupType.name propertyGroupType
       FROM listings l
       JOIN property_types pt ON pt.id=l.property_type_id
       LEFT JOIN property_groups pg ON pg.id=l.property_group_id
       LEFT JOIN property_types groupType ON groupType.id=pg.property_type_id
       WHERE l.id=? AND (l.owner_user_id=? OR l.agent_user_id=? OR l.managing_agent_id=?
         OR EXISTS (SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager'))
       FOR UPDATE`,
      [listingId, agentOwnerId(req), agentOwnerId(req), agentOwnerId(req), req.session.user.id]
    );
    if (!listing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Listing not found' });
    }
    if (listing.status === 'archived' || listing.deleted_at) {
      await connection.rollback();
      return res.status(409).json({ error: 'Archived listings cannot be edited' });
    }
    const input = req.body;
    const value = (key, current) => Object.hasOwn(input, key) ? input[key] : current;
    const title = String(value('title', listing.title) || '').trim().slice(0, 180);
    const description = String(value('description', listing.description) || '').trim().slice(0, 8000);
    const city = String(value('city', listing.city) || '').trim().slice(0, 100);
    const addressLine1 = String(value('addressLine1', listing.address_line1) || '').trim().slice(0, 190);
    const propertyType = String(value('propertyType', listing.propertyType) || '').trim().toLowerCase();
    const categoryChanged = propertyType !== listing.propertyType;
    const categoryValue = (key, current) => Object.hasOwn(input, key)
      ? input[key]
      : categoryChanged ? null : current;
    const structureTypeInput = Object.hasOwn(input, 'structureType')
      ? input.structureType
      : categoryChanged ? null : listing.structure_type;
    const structureType = String(structureTypeInput || '').trim() || null;
    const rentalMode = value('rentalMode', listing.rental_mode);
    const transactionType = value('transactionType', listing.transaction_type);
    const journey = validateListingJourney({
      transactionType,
      propertyType,
      structureType,
      rentalMode,
      salePrice: value('salePrice', listing.sale_price),
      nightlyPrice: value('nightlyPrice', listing.nightly_price),
      monthlyPrice: value('monthlyPrice', listing.monthly_price),
      yearlyPrice: value('yearlyPrice', listing.yearly_price),
      plotSize: categoryValue('plotSize', listing.plot_size),
      plotSizeUnit: categoryValue('plotSizeUnit', listing.plot_size_unit),
      landUse: categoryValue('landUse', listing.land_use),
      titleStatus: categoryValue('titleStatus', listing.title_status),
      floorArea: categoryValue('floorArea', listing.floor_area),
      commercialUse: categoryValue('commercialUse', listing.commercial_use)
    });
    const occupancy = validateListingOccupancy({
      bedrooms: value('bedrooms', listing.bedrooms),
      beds: value('beds', listing.beds),
      bathrooms: value('bathrooms', listing.bathrooms),
      maxGuests: value('maxGuests', listing.max_guests)
    });
    const categoryDetailsInput = Object.hasOwn(input, 'categoryDetails')
      ? input.categoryDetails
      : categoryChanged ? {} : listing.category_details;
    const categoryDetails = normalizeListingCategoryDetails(categoryDetailsInput);
    const isVenue = journey.propertyType === 'venue';
    const venueType = isVenue
      ? String(categoryDetails.value?.venueType || '').trim().slice(0, 100) || null
      : null;
    const seatedCapacity = isVenue
      ? Number(categoryDetails.value?.seatedCapacity || 0) || null
      : null;
    const standingCapacity = isVenue
      ? Number(categoryDetails.value?.standingCapacity || 0) || null
      : null;
    const venueRoomCount = isVenue
      ? Number(categoryDetails.value?.venueRoomCount || 0) || null
      : null;
    const venueDetails = isVenue ? { type: venueType, rooms: venueRoomCount } : null;
    const venueRules = isVenue ? {
      minimumHours: Number(categoryDetails.value?.minimumHours || 0),
      bufferMinutes: Math.round(Number(categoryDetails.value?.bufferHours || 0) * 60),
      allowedEventTypes: categoryDetails.value?.allowedEventTypes || '',
      noiseCutoff: categoryDetails.value?.noiseCutoff || '',
      alcoholAllowed: categoryDetails.value?.alcoholAllowed || '',
      outsideCateringAllowed: categoryDetails.value?.outsideCateringAllowed || ''
    } : null;
    const venuePricing = isVenue ? {
      model: categoryDetails.value?.pricingModel || 'hourly',
      basePrice: Number(categoryDetails.value?.basePrice || 0),
      addons: []
    } : null;
    const bookingMode = 'request';
    let venueAvailability = null;
    if (isVenue && categoryDetails.value?.openingHours) {
      try {
        venueAvailability = JSON.parse(categoryDetails.value.openingHours);
        if (!venueAvailability || typeof venueAvailability !== 'object' || Array.isArray(venueAvailability)) {
          throw new Error('Opening hours must be an object');
        }
      } catch {
        await connection.rollback();
        return res.status(400).json({ error: 'Provide opening hours as valid JSON keyed by weekday.' });
      }
    }
    const hasAuthorizationInput = ['advertisingAuthorization', 'authorizationNotes', 'authorizationAttested']
      .some(key => Object.hasOwn(input, key));
    const authorization = hasAuthorizationInput
      ? validateAdvertisingAuthorization({
        authorization: value('advertisingAuthorization', listing.advertising_authorization),
        notes: value('authorizationNotes', listing.authorization_notes),
        attested: value('authorizationAttested', false)
      })
      : { value: { authorization: listing.advertising_authorization, notes: listing.authorization_notes } };
    if (!title || !description || !city || !addressLine1) {
      await connection.rollback();
      return res.status(400).json({ error: 'Title, description, address, and city are required' });
    }
    if (journey.error) {
      await connection.rollback();
      return res.status(400).json({ error: journey.error });
    }
    if (listing.property_group_id && journey.propertyType !== listing.propertyGroupType) {
      await connection.rollback();
      return res.status(400).json({ error: 'A property unit must keep the same category as its named property.' });
    }
    if (occupancy.error) {
      await connection.rollback();
      return res.status(400).json({ error: occupancy.error });
    }
    if (categoryDetails.error || authorization.error) {
      await connection.rollback();
      return res.status(400).json({ error: categoryDetails.error || authorization.error });
    }
    if (isVenue) {
      const { maxGuests: guestCapacity } = occupancy.value;
      if (!venueType || (!seatedCapacity && !standingCapacity)) {
        await connection.rollback();
        return res.status(400).json({ error: 'Venue listings require a venue type and seated or standing capacity' });
      }
      if (!Number.isSafeInteger(seatedCapacity || 0) || !Number.isSafeInteger(standingCapacity || 0)
        || Math.max(seatedCapacity || 0, standingCapacity || 0) > guestCapacity) {
        await connection.rollback();
        return res.status(400).json({ error: 'Set valid venue capacities and a maximum guest count at least as large as the venue capacity' });
      }
      if (!Number.isFinite(venuePricing.basePrice) || venuePricing.basePrice <= 0
        || !['hourly', 'daily', 'half_day', 'full_day'].includes(venuePricing.model)) {
        await connection.rollback();
        return res.status(400).json({ error: 'Venue listings require a positive base price and a supported pricing model' });
      }
      if (venuePricing.model === 'daily') venuePricing.model = 'full_day';
    }
    const neighborhood = String(value('neighborhood', listing.neighborhood) || '').trim().slice(0, 120) || null;
    const district = String(value('district', listing.district) || '').trim().slice(0, 100) || null;
    const ward = String(value('ward', listing.ward) || '').trim().slice(0, 100) || null;
    const region = String(value('region', listing.region) || '').trim().slice(0, 100) || null;
    const propertySizeInput = categoryValue('propertySize', listing.property_size);
    const propertySize = propertySizeInput === '' || propertySizeInput == null ? null : Number(propertySizeInput);
    const furnished = String(categoryValue('furnished', listing.furnished) || '').trim() || null;
    if (propertySize !== null && (!Number.isFinite(propertySize) || propertySize <= 0)) {
      await connection.rollback();
      return res.status(400).json({ error: 'Enter a valid property size in square metres' });
    }
    if (furnished && !['furnished', 'unfurnished', 'partially_furnished'].includes(furnished)) {
      await connection.rollback();
      return res.status(400).json({ error: 'Choose a valid furnishing option' });
    }
    if (['land', 'commercial'].includes(journey.propertyType) && (propertySize !== null || furnished)) {
      await connection.rollback();
      return res.status(400).json({ error: 'Use the category-specific land or commercial area fields for this property' });
    }
    const [[type]] = await connection.execute('SELECT id FROM property_types WHERE name=?', [journey.propertyType]);
    if (!type) {
      await connection.rollback();
      return res.status(400).json({ error: 'Choose a valid property category' });
    }
    const coordinates = validateOptionalListingCoordinates(
      value('latitude', listing.latitude),
      value('longitude', listing.longitude)
    );
    if (coordinates.error) {
      await connection.rollback();
      return res.status(400).json({ error: coordinates.error });
    }
    const latitude = coordinates.value.latitude;
    const longitude = coordinates.value.longitude;
    const { bedrooms, beds, bathrooms, maxGuests } = occupancy.value;
    const privacyType = value('privacyType', listing.privacy_type) || null;
    if (privacyType && !['entire_place', 'private_room', 'shared_room'].includes(privacyType)) {
      await connection.rollback();
      return res.status(400).json({ error: 'Choose a valid privacy type' });
    }
    const propertyLocationChanged = addressLine1 !== listing.address_line1
      || city !== listing.city
      || region !== listing.region
      || district !== listing.district
      || ward !== listing.ward
      || neighborhood !== (listing.neighborhood || null)
      || Number(latitude) !== Number(listing.latitude)
      || Number(longitude) !== Number(listing.longitude)
      || categoryChanged;
    const nextListingStatus = ['published', 'rejected', 'unpublished'].includes(listing.status)
      ? 'pending_review'
      : listing.status;
    await connection.execute(
      `UPDATE listings SET property_type_id=?, structure_type=?, privacy_type=?, title=?, description=?,
       transaction_type=?, rental_mode=?, sale_price=?, nightly_price=?, monthly_price=?, yearly_price=?,
       plot_size=?, plot_size_unit=?, land_use=?, title_status=?, floor_area=?, commercial_use=?,
       category_details=?, booking_mode=?, venue_type=?, seated_capacity=?, standing_capacity=?,
       venue_room_count=?, venue_details=?, venue_rules=?, venue_pricing=?, venue_availability=?,
       advertising_authorization=?, authorization_notes=?,
       authorization_attested_at=IF(?, UTC_TIMESTAMP(), authorization_attested_at),
       bedrooms=?, beds=?, bathrooms=?, max_guests=?, address_line1=?, neighborhood=?, district=?, ward=?,
       city=?, region=?, property_size=?, furnished=?, latitude=?, longitude=?,
       approximate_latitude=?, approximate_longitude=?,
       status=?
       WHERE id=?`,
      [
        type.id, structureType, privacyType, title, description,
        journey.transactionType, journey.rentalMode, journey.prices.salePrice, journey.prices.nightlyPrice,
        journey.prices.monthlyPrice, journey.prices.yearlyPrice, journey.plotSize, journey.plotSizeUnit,
        journey.landUse, journey.titleStatus, journey.floorArea, journey.commercialUse,
        JSON.stringify(categoryDetails.value), bookingMode, venueType, seatedCapacity, standingCapacity,
        venueRoomCount, venueDetails ? JSON.stringify(venueDetails) : null,
        venueRules ? JSON.stringify(venueRules) : null,
        venuePricing ? JSON.stringify(venuePricing) : null,
        venueAvailability ? JSON.stringify(venueAvailability) : null,
        authorization.value.authorization, authorization.value.notes,
        hasAuthorizationInput,
        bedrooms, beds, bathrooms, maxGuests,
        addressLine1, neighborhood, district, ward, city, region, propertySize, furnished, latitude, longitude,
        latitude, longitude,
        nextListingStatus, listingId
      ]
    );
    if (Object.hasOwn(input, 'amenities')) {
      const amenities = (Array.isArray(input.amenities)
        ? input.amenities
        : String(input.amenities || '').split(','))
        .map(value => String(value || '').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 20);
      await connection.execute('DELETE FROM listing_amenity_map WHERE listing_id=?', [listingId]);
      for (const name of new Set(amenities)) {
        const [amenityResult] = await connection.execute(
          'INSERT INTO listing_amenities (name) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
          [name]
        );
        const amenityId = amenityResult.insertId;
        if (amenityId) {
          await connection.execute(
            'INSERT IGNORE INTO listing_amenity_map (listing_id, amenity_id) VALUES (?, ?)',
            [listingId, amenityId]
          );
        }
      }
    }
    if (propertyLocationChanged) {
      const [[verification]] = await connection.execute(
        'SELECT verification_status, identity_status FROM listing_verifications WHERE listing_id=? FOR UPDATE',
        [listingId]
      );
      const reset = resetPropertyLocationChecks(verification || {});
      if (verification) {
        await connection.execute(
          `UPDATE listing_verifications SET verification_status=?, location_status='not_reviewed',
           authority_status='not_reviewed', documents_status='not_reviewed',
           submitted_at=UTC_TIMESTAMP(), verified_at=NULL, reviewed_by=NULL, rejection_reason=NULL
           WHERE listing_id=?`,
          [reset.status, listingId]
        );
      } else {
        await connection.execute(
          `INSERT INTO listing_verifications (listing_id, verification_status, identity_status, submitted_at)
           VALUES (?, ?, ?, UTC_TIMESTAMP())`,
          [listingId, reset.status, reset.checks.identity_status]
        );
      }
      await connection.execute(
        `INSERT INTO listing_verification_events
         (listing_id, actor_user_id, actor_label, check_name, previous_status, new_status, reason)
         VALUES (?, ?, ?, 'listing', ?, ?, 'Property location or category changed; affected checks require review again')`,
        [
          listingId,
          req.session.user.id,
          `${req.session.user.firstName || ''} ${req.session.user.lastName || ''}`.trim() || 'Makazi Go agent',
          verification?.verification_status || null,
          reset.status
        ]
      );
    }
    await connection.commit();
    await audit(req, 'agent_listing_updated', 'listing', listingId, { propertyLocationChanged });
    res.json({ ok: true, status: nextListingStatus });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.delete('/api/agent/listings/:id', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const [result] = await pool.execute(
      `UPDATE listings SET status='archived', deleted_at=UTC_TIMESTAMP()
       WHERE id=? AND (owner_user_id=? OR agent_user_id=? OR managing_agent_id=?
         OR EXISTS (SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=listings.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager'))
         AND status!='archived' AND deleted_at IS NULL`,
      [listingId, agentOwnerId(req), agentOwnerId(req), agentOwnerId(req), req.session.user.id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Listing not found or already archived' });
    await audit(req, 'agent_listing_archived', 'listing', listingId);
    res.json({ ok: true, status: 'archived' });
  } catch (error) { next(error); }
});

app.patch('/api/agent/listings/:id/availability', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  const listingId = positiveId(req.params.id);
  if (!listingId || typeof req.body?.available !== 'boolean') {
    return res.status(400).json({ error: 'Choose a valid property and availability setting.' });
  }
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[listing]] = await connection.execute(
      `SELECT l.id,l.owner_user_id ownerId,l.business_id businessId,l.status,l.deleted_at
       FROM listings l
       WHERE l.id=? AND (l.owner_user_id=? OR l.agent_user_id=? OR l.managing_agent_id=?
         OR EXISTS (SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager'))
       FOR UPDATE`,
      [listingId, agentOwnerId(req), agentOwnerId(req), agentOwnerId(req), req.session.user.id],
    );
    if (!listing) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Property not found or you do not have access to manage it.' });
    }
    if (listing.status === 'archived' || listing.deleted_at) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({ error: 'Archived properties cannot change availability.' });
    }

    let status;
    if (req.body.available === false && listing.status === 'published') {
      status = 'unpublished';
    } else if (req.body.available === true && listing.status === 'unpublished') {
      status = 'pending_review';
    } else {
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({ error: 'Only published or unavailable properties can change availability.' });
    }

    await connection.execute('UPDATE listings SET status=? WHERE id=?', [status, listingId]);
    await audit(req, `listing_availability_${status}`, 'listing', listingId, {}, connection);
    await connection.commit();
    transactionStarted = false;
    void notifyUser(listing.ownerId, {
      type: status === 'unpublished' ? 'listing_unpublished' : 'listing_pending_review',
      title: status === 'unpublished' ? 'Property marked unavailable' : 'Property submitted for review',
      body: status === 'unpublished'
        ? 'The property is no longer available for new requests.'
        : 'The property will become available again after review.',
      data: { listingId, status },
    }).catch(error => console.error('Listing availability notification failed:', error.message));
    res.json({ ok: true, status });
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally { connection.release(); }
});

app.get('/api/agent/listings/:id/blocked-dates', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid property.' });
    const [rows] = await pool.execute(
      `SELECT id,available_from availableFrom,available_to availableTo,note
       FROM listing_availability WHERE listing_id=? AND status='blocked'
       ORDER BY available_from,id`,
      [listingId]
    );
    res.json({ blockedDates: rows.map(row => ({
      id: Number(row.id),
      availableFrom: row.availableFrom instanceof Date ? row.availableFrom.toISOString().slice(0, 10) : String(row.availableFrom).slice(0, 10),
      availableTo: row.availableTo instanceof Date ? row.availableTo.toISOString().slice(0, 10) : String(row.availableTo).slice(0, 10),
      note: row.note || null
    })) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/agent/listings/:id/blocked-dates', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  const connection = await pool.getConnection();
  let transactionOpen = false;
  try {
    const listingId = positiveId(req.params.id);
    const availableFrom = String(req.body?.availableFrom || '');
    const availableTo = String(req.body?.availableTo || '');
    const note = String(req.body?.note || '').trim().slice(0, 255) || null;
    if (!listingId || !isValidDate(availableFrom) || !isValidDate(availableTo)
      || availableTo <= availableFrom || availableFrom < new Date().toISOString().slice(0, 10)) {
      return res.status(400).json({ error: 'Choose a future date range with an end date after the start date.' });
    }
    await connection.beginTransaction();
    transactionOpen = true;
    const [[listing]] = await connection.execute(
      `SELECT id FROM listings WHERE id=? AND deleted_at IS NULL
       AND status IN ('published','unpublished') FOR UPDATE`,
      [listingId]
    );
    if (!listing) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(404).json({ error: 'Published or unavailable property not found.' });
    }
    const [conflicts] = await connection.execute(
      `SELECT id FROM bookings
       WHERE listing_id=? AND booking_kind IN ('stay','rental','venue')
         AND status IN ('pending','payment_pending','confirmed')
         AND ((booking_kind='venue' AND check_in>=? AND check_in<?)
           OR (booking_kind IN ('stay','rental') AND check_in<? AND check_out>?))
       LIMIT 1 FOR UPDATE`,
      [listingId, availableFrom, availableTo, availableTo, availableFrom]
    );
    if (conflicts.length) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(409).json({ error: 'The selected range overlaps an active booking.' });
    }
    const [result] = await connection.execute(
      `INSERT INTO listing_availability (listing_id,available_from,available_to,status,note)
       VALUES (?,?,?,'blocked',?)`,
      [listingId, availableFrom, availableTo, note]
    );
    await audit(req, 'listing_dates_blocked', 'listing', listingId, {
      availabilityId: Number(result.insertId),
      availableFrom,
      availableTo
    }, connection);
    await connection.commit();
    transactionOpen = false;
    res.status(201).json({
      blockedDate: { id: Number(result.insertId), availableFrom, availableTo, note }
    });
  } catch (error) {
    if (transactionOpen) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.delete('/api/agent/listings/:id/blocked-dates/:availabilityId', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    const availabilityId = positiveId(req.params.availabilityId);
    if (!listingId || !availabilityId) return res.status(400).json({ error: 'Choose a valid property and date range.' });
    const [result] = await pool.execute(
      `DELETE FROM listing_availability WHERE id=? AND listing_id=? AND status='blocked'`,
      [availabilityId, listingId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Blocked date range not found.' });
    await audit(req, 'listing_dates_unblocked', 'listing', listingId, { availabilityId });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get('/api/agent/summary', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const ownerId = agentOwnerId(req);
    const [[counts]] = await pool.query(
      'SELECT (SELECT COUNT(*) FROM listings WHERE agent_user_id=? AND deleted_at IS NULL) assignedListings, (SELECT COUNT(*) FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE l.agent_user_id=? AND b.status="pending") pendingBookings, (SELECT COUNT(*) FROM identity_verifications WHERE user_id=? AND status="pending") verificationStatus',
      [ownerId, ownerId, ownerId]
    );
    res.json({ role: 'agent', ...counts });
  } catch (error) { next(error); }
});

app.post('/api/presence/ping', requireAuth, async (req, res, next) => {
  try {
    await pool.execute('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?', [req.session.user.id]);
    res.json({ online: true, at: new Date().toISOString() });
  } catch (error) { next(error); }
});

app.get('/api/agent/attention', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const ownerId = agentOwnerId(req);
    const [[counts]] = await pool.query(
      `SELECT
        (SELECT COUNT(*) FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE l.agent_user_id=? AND b.status='pending') pendingBookings,
        (SELECT COUNT(*) FROM listings WHERE agent_user_id=? AND status IN ('pending_review','rejected')) listingActions,
        (SELECT COUNT(*) FROM identity_verifications WHERE user_id=? AND status='pending') pendingVerification,
        (SELECT COUNT(*) FROM notifications WHERE user_id=? AND read_at IS NULL AND created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY) unreadNotifications,
        (SELECT COUNT(*) FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE l.agent_user_id=? AND b.status='pending' AND b.created_at < UTC_TIMESTAMP() - INTERVAL 24 HOUR) staleBookings`,
      [ownerId, ownerId, ownerId, req.session.user.id, ownerId]
    );
    if (Number(counts.staleBookings) > 0) {
      const [[recent]] = await pool.query(
        'SELECT id FROM notifications WHERE user_id=? AND type="response_time_nudge" AND created_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR LIMIT 1',
        [req.session.user.id]
      );
      if (!recent) {
        await notifyUser(req.session.user.id, {
          type: 'response_time_nudge',
          title: 'A few booking requests need attention',
          body: `${counts.staleBookings} booking request(s) have been waiting for more than 24 hours. A quick response helps guests plan confidently.`,
          data: { staleBookings: Number(counts.staleBookings) }
        });
      }
    }
    res.json({ attention: { ...counts, staleBookings: Number(counts.staleBookings) } });
  } catch (error) { next(error); }
});

app.get('/api/marketplace/live', async (req, res, next) => {
  try {
    const [listings] = await pool.query(
      `SELECT l.id, l.title, l.city, l.currency, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice,
        l.average_rating rating, l.review_count reviewCount, l.updated_at updatedAt,
        p.first_name firstName, p.last_name lastName, ap.profile_image_url profileImageUrl,
        (u.last_login_at >= UTC_TIMESTAMP() - INTERVAL 15 MINUTE) online,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') coverUrl
       FROM listings l
       JOIN users u ON u.id=l.agent_user_id
       JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       WHERE l.status='published' AND l.deleted_at IS NULL AND u.status='active'
       ORDER BY (COALESCE(l.average_rating,0) * 2 + LOG10(1 + l.review_count) +
         LOG10(1 + (SELECT COUNT(*) FROM listing_views lv WHERE lv.listing_id=l.id))) DESC, l.updated_at DESC
       LIMIT 12`
    );
    res.json({ listings, generatedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});

app.get('/api/agent/settings', requireAuth, requireAgentAccess('team.manage'), async (req, res, next) => {
  try {
    const ownerId = req.session.user.isSubAgent ? req.session.user.mainAgentId : req.session.user.id;
    const [[owner]] = await pool.query('SELECT user_id id, first_name firstName, last_name lastName FROM user_profiles WHERE user_id=?', [ownerId]);
    const [subagents] = await pool.query(
      `SELECT sa.id, sa.subagent_user_id userId, sa.label, sa.status, u.email, u.phone,
        p.first_name firstName, p.last_name lastName, p.avatar_url avatarUrl,
        GROUP_CONCAT(ap.permission_key ORDER BY ap.permission_key) permissions
       FROM agent_subaccounts sa JOIN users u ON u.id=sa.subagent_user_id
       JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_subaccount_permissions ap ON ap.subaccount_id=sa.id
       WHERE sa.main_agent_user_id=? GROUP BY sa.id, sa.subagent_user_id, sa.label, sa.status, u.email, u.phone, p.first_name, p.last_name, p.avatar_url
       ORDER BY sa.created_at DESC`,
      [ownerId]
    );
    res.json({ owner, currentUser: req.session.user, permissions: SUB_AGENT_PERMISSIONS, subagents: subagents.map(agent => ({ ...agent, permissions: agent.permissions ? agent.permissions.split(',') : [] })) });
  } catch (error) { next(error); }
});

app.post('/api/agent/subagents', requireAuth, requireAgentAccess('team.manage'), upload.single('profilePic'), async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    if (req.session.user.isSubAgent) return res.status(403).json({ error: 'Only the main agent account can create sub-agents' });
    const requestedBusinessId = req.body.businessId ? positiveId(req.body.businessId) : null;
    if (req.body.businessId && !requestedBusinessId) return res.status(400).json({ error: 'Choose a valid owner organization.' });
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const location = String(req.body.location || '').trim().slice(0, 100);
    const firstName = String(req.body.firstName || '').trim();
    const lastName = String(req.body.lastName || '').trim();
    const label = String(req.body.label || '').trim().slice(0, 120);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    let permissions;
    try { permissions = JSON.parse(String(req.body.permissions || '[]')); } catch { return res.status(400).json({ error: 'Permissions must be a valid list' }); }
    const allowed = new Set(SUB_AGENT_PERMISSIONS.map(item => item.key));
    permissions = [...new Set(permissions)].filter(permission => allowed.has(permission));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) return res.status(400).json({ error: 'Enter a valid email and a 12-character password' });
    if (!firstName || !lastName || !label) return res.status(400).json({ error: 'Name and account label are required' });
    if (!permissions.length) return res.status(400).json({ error: 'Choose at least one action before creating this sub-agent' });
    await connection.beginTransaction();
    const principalId = agentOwnerId(req);
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [principalId]);
    const audience = await getPlanAudience(connection, principalId);
    if (!audience) {
      await connection.rollback();
      return res.status(403).json({ error: 'An owner or agent plan is required to manage staff accounts.' });
    }
    const entitlements = await getEntitlements(connection, principalId, audience);
    const [[managedBusiness]] = audience === 'owners'
      ? await connection.execute(
        `SELECT id FROM businesses WHERE owner_user_id=? AND business_type='owner'
         ${requestedBusinessId ? 'AND id=?' : 'ORDER BY updated_at DESC, id DESC LIMIT 1'}
         FOR UPDATE`,
        requestedBusinessId ? [principalId, requestedBusinessId] : [principalId],
      )
      : [[]];
    if (requestedBusinessId && !managedBusiness) {
      await connection.rollback();
      return res.status(404).json({ error: 'Organization not found.' });
    }
    if (audience === 'owners') {
      await assertPlanLimit(
        connection,
        entitlements,
        'max_agents_across_organizations',
        entitlements.usage.agents,
      );
    } else {
      await assertPlanLimit(
        connection,
        entitlements,
        'max_staff_accounts',
        entitlements.usage.staff,
      );
    }
    const [result] = await connection.execute('INSERT INTO users (email, phone, password_hash, status) VALUES (?, ?, ?, "pending")', [email, phone || null, await bcrypt.hash(password, 12)]);
    await connection.execute('INSERT INTO user_profiles (user_id, first_name, last_name, city, avatar_url) VALUES (?, ?, ?, ?, ?)', [result.insertId, firstName, lastName, location || null, req.file ? (await storeUserProfileImage(req.file, result.insertId)).url : DEFAULT_PROFILE_AVATAR]);
    await connection.execute('INSERT INTO agent_profiles (user_id, bio) VALUES (?, ?)', [result.insertId, `Sub-agent for ${req.session.user.firstName || 'Makazi Go agent'}`]);
    await connection.execute('INSERT INTO user_roles (user_id, role_id, assigned_by) SELECT ?, id, ? FROM roles WHERE name="agent"', [result.insertId, req.session.user.id]);
    const [account] = await connection.execute(
      'INSERT INTO agent_subaccounts (main_agent_user_id, subagent_user_id, label, business_id, status) VALUES (?, ?, ?, ?, "pending")',
      [principalId, result.insertId, label, managedBusiness?.id || null]
    );
    for (const permission of permissions) await connection.execute('INSERT INTO agent_subaccount_permissions (subaccount_id, permission_key) VALUES (?, ?)', [account.insertId, permission]);
    await connection.commit();
    await audit(req, 'subagent_created', 'agent_subaccount', account.insertId, { permissions });
    const permissionLabels = SUB_AGENT_PERMISSIONS
      .filter(item => permissions.includes(item.key))
      .map(item => item.label);
    const notificationData = {
      subagentId: account.insertId,
      userId: result.insertId,
      label,
      email,
      permissions
    };
    void notifyUser(req.session.user.id, {
      type: 'subagent_created',
      title: `${label} is pending founder approval`,
      body: `${firstName} ${lastName} has been added to your team. Founder approval is required before they can sign in.`,
      data: notificationData
    }).catch(error => console.error('Main agent sub-agent notification failed:', error.message));
    void notifyAdministrators({
      type: 'subagent_registration_pending',
      title: 'New sub-agent registration needs review',
      body: `${firstName} ${lastName} (${email}) was added by ${req.session.user.firstName || 'a team manager'} and is awaiting founder approval.`,
      data: { ...notificationData, mainAgentId: req.session.user.id }
    }).catch(error => console.error('Sub-agent registration notification failed:', error.message));
    void notifyUser(result.insertId, {
      type: 'subagent_pending',
      title: `Your ${label} account is pending approval`,
      body: `Your Makazi Go team account was created by your property manager. You can sign in after founder approval.`,
      data: { ...notificationData, mainAgentId: req.session.user.id }
    }).catch(error => console.error('Sub-agent welcome notification failed:', error.message));
    res.status(201).json({
      id: result.insertId,
      subaccountId: account.insertId,
      label,
      email,
      permissions,
      permissionLabels,
      pendingApproval: true,
      message: `${firstName} ${lastName} was added and is pending founder approval.`
    });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That email or phone is already in use' });
    next(error);
  } finally { connection.release(); }
});

app.patch('/api/agent/subagents/:id', requireAuth, requireAgentAccess('team.manage'), async (req, res, next) => {
  try {
    if (req.session.user.isSubAgent) return res.status(403).json({ error: 'Only the main agent account can manage sub-agents' });
    let permissions = req.body.permissions;
    const allowed = new Set(SUB_AGENT_PERMISSIONS.map(item => item.key));
    permissions = [...new Set(Array.isArray(permissions) ? permissions : [])].filter(permission => allowed.has(permission));
    if (!permissions.length) return res.status(400).json({ error: 'Keep at least one action enabled for this sub-agent' });
    const [[account]] = await pool.query('SELECT id, subagent_user_id userId, status FROM agent_subaccounts WHERE id=? AND main_agent_user_id=?', [req.params.id, req.session.user.id]);
    if (!account) return res.status(404).json({ error: 'Sub-agent not found' });
    if (account.status === 'pending' && req.body.status === 'active') {
      return res.status(409).json({ error: 'Founder approval is required before a pending team account can be activated.' });
    }
    await pool.query('DELETE FROM agent_subaccount_permissions WHERE subaccount_id=?', [account.id]);
    for (const permission of permissions) await pool.execute('INSERT INTO agent_subaccount_permissions (subaccount_id, permission_key) VALUES (?, ?)', [account.id, permission]);
    if (req.body.status && ['active', 'suspended', 'revoked'].includes(req.body.status)) await pool.execute('UPDATE agent_subaccounts SET status=? WHERE id=?', [req.body.status, account.id]);
    await audit(req, 'subagent_permissions_updated', 'agent_subaccount', account.id, { permissions });
    void notifyUser(account.userId, {
      type: 'team_access_updated',
      title: 'Your team access was updated',
      body: 'Your team permissions or account status changed. Sign in to review your updated access.',
      data: { subaccountId: Number(account.id), status: req.body.status || null }
    }).catch(error => console.error('Team access notification failed:', error.message));
    res.json({ ok: true, permissions });
  } catch (error) { next(error); }
});

app.post('/api/agent/listings', requireAuth, requireAgentAccess('listings.create'), agentListingUpload.fields([{ name: 'document', maxCount: 1 }, { name: 'media', maxCount: 30 }]), async (req, res, next) => {
  let connection;
  let savePhase = 'validate_listing';
  let numericFields = [];
  try {
    const { title, description, city, addressLine1, countryCode = 'TZ', structureType, privacyType, documentType = 'business_license', documentCountry = 'TZ', documentLast4 } = req.body;
    const bookingMode = 'request';
    const journey = validateListingJourney({
      transactionType: req.body.transactionType,
      propertyType: req.body.propertyType,
      structureType,
      rentalMode: req.body.rentalMode,
      salePrice: req.body.salePrice,
      nightlyPrice: req.body.nightlyPrice,
      monthlyPrice: req.body.monthlyPrice,
      yearlyPrice: req.body.yearlyPrice,
      plotSize: req.body.plotSize,
      plotSizeUnit: req.body.plotSizeUnit,
      landUse: req.body.landUse,
      titleStatus: req.body.titleStatus,
      floorArea: req.body.floorArea,
      commercialUse: req.body.commercialUse
    });
    const occupancy = validateListingOccupancy({
      bedrooms: req.body.bedrooms,
      beds: req.body.beds ?? 0,
      bathrooms: req.body.bathrooms,
      maxGuests: req.body.maxGuests
    });
    const categoryDetails = normalizeListingCategoryDetails(req.body.categoryDetails);
    const venueDetails = {
      type: req.body.venueType || categoryDetails.value?.venueType || null,
      rooms: categoryDetails.value?.venueRoomCount || null
    };
    const seatedCapacity = Number(categoryDetails.value?.seatedCapacity || req.body.seatedCapacity || 0) || null;
    const standingCapacity = Number(categoryDetails.value?.standingCapacity || req.body.standingCapacity || 0) || null;
    const venueRoomCount = Number(categoryDetails.value?.venueRoomCount || req.body.venueRoomCount || 0) || null;
    const venueRules = {
      minimumHours: Number(categoryDetails.value?.minimumHours || req.body.minimumHours || 0),
      bufferMinutes: Math.round(Number(categoryDetails.value?.bufferHours || req.body.bufferHours || 0) * 60),
      allowedEventTypes: categoryDetails.value?.allowedEventTypes || '',
      noiseCutoff: categoryDetails.value?.noiseCutoff || '',
      alcoholAllowed: categoryDetails.value?.alcoholAllowed || '',
      outsideCateringAllowed: categoryDetails.value?.outsideCateringAllowed || ''
    };
    const venuePricing = {
      model: categoryDetails.value?.pricingModel || req.body.pricingModel || 'hourly',
      basePrice: Number(categoryDetails.value?.basePrice || req.body.basePrice || 0),
      addons: []
    };
    let venueAvailability = {};
    if (categoryDetails.value?.openingHours) {
      try {
        venueAvailability = JSON.parse(categoryDetails.value.openingHours);
        if (!venueAvailability || typeof venueAvailability !== 'object' || Array.isArray(venueAvailability)) {
          throw new Error('Opening hours must be an object');
        }
      } catch {
        return res.status(400).json({ error: 'Provide opening hours as valid JSON keyed by weekday.' });
      }
    }
    const authorization = validateAdvertisingAuthorization({
      authorization: req.body.advertisingAuthorization,
      notes: req.body.authorizationNotes,
      attested: req.body.authorizationAttested
    });
    const { bedrooms, beds, bathrooms, maxGuests } = occupancy.value || {};
    const neighborhood = String(req.body.neighborhood || '').trim().slice(0, 120) || null;
    const district = String(req.body.district || '').trim().slice(0, 100) || null;
    const ward = String(req.body.ward || '').trim().slice(0, 100) || null;
    const region = String(req.body.region || '').trim().slice(0, 100) || null;
    const propertySizeInput = String(req.body.propertySize || '').trim();
    const propertySize = propertySizeInput ? Number(propertySizeInput) : null;
    const furnished = String(req.body.furnished || '').trim() || null;
    const amenities = String(req.body.amenities || '').split(',').map(value => value.trim()).filter(Boolean).slice(0, 20);
    const coordinates = validateOptionalListingCoordinates(req.body.latitude, req.body.longitude);
    if (coordinates.error) return res.status(400).json({ error: coordinates.error });
    const latitude = coordinates.value.latitude, longitude = coordinates.value.longitude;
    const document = req.files?.document?.[0], media = req.files?.media || [];
    if (!title || !description || !city || !addressLine1) return res.status(400).json({ error: 'Title, description, address, and city are required' });
    if (journey.error) return res.status(400).json({ error: journey.error });
    if (occupancy.error) return res.status(400).json({ error: occupancy.error });
    if (categoryDetails.error) return res.status(400).json({ error: categoryDetails.error });
    if (authorization.error) return res.status(400).json({ error: authorization.error });
    if (journey.propertyType === 'venue') {
      if (!venueDetails.type || (!seatedCapacity && !standingCapacity)) {
        return res.status(400).json({ error: 'Venue listings require a venue type and seated or standing capacity' });
      }
      if (!Number.isSafeInteger(seatedCapacity || 0) || !Number.isSafeInteger(standingCapacity || 0)
        || Math.max(seatedCapacity || 0, standingCapacity || 0) > maxGuests) {
        return res.status(400).json({ error: 'Set valid venue capacities and a maximum guest count at least as large as the venue capacity' });
      }
      if (!Number.isFinite(venuePricing.basePrice) || venuePricing.basePrice <= 0
        || !['hourly', 'daily', 'half_day', 'full_day'].includes(venuePricing.model)) {
        return res.status(400).json({ error: 'Venue listings require a positive base price and a supported pricing model' });
      }
      if (venuePricing.model === 'daily') venuePricing.model = 'full_day';
    }
    if (propertySize !== null && (!Number.isFinite(propertySize) || propertySize <= 0)) return res.status(400).json({ error: 'Enter a valid property size in square metres' });
    if (furnished && !['furnished', 'unfurnished', 'partially_furnished'].includes(furnished)) return res.status(400).json({ error: 'Choose a valid furnishing option' });
    if (['land', 'commercial'].includes(journey.propertyType) && (propertySize !== null || furnished)) return res.status(400).json({ error: 'Use the category-specific land or commercial area fields for this property' });
    if (!document) return res.status(400).json({ error: 'Agent registration document is required before publishing a property' });
    if (media.length < 5) return res.status(400).json({ error: 'Upload at least five estate photos or videos' });
    if (structureType && !['house', 'apartment', 'room', 'land_plot', 'guesthouse', 'serviced_apartment', 'hotel', 'commercial', 'venue'].includes(structureType)) return res.status(400).json({ error: 'Choose a valid structure type' });
    if (privacyType && !['entire_place', 'private_room', 'shared_room'].includes(privacyType)) return res.status(400).json({ error: 'Choose a valid privacy type' });
    if (!['national_id', 'passport', 'drivers_license', 'business_license'].includes(documentType)) return res.status(400).json({ error: 'Invalid registration document type' });
    const ownerId = agentOwnerId(req);
    let requestedBusinessId = req.body.businessId ? positiveId(req.body.businessId) : null;
    if (req.body.businessId && !requestedBusinessId) return res.status(400).json({ error: 'Choose a valid owner organization.' });
    const requestedPropertyGroupId = req.body.propertyGroupId ? positiveId(req.body.propertyGroupId) : null;
    if (req.body.propertyGroupId && !requestedPropertyGroupId) return res.status(400).json({ error: 'Choose a valid property group.' });
    let propertyGroup = null;
    if (requestedPropertyGroupId) {
      [[propertyGroup]] = await pool.execute(
        `SELECT pg.id, pg.property_type_id propertyTypeId, pt.name propertyType,
          pg.business_id businessId
         FROM property_groups pg JOIN property_types pt ON pt.id=pg.property_type_id
         WHERE pg.id=? AND pg.owner_user_id=?`,
        [requestedPropertyGroupId, ownerId]
      );
      if (!propertyGroup) return res.status(404).json({ error: 'Property group not found.' });
      if (propertyGroup.propertyType !== journey.propertyType) {
        return res.status(400).json({ error: 'A property unit must use the same category as its property group.' });
      }
      if (propertyGroup.businessId) {
        if (requestedBusinessId && Number(requestedBusinessId) !== Number(propertyGroup.businessId)) {
          return res.status(400).json({ error: 'A property unit must use the organization assigned to its property group.' });
        }
        requestedBusinessId = Number(propertyGroup.businessId);
      }
    }
    let ownerAuthorized = req.session.user.roles.includes('property_owner');
    if (!ownerAuthorized && req.session.user.isSubAgent && req.session.user.mainAgentId) {
      const [[ownerRole]] = await pool.execute(
        `SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
         WHERE ur.user_id=? AND r.name='property_owner' LIMIT 1`,
        [req.session.user.mainAgentId]
      );
      ownerAuthorized = Boolean(ownerRole);
    }
    const ownerPublicationData = ownerAuthorized
      ? await getOwnerOrganizationData(pool, ownerId, requestedBusinessId)
      : null;
    if (requestedBusinessId && !ownerPublicationData?.business) {
      return res.status(403).json({ error: 'You cannot link this property to that organization.' });
    }
    const directPublishing = ownerAuthorized
      && canOwnerPublishDirectly({
      role: 'property_owner',
      ...ownerPublicationData.publication
    });
    const planAudience = ownerAuthorized ? 'owners' : 'agents';
    const photoCount = media.filter(file => !file.mimetype.startsWith('video/')).length;
    const hasVideo = media.some(file => file.mimetype.startsWith('video/'));
    const preflightEntitlements = await getEntitlements(pool, ownerId, planAudience);
    await assertPlanLimit(
      pool,
      preflightEntitlements,
      'max_active_listings',
      preflightEntitlements.usage.activeListings,
    );
    await assertPlanLimit(pool, preflightEntitlements, 'max_photos_per_listing', 0, photoCount);
    if (hasVideo) await assertPlanFeature(pool, preflightEntitlements, 'video_upload');
    const listingStatus = directPublishing ? 'published' : 'pending_review';
    savePhase = 'lookup_property_type';
    const [types] = await pool.execute('SELECT id FROM property_types WHERE name=?', [journey.propertyType]);
    if (!types.length) return res.status(400).json({ error: 'Invalid property type' });
    numericFields = [
      ['propertyTypeId', Number(types[0].id)],
      ['bedrooms', bedrooms],
      ['beds', beds],
      ['maxGuests', maxGuests],
      ['salePrice', journey.prices.salePrice || 0],
      ['nightlyPrice', journey.prices.nightlyPrice || 0],
      ['monthlyPrice', journey.prices.monthlyPrice || 0],
      ['yearlyPrice', journey.prices.yearlyPrice || 0]
    ];
    const slug = `${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
    savePhase = 'store_identity_document';
    const storedDocument = await storePrivateDocument(document, ownerId);
    const uploadBatchId = crypto.randomUUID();
    const storedMedia = new Array(media.length);
    let nextMediaIndex = 0;
    const storeMediaBatch = async () => {
      while (nextMediaIndex < media.length) {
        const index = nextMediaIndex++;
        const file = media[index];
        const isVideo = file.mimetype.startsWith('video/');
        savePhase = 'store_listing_media';
        const stored = isVideo ? await storeListingVideo(file, uploadBatchId) : await storeListingImage(file, uploadBatchId);
        storedMedia[index] = { file, stored, isVideo };
      }
    };
    const mediaUploadResults = await Promise.allSettled(Array.from({ length: Math.min(1, media.length) }, storeMediaBatch));
    const failedUpload = mediaUploadResults.find(upload => upload.status === 'rejected');
    if (failedUpload) throw failedUpload.reason;

    savePhase = 'begin_listing_transaction';
    connection = await pool.getConnection();
    await connection.beginTransaction();
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [ownerId]);
    if (requestedPropertyGroupId) {
      const [[lockedGroup]] = await connection.execute(
        `SELECT pg.property_type_id propertyTypeId, pt.name propertyType,
          pg.business_id businessId
         FROM property_groups pg JOIN property_types pt ON pt.id=pg.property_type_id
         WHERE pg.id=? AND pg.owner_user_id=? FOR UPDATE`,
        [requestedPropertyGroupId, ownerId]
      );
      if (!lockedGroup) {
        await connection.rollback();
        return res.status(404).json({ error: 'Property group not found.' });
      }
      if (lockedGroup.propertyType !== journey.propertyType) {
        await connection.rollback();
        return res.status(400).json({ error: 'A property unit must use the same category as its property group.' });
      }
      if (lockedGroup.businessId && Number(lockedGroup.businessId) !== Number(requestedBusinessId)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The property group organization changed. Reload the workspace and try again.' });
      }
      if (!lockedGroup.businessId && requestedBusinessId) {
        await connection.execute(
          'UPDATE property_groups SET business_id=? WHERE id=? AND business_id IS NULL',
          [requestedBusinessId, requestedPropertyGroupId]
        );
      }
    }
    const entitlements = await getEntitlements(connection, ownerId, planAudience);
    await assertPlanLimit(
      connection,
      entitlements,
      'max_active_listings',
      entitlements.usage.activeListings,
    );
    await assertPlanLimit(connection, entitlements, 'max_photos_per_listing', 0, photoCount);
    if (hasVideo) await assertPlanFeature(connection, entitlements, 'video_upload');
    let result;
    savePhase = 'insert_listing';
    [result] = await connection.execute(
      `INSERT INTO listings (
        owner_user_id, business_id, property_group_id, agent_user_id, property_type_id, structure_type, privacy_type,
        title, slug, description, status, booking_mode, rental_mode, transaction_type,
        currency, sale_price, nightly_price, monthly_price, yearly_price,
        plot_size, plot_size_unit, land_use, title_status, floor_area, commercial_use,
        category_details, advertising_authorization, authorization_notes, authorization_attested_at,
        bedrooms, beds, bathrooms, max_guests, address_line1, neighborhood,
        district, ward, city, region, property_size, furnished, country_code, latitude, longitude,
        approximate_latitude, approximate_longitude, ownership_proof_key, ownership_proof_status,
        venue_type,seated_capacity,standing_capacity,venue_room_count,venue_details,venue_rules,venue_pricing,venue_availability,
        published_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, "TZS",
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        UTC_TIMESTAMP(),
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, IF(?="published", UTC_TIMESTAMP(), NULL)
      )`,
      [
        ownerId, requestedBusinessId, requestedPropertyGroupId, ownerId, types[0].id, structureType || null, privacyType || null,
        title, slug, description, listingStatus, bookingMode, journey.rentalMode, journey.transactionType,
        journey.prices.salePrice, journey.prices.nightlyPrice, journey.prices.monthlyPrice, journey.prices.yearlyPrice,
        journey.plotSize, journey.plotSizeUnit, journey.landUse, journey.titleStatus,
        journey.floorArea, journey.commercialUse, JSON.stringify(categoryDetails.value),
        authorization.value.authorization, authorization.value.notes, bedrooms, beds, bathrooms, maxGuests,
        addressLine1, neighborhood, district, ward, city, region, propertySize, furnished,
        countryCode, latitude, longitude, latitude, longitude, storedDocument.key, 'pending',
        venueDetails.type, seatedCapacity, standingCapacity, venueRoomCount,
        JSON.stringify(venueDetails), JSON.stringify(venueRules), JSON.stringify(venuePricing), JSON.stringify(venueAvailability),
        listingStatus
      ]
    );
    await connection.execute(
      'INSERT INTO listing_verifications (listing_id, verification_status, submitted_at) VALUES (?, "submitted", UTC_TIMESTAMP())',
      [result.insertId]
    );
    await connection.execute(
      `INSERT INTO listing_verification_events
       (listing_id, actor_user_id, actor_label, check_name, previous_status, new_status, reason)
       VALUES (?, ?, ?, 'listing', NULL, 'submitted', ?)`,
      [
        result.insertId,
        req.session.user.id,
        `${req.session.user.firstName || ''} ${req.session.user.lastName || ''}`.trim() || 'Makazi Go agent',
        directPublishing ? 'Owner submitted listing documents for post-publication verification' : 'Property submitted for independent review'
      ]
    );
    savePhase = 'insert_identity_verification';
    if (!ownerAuthorized) {
      await connection.execute('INSERT INTO identity_verifications (user_id, document_type, document_country, document_last4, document_file_key, encryption_version) VALUES (?, ?, ?, ?, ?, ?)', [ownerId, documentType, documentCountry, documentLast4 || null, storedDocument.key, storedDocument.encryptionVersion]);
    }
    for (const [index, { file, stored, isVideo }] of storedMedia.entries()) {
      savePhase = 'insert_listing_media';
      await connection.execute('INSERT INTO listing_media (listing_id, media_type, storage_key, public_url, caption, sort_order, is_cover) VALUES (?, ?, ?, ?, ?, ?, ?)', [result.insertId, isVideo ? 'video' : 'image', stored.key, stored.url, String(req.body[`caption${index}`] || '').slice(0, 255), index, index === 0]);
    }
    for (const name of amenities) {
      savePhase = 'insert_listing_amenity';
      await connection.execute('INSERT INTO listing_amenities (name) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', [name]);
      const [[amenity]] = await connection.query('SELECT id FROM listing_amenities WHERE name=?', [name]);
      if (amenity) await connection.execute('INSERT IGNORE INTO listing_amenity_map (listing_id, amenity_id) VALUES (?, ?)', [result.insertId, amenity.id]);
    }
    savePhase = 'commit_listing';
    await connection.commit();
    void audit(req, 'agent_listing_created', 'listing', result.insertId)
      .catch(error => console.error('Listing audit failed:', error.message));
    if (!directPublishing) {
      void notifyAdministrators({
        type: 'listing_pending_moderation',
        title: 'New agent listing needs moderation',
        body: `"${title}" was submitted by ${req.session.user.firstName || 'an agent'} and is pending review.`,
        data: { listingId: result.insertId, status: listingStatus }
      }).catch(error => console.error('Listing moderation notification failed:', error.message));
    }
    void notifyUser(ownerId, {
      type: directPublishing ? 'owner_listing_published' : 'listing_pending_moderation',
      title: directPublishing ? 'Property published' : 'Property submitted for review',
      body: directPublishing
        ? `"${title}" is live. Property ownership and verification checks remain pending until independently confirmed.`
        : `"${title}" is pending administrator review.`,
      data: { listingId: Number(result.insertId), status: listingStatus }
    }).catch(error => console.error('Listing submission notification failed:', error.message));
    res.status(201).json({ id: result.insertId, status: listingStatus, directPublished: directPublishing });
  } catch (error) {
    error.listingSavePhase = savePhase;
    if (error.code === 'ER_DATA_OUT_OF_RANGE') {
      const overflowValue = Number(String(error.message).match(/constant\s+(\d+)\s+overflows\s+smallint/i)?.[1]);
      error.listingOverflowFields = numericFields.filter(([, value]) => value === overflowValue).map(([name]) => name);
    }
    if (connection) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally { connection?.release(); }
});

app.get('/api/host/bookings', requireAuth, requireAgentAccess('bookings.view'), async (req, res, next) => {
  try {
    const visibility = await getLeadVisibility(pool, agentOwnerId(req), req.query);
    const [rows] = await pool.execute(
      `SELECT b.id, b.booking_code, b.check_in, b.check_out, b.total_amount,
        b.currency, b.status, l.title
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       WHERE (b.host_user_id=? OR EXISTS (
           SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager')
         OR (l.managing_agent_id=? AND EXISTS (
           SELECT 1 FROM listing_agent_invitations access
           WHERE access.listing_id=l.id AND access.agent_user_id=?
             AND access.status='accepted'
             AND (access.permissions_json IS NULL
               OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.view'))
               OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.manage'))))))
         AND (l.business_id IS NULL OR l.owner_user_id=? OR l.managing_agent_id=?
           OR EXISTS (SELECT 1 FROM business_agent_invitations team
             WHERE team.business_id=l.business_id AND team.agent_user_id=?
               AND team.status='accepted'
               AND (team.organization_role='manager' OR l.agent_user_id=?)))
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT ${visibility.limit} OFFSET ${visibility.offset}`,
      [agentOwnerId(req), req.session.user.id, agentOwnerId(req), agentOwnerId(req),
        agentOwnerId(req), agentOwnerId(req), req.session.user.id, req.session.user.id],
    );
    res.json({
      bookings: rows,
      pagination: { page: visibility.page, limit: visibility.limit, hasMore: visibility.hasMore },
    });
  } catch (error) { next(error); }
});

app.get('/api/agent/bookings', requireAuth, requireAgentAccess('bookings.view'), async (req, res, next) => {
  try {
    const requestedBookingId = req.query.bookingId === undefined ? null : positiveId(req.query.bookingId);
    if (req.query.bookingId !== undefined && !requestedBookingId) {
      return res.status(400).json({ error: 'Choose a valid booking request.' });
    }
    const visibility = await getLeadVisibility(pool, agentOwnerId(req), req.query);
    const [bookings] = await pool.execute(
      `SELECT b.id, b.booking_code bookingCode, b.booking_kind bookingKind, b.appointment_at appointmentAt,
        b.check_in checkIn, b.check_out checkOut, b.rental_period rentalPeriod,
        b.rental_periods rentalPeriods, b.rental_rate rentalRate, b.start_time startTime, b.end_time endTime,
        b.event_type eventType, b.guests,
        b.total_amount totalAmount, b.currency, b.status, b.payment_status payment_status, b.created_at createdAt,
        (SELECT p.provider_payment_id FROM payments p
          WHERE p.booking_id=b.id AND p.provider='selcom' AND p.status='pending'
          ORDER BY p.id DESC LIMIT 1) pendingPaymentOrderId,
        l.id listingId, l.title, l.city, l.address_line1 addressLine1,
        u.id tenantId, COALESCE(NULLIF(p.first_name,''), u.email, 'Guest') firstName,
        COALESCE(p.last_name,'') lastName, u.email, u.phone,
        CASE WHEN l.owner_user_id=? THEN 1 ELSE 0 END canRecordOfflinePayment,
        CASE WHEN l.owner_user_id=? OR l.agent_user_id=?
          OR EXISTS (SELECT 1 FROM business_agent_invitations manager
            WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
              AND manager.status='accepted' AND manager.organization_role='manager')
          OR (l.managing_agent_id=? AND EXISTS (
            SELECT 1 FROM listing_agent_invitations access
            WHERE access.listing_id=l.id AND access.agent_user_id=?
              AND access.status='accepted'
              AND (access.permissions_json IS NULL
                OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.manage')))))
          THEN 1 ELSE 0 END canManage
       FROM bookings b
       JOIN listings l ON l.id=b.listing_id
       JOIN users u ON u.id=b.guest_user_id
       LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE (l.owner_user_id=? OR l.agent_user_id=? OR EXISTS (
         SELECT 1 FROM business_agent_invitations manager
         WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
           AND manager.status='accepted' AND manager.organization_role='manager'
       ) OR (l.managing_agent_id=? AND EXISTS (
         SELECT 1 FROM listing_agent_invitations access
         WHERE access.listing_id=l.id AND access.agent_user_id=?
           AND access.status='accepted'
           AND (access.permissions_json IS NULL
             OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.view'))
             OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.manage'))))))
         AND (l.business_id IS NULL OR l.owner_user_id=? OR l.managing_agent_id=? OR l.agent_user_id=?
           OR EXISTS (SELECT 1 FROM business_agent_invitations team
             WHERE team.business_id=l.business_id AND team.agent_user_id=?
               AND team.status='accepted'
               AND team.organization_role='manager'))
         AND (? IS NULL OR b.id=?)
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT ${visibility.limit} OFFSET ${visibility.offset}`,
      [
        req.session.user.id,
        req.session.user.id, agentOwnerId(req), req.session.user.id, agentOwnerId(req), agentOwnerId(req),
        req.session.user.id, agentOwnerId(req), req.session.user.id, agentOwnerId(req), agentOwnerId(req),
        agentOwnerId(req), agentOwnerId(req), agentOwnerId(req), req.session.user.id,
        requestedBookingId, requestedBookingId,
      ],
    );
    res.json({
      bookings,
      pagination: { page: visibility.page, limit: visibility.limit, hasMore: visibility.hasMore },
      onlinePaymentAvailable: isSelcomConfigured(),
    });
  } catch (error) { next(error); }
});

app.post('/api/bookings/:id/cancel', requireAuth, async (req, res, next) => {
  try {
    const [result] = await pool.execute(
      `UPDATE bookings SET status="cancelled", cancellation_reason=?, cancelled_at=UTC_TIMESTAMP()
       WHERE id=? AND guest_user_id=? AND status IN ("pending","payment_pending","confirmed")
         AND payment_status IN ("unpaid","failed")
         AND NOT EXISTS (
           SELECT 1 FROM payments p
           WHERE p.booking_id=bookings.id AND p.provider='selcom' AND p.status='pending'
         )`,
      [String(req.body.reason || 'Guest cancellation').slice(0, 500), req.params.id, req.session.user.id]
    );
    if (!result.affectedRows) {
      const [[booking]] = await pool.query(
        'SELECT payment_status paymentStatus FROM bookings WHERE id=? AND guest_user_id=? AND status IN ("pending","payment_pending","confirmed")',
        [req.params.id, req.session.user.id]
      );
      if (booking && booking.paymentStatus === 'paid') {
        return res.status(409).json({ error: 'This booking has a payment attached. Contact support to manage cancellation and any refund.' });
      }
      const [[pendingPayment]] = await pool.execute(
        'SELECT id FROM payments WHERE booking_id=? AND provider="selcom" AND status="pending" LIMIT 1',
        [req.params.id]
      );
      if (pendingPayment) return res.status(409).json({ error: 'A payment request is still in progress. Check its status before cancelling.' });
      return res.status(404).json({ error: 'Active booking not found' });
    }
    await pool.execute('DELETE FROM booking_date_locks WHERE booking_id=?', [req.params.id]);
    await audit(req, 'booking_cancelled', 'booking', req.params.id);
    const [[booking]] = await pool.query(
      `SELECT b.id,b.guest_user_id guestId,b.host_user_id hostId,l.id listingId,l.title
       FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=?`,
      [req.params.id]
    );
    if (booking) {
      for (const recipientId of new Set([Number(booking.guestId), Number(booking.hostId)])) {
        void notifyUser(recipientId, {
          type: 'booking_cancelled',
          title: 'Booking cancelled',
          body: `Booking for ${booking.title || 'the selected listing'} was cancelled by the guest. No refund was issued by this cancellation action.`,
          data: { bookingId: Number(booking.id), listingId: Number(booking.listingId), cancelledBy: 'guest' },
          dedupeKey: `booking-cancelled:${booking.id}:${recipientId}`
        }).catch(error => console.error('Booking cancellation notification could not be queued:', error.message));
      }
    }
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.patch('/api/bookings/:id/reschedule', requireAuth, requireBookingCustomer, async (req, res, next) => {
  let connection;
  let transactionOpen = false;
  try {
    const checkIn = String(req.body.checkIn || '');
    const checkOut = String(req.body.checkOut || '');
    if (!isValidDate(checkIn) || !isValidDate(checkOut) || checkOut <= checkIn
      || checkIn < new Date().toISOString().slice(0, 10)) {
      return res.status(400).json({ error: 'Choose valid future check-in and check-out dates' });
    }
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionOpen = true;
    const [[booking]] = await connection.execute(
      `SELECT b.id, b.listing_id listingId, b.host_user_id hostId, b.guests, b.payment_status paymentStatus,
        l.title, l.max_guests maxGuests, l.nightly_price nightlyPrice, l.cleaning_fee cleaningFee,
        l.min_stay_nights minimumNights, l.transaction_type transactionType, l.currency listingCurrency
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       WHERE b.id=? AND b.guest_user_id=? AND b.booking_kind="stay"
         AND b.status IN ("pending","confirmed") AND l.status="published"
       FOR UPDATE`,
      [req.params.id, req.session.user.id]
    );
    if (!booking) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(404).json({ error: 'Booking cannot be rescheduled' });
    }
    if (booking.paymentStatus !== 'unpaid') {
      await connection.rollback();
      transactionOpen = false;
      return res.status(409).json({ error: 'This booking has a payment attached. Contact support to manage date changes.' });
    }
    if (!['stay', 'both'].includes(booking.transactionType)) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(400).json({ error: 'This listing no longer accepts stay bookings' });
    }
    let quote;
    try {
      quote = calculateStayBooking({
        listing: {
          max_guests: booking.maxGuests,
          nightly_price: booking.nightlyPrice,
          cleaning_fee: booking.cleaningFee,
          min_stay_nights: booking.minimumNights,
        },
        guests: booking.guests,
        checkIn,
        checkOut,
      });
    } catch (error) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(400).json({ error: error.message || 'The new stay dates do not meet the listing terms' });
    }
    const [overlaps] = await connection.execute(
      `SELECT id FROM bookings
       WHERE listing_id=? AND booking_kind="stay" AND id<>?
         AND status IN ("pending","payment_pending","confirmed")
         AND check_in < ? AND check_out > ?
       FOR UPDATE`,
      [booking.listingId, booking.id, checkOut, checkIn]
    );
    if (overlaps.length) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(409).json({ error: 'Those dates are no longer available' });
    }
    await connection.execute(
      'DELETE FROM booking_date_locks WHERE booking_id=?',
      [booking.id]
    );
    await connection.execute(
      `DELETE FROM booking_date_locks
       WHERE listing_id=? AND stay_date>=? AND stay_date<? AND expires_at<=UTC_TIMESTAMP()`,
      [booking.listingId, checkIn, checkOut]
    );
    await connection.execute(
      `UPDATE bookings SET check_in=?, check_out=?, nights=?, nightly_rate=?, subtotal=?,
       cleaning_fee=?, total_amount=?, currency=?, status="pending", confirmed_at=NULL
       WHERE id=? AND guest_user_id=?`,
      [checkIn, checkOut, quote.nights, booking.nightlyPrice, quote.subtotal,
        booking.cleaningFee, quote.total, booking.listingCurrency, booking.id, req.session.user.id]
    );
    for (let date = new Date(`${checkIn}T00:00:00Z`); date < new Date(`${checkOut}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + 1)) {
      await connection.execute(
        'INSERT INTO booking_date_locks (listing_id, stay_date, booking_id, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE))',
        [booking.listingId, date.toISOString().slice(0, 10), booking.id]
      );
    }
    await connection.commit();
    transactionOpen = false;
    await audit(req, 'booking_rescheduled', 'booking', req.params.id);
    void notifyUser(booking.hostId, {
      type: 'booking_rescheduled',
      title: 'Booking dates changed',
      body: `${booking.title || 'A guest'} now requests ${checkIn} to ${checkOut}. Review the updated request.`,
      data: { bookingId: Number(booking.id), listingId: Number(booking.listingId), status: 'pending' },
      dedupeKey: `booking-rescheduled:${booking.id}:${Date.now()}`
    }).catch(error => console.error('Booking reschedule notification could not be queued:', error.message));
    res.json({ ok: true, status: 'pending', nights: quote.nights, totalAmount: quote.total });
  } catch (error) {
    if (transactionOpen) await connection.rollback();
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.post('/api/owner/listings/:id/invite-agent', requireAuth, requireRole('property_owner'), requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    const agentId = positiveId(req.body.agentId);
    if (!agentId) return res.status(400).json({ error: 'Choose a valid agent' });
    const [[listing]] = await pool.execute(
      'SELECT id,owner_user_id FROM listings WHERE id=? AND owner_user_id=?',
      [listingId, agentOwnerId(req)]
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found or you do not own it' });
    const [[agent]] = await pool.execute(
      `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.id=? AND u.status='active' AND r.name='agent'`,
      [agentId]
    );
    if (!agent) return res.status(400).json({ error: 'Choose an active agent account' });
    await pool.execute(
      `INSERT INTO listing_agent_invitations
       (listing_id,owner_user_id,agent_user_id,status,request_direction,permissions_json)
       VALUES (?, ?, ?, 'pending','owner_invited',JSON_ARRAY('listings.manage','media.manage','bookings.view','bookings.manage','messages.send'))
       ON DUPLICATE KEY UPDATE status='pending',request_direction='owner_invited',
         permissions_json=VALUES(permissions_json),invited_at=UTC_TIMESTAMP(),responded_at=NULL`,
      [listingId, agentOwnerId(req), agentId]
    );
    const [[invitation]] = await pool.execute(
      'SELECT id FROM listing_agent_invitations WHERE listing_id=? AND owner_user_id=? AND agent_user_id=?',
      [listingId, agentOwnerId(req), agentId],
    );
    await notifyUser(agentId, {
      type: 'listing_agent_invitation',
      title: 'Property management invitation',
      body: 'A property owner invited you to manage one of their listings.',
      data: { listingId, ownerId: agentOwnerId(req), invitationId: Number(invitation.id) }
    });
    await audit(req, 'listing_agent_invitation_sent', 'listing', listingId, { agentId });
    res.status(201).json({ ok: true, status: 'pending' });
  } catch (error) { next(error); }
});

app.post('/api/agent/listings/:id/request-management', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    if (!req.session.user.roles.includes('agent')) {
      return res.status(403).json({ error: 'An agent account is required to request property access.' });
    }
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid property.' });
    const [[listing]] = await pool.execute(
      `SELECT id,owner_user_id ownerId,title,status FROM listings
       WHERE id=? AND status='published' AND deleted_at IS NULL`,
      [listingId],
    );
    if (!listing || Number(listing.ownerId) === Number(agentOwnerId(req))) {
      return res.status(404).json({ error: 'This property is not available for an access request.' });
    }
    const [[existing]] = await pool.execute(
      'SELECT id,status,request_direction FROM listing_agent_invitations WHERE listing_id=? AND agent_user_id=?',
      [listingId, agentOwnerId(req)],
    );
    if (existing?.status === 'accepted') {
      return res.status(409).json({ error: 'You already have access to manage this property.' });
    }
    if (existing?.status === 'pending') {
      return res.status(409).json({ error: 'An invitation or access request is already pending for this property.' });
    }
    await pool.execute(
      `INSERT INTO listing_agent_invitations
       (listing_id,owner_user_id,agent_user_id,status,request_direction,permissions_json)
       VALUES (?, ?, ?, 'pending','agent_requested',JSON_ARRAY('listings.manage','media.manage','bookings.view','messages.send'))
       ON DUPLICATE KEY UPDATE owner_user_id=VALUES(owner_user_id),status='pending',
         request_direction='agent_requested',permissions_json=VALUES(permissions_json),
         invited_at=UTC_TIMESTAMP(),responded_at=NULL`,
      [listingId, listing.ownerId, agentOwnerId(req)],
    );
    await notifyUser(listing.ownerId, {
      type: 'listing_agent_access_request',
      title: 'Agent requested property access',
      body: `${req.session.user.firstName || 'An agent'} requested access to "${listing.title}".`,
      data: { listingId, agentId: agentOwnerId(req) },
    });
    await audit(req, 'listing_agent_access_requested', 'listing', listingId);
    res.status(201).json({ ok: true, status: 'pending' });
  } catch (error) { next(error); }
});

app.get('/api/owner/access-requests', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const [requests] = await pool.execute(
      `SELECT lai.id,lai.listing_id listingId,lai.agent_user_id agentId,lai.invited_at requestedAt,
         l.title,l.city,p.first_name firstName,p.last_name lastName,p.avatar_url profileImageUrl,
         u.email,ap.profile_image_url agentProfileImageUrl
       FROM listing_agent_invitations lai
       JOIN listings l ON l.id=lai.listing_id
       JOIN users u ON u.id=lai.agent_user_id
       LEFT JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       WHERE lai.owner_user_id=? AND lai.request_direction='agent_requested' AND lai.status='pending'
         AND l.deleted_at IS NULL
       ORDER BY lai.invited_at DESC`,
      [agentOwnerId(req)],
    );
    res.json({ requests: requests.map(request => ({
      ...request,
      listingId: Number(request.listingId),
      agentId: Number(request.agentId),
      profileImageUrl: request.agentProfileImageUrl || request.profileImageUrl || null,
    })) });
  } catch (error) { next(error); }
});

app.post('/api/owner/access-requests/:id/decision', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  const requestId = positiveId(req.params.id);
  const status = req.body.status === 'accepted' ? 'accepted' : req.body.status === 'declined' ? 'declined' : null;
  const availablePermissions = new Set(['listings.manage','media.manage','bookings.view','bookings.manage','messages.send']);
  const permissions = Array.isArray(req.body.permissions)
    ? [...new Set(req.body.permissions.filter(permission => availablePermissions.has(permission)))]
    : [];
  if (!requestId || !status) return res.status(400).json({ error: 'Choose a valid access request decision.' });
  if (status === 'accepted' && !permissions.includes('listings.manage')) {
    return res.status(400).json({ error: 'Approved access must include property management.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[request]] = await connection.execute(
      `SELECT lai.id,lai.listing_id listingId,lai.agent_user_id agentId,lai.owner_user_id ownerId,
         l.title FROM listing_agent_invitations lai JOIN listings l ON l.id=lai.listing_id
       WHERE lai.id=? AND lai.owner_user_id=? AND lai.request_direction='agent_requested'
         AND lai.status='pending' AND l.deleted_at IS NULL FOR UPDATE`,
      [requestId, agentOwnerId(req)],
    );
    if (!request) {
      await connection.rollback();
      return res.status(404).json({ error: 'Pending access request not found.' });
    }
    await connection.execute(
      `UPDATE listing_agent_invitations SET status=?,permissions_json=?,responded_at=UTC_TIMESTAMP()
       WHERE id=?`,
      [status, JSON.stringify(status === 'accepted' ? permissions : []), requestId],
    );
    if (status === 'accepted') {
      await connection.execute(
        'UPDATE listings SET managing_agent_id=? WHERE id=? AND owner_user_id=?',
        [request.agentId, request.listingId, request.ownerId],
      );
    }
    await connection.commit();
    await audit(req, `listing_agent_access_${status}`, 'listing', request.listingId, { requestId });
    void notifyUser(request.agentId, {
      type: `listing_agent_access_${status}`,
      title: status === 'accepted' ? 'Property access approved' : 'Property access declined',
      body: status === 'accepted'
        ? `The owner approved your access to "${request.title}".`
        : `The owner declined your access request for "${request.title}".`,
      data: { listingId: Number(request.listingId), permissions: status === 'accepted' ? permissions : [] },
    }).catch(error => console.error('Agent access decision notification failed:', error.message));
    res.json({ ok: true, status, permissions: status === 'accepted' ? permissions : [] });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/owner/listings/:id/revoke-agent', requireAuth, requireRole('property_owner'), requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    const [[listing]] = await pool.execute(
      'SELECT id, title FROM listings WHERE id=? AND owner_user_id=?',
      [listingId, agentOwnerId(req)]
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found or you do not own it' });
    const [[invitation]] = await pool.execute(
      'SELECT agent_user_id FROM listing_agent_invitations WHERE listing_id=? AND owner_user_id=? AND status="accepted" ORDER BY invited_at DESC LIMIT 1',
      [listingId, agentOwnerId(req)]
    );
    await pool.execute(
      'UPDATE listing_agent_invitations SET status="revoked",responded_at=UTC_TIMESTAMP() WHERE listing_id=? AND owner_user_id=? AND status="accepted"',
      [listingId, agentOwnerId(req)]
    );
    await pool.execute(
      'UPDATE listings SET managing_agent_id=NULL,agent_user_id=NULL WHERE id=? AND owner_user_id=?',
      [listingId, agentOwnerId(req)],
    );
    await audit(req, 'listing_agent_revoked', 'listing', listingId);
    if (invitation) {
      void notifyUser(invitation.agent_user_id, {
        type: 'listing_agent_revoked',
        title: 'Property assignment ended',
        body: `Your access to manage "${listing.title}" was removed by its owner.`,
        data: { listingId, ownerId: agentOwnerId(req) }
      }).catch(error => console.error('Agent revocation notification failed:', error.message));
    }
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/agent/invitations', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const [invitations] = await pool.execute(
      `SELECT lai.id,lai.listing_id,lai.owner_user_id,lai.status,lai.invited_at,
              l.title,COALESCE(p.first_name,'') ownerFirstName,COALESCE(p.last_name,'') ownerLastName
       FROM listing_agent_invitations lai JOIN listings l ON l.id=lai.listing_id
       LEFT JOIN user_profiles p ON p.user_id=lai.owner_user_id
       WHERE lai.agent_user_id=? AND lai.request_direction='owner_invited'
       ORDER BY lai.invited_at DESC`,
      [agentOwnerId(req)]
    );
    res.json({ invitations });
  } catch (error) { next(error); }
});

app.post('/api/agent/invitations/:id/decision', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const invitationId = positiveId(req.params.id);
    const status = req.body.status === 'accepted' ? 'accepted' : req.body.status === 'declined' ? 'declined' : null;
    if (!status) return res.status(400).json({ error: 'Choose accepted or declined' });
    const [[invitation]] = await pool.execute(
      `SELECT lai.id,lai.listing_id,lai.owner_user_id,l.title
       FROM listing_agent_invitations lai JOIN listings l ON l.id=lai.listing_id
       WHERE lai.id=? AND lai.agent_user_id=? AND lai.status='pending'
         AND lai.request_direction='owner_invited'`,
      [invitationId, agentOwnerId(req)]
    );
    if (!invitation) return res.status(404).json({ error: 'Invitation not found' });
    await pool.execute(
      'UPDATE listing_agent_invitations SET status=?,responded_at=UTC_TIMESTAMP() WHERE id=?',
      [status, invitationId]
    );
    const outcomeTitle = status === 'accepted' ? 'Property invitation accepted' : 'Property invitation declined';
    const outcomeBody = status === 'accepted'
      ? 'You accepted the property management invitation. Your access is now active.'
      : 'You declined the property management invitation.';
    try {
      await pool.execute(
        `UPDATE notifications SET type=?,title=?,body=?,read_at=COALESCE(read_at,UTC_TIMESTAMP())
         WHERE user_id=? AND type='listing_agent_invitation'
           AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.invitationId'))=?`,
        [`listing_agent_invitation_${status}`, outcomeTitle, outcomeBody, agentOwnerId(req), String(invitationId)],
      );
    } catch (notificationError) {
      console.error('Property invitation notification could not be updated:', notificationError.message);
    }
    if (status === 'accepted') {
      await pool.execute('UPDATE listings SET managing_agent_id=? WHERE id=? AND owner_user_id=?', [agentOwnerId(req), invitation.listing_id, invitation.owner_user_id]);
    }
    await audit(req, `listing_agent_invitation_${status}`, 'listing', invitation.listing_id, { invitationId });
    void notifyUser(invitation.owner_user_id, {
      type: `listing_agent_invitation_${status}`,
      title: status === 'accepted' ? 'Agent accepted your invitation' : 'Agent declined your invitation',
      body: `${req.session.user.firstName || 'Your invited agent'} ${status} the invitation to manage "${invitation.title}".`,
      data: { listingId: Number(invitation.listing_id), invitationId: Number(invitationId), status }
    }).catch(error => console.error('Owner agent invitation response notification failed:', error.message));
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

app.post('/api/host/bookings/:id/decision', requireAuth, requireAgentAccess('bookings.manage'), requireOrganizationBookingAccess, async (req, res, next) => {
  try {
    const status = req.body.status === 'confirmed' ? 'confirmed' : req.body.status === 'declined' ? 'declined' : null;
    if (!status) return res.status(400).json({ error: 'Invalid booking decision' });
    const onlinePaymentAvailable = isSelcomConfigured();
    const hostId = agentOwnerId(req);
    const [result] = await pool.execute(
      `UPDATE bookings b JOIN listings l ON l.id=b.listing_id
       SET b.status=CASE WHEN ?="confirmed" AND b.booking_kind IN ("stay","venue") AND ?=1 THEN "payment_pending" ELSE ? END,
           b.confirmed_at=IF(?="confirmed" AND (b.booking_kind NOT IN ("stay","venue") OR ?=0),
             COALESCE(b.confirmed_at,UTC_TIMESTAMP()),b.confirmed_at)
       WHERE b.id=? AND b.status="pending"
       AND (l.owner_user_id=? OR l.agent_user_id=?
         OR (l.managing_agent_id=? AND EXISTS (
           SELECT 1 FROM listing_agent_invitations access
           WHERE access.listing_id=l.id AND access.owner_user_id=l.owner_user_id
             AND access.agent_user_id=? AND access.status='accepted'
             AND (access.permissions_json IS NULL
               OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.manage')))))
         OR EXISTS (SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager'))`,
      [status, onlinePaymentAvailable, status, status, onlinePaymentAvailable,
        req.params.id, req.session.user.id, hostId, hostId, hostId, req.session.user.id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Pending booking not found' });
    const [[booking]] = await pool.query(
      'SELECT b.guest_user_id guestId, b.booking_kind bookingKind, b.start_time startTime, b.end_time endTime, b.event_type eventType, l.title, b.check_in checkIn, b.check_out checkOut FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=?',
      [req.params.id]
    );
    const bookingStatus = status === 'confirmed'
      && ['stay', 'venue'].includes(booking?.bookingKind)
      && onlinePaymentAvailable
      ? 'payment_pending'
      : status;
    const offlinePaymentDue = status === 'confirmed'
      && ['stay', 'venue'].includes(booking?.bookingKind)
      && !onlinePaymentAvailable;
    if (status === 'declined') await pool.execute('DELETE FROM booking_date_locks WHERE booking_id=?', [req.params.id]);
    if (booking) {
      const schedule = booking.bookingKind === 'venue'
        ? [booking.checkIn, booking.startTime && booking.endTime ? `${booking.startTime}-${booking.endTime}` : null, booking.eventType].filter(Boolean).join(' · ')
        : `${booking.checkIn} to ${booking.checkOut}`;
      void notifyUser(booking.guestId, {
        type: bookingStatus === 'payment_pending' ? 'booking_payment_pending' : `booking_${status}`,
        title: bookingStatus === 'payment_pending' ? 'Booking approved — payment needed' : status === 'confirmed' ? 'Booking approved' : 'Booking declined',
        body: bookingStatus === 'payment_pending'
          ? `${booking.title} · ${schedule} · complete payment to confirm your booking.`
          : offlinePaymentDue
            ? `${booking.title} · ${schedule} · online payment is not available yet; coordinate payment directly with the property owner.`
            : `${booking.title} · ${schedule}`,
        data: { bookingId: Number(req.params.id), status: bookingStatus }
      }).catch(error => console.error('Tenant booking notification failed:', error.message));
    }
    await audit(req, bookingStatus === 'payment_pending'
      ? 'booking_approved_payment_pending'
      : offlinePaymentDue ? 'booking_approved_unpaid' : `booking_${status}`, 'booking', req.params.id);
    res.json({ ok: true, status, bookingStatus, onlinePaymentAvailable });
  } catch (error) { next(error); }
});

app.post('/api/agent/bookings/:id/decision', requireAuth, requireAgentAccess('bookings.manage'), requireOrganizationBookingAccess, async (req, res, next) => {
  try {
    const status = req.body.status === 'confirmed' ? 'confirmed' : req.body.status === 'declined' ? 'declined' : null;
    if (!status) return res.status(400).json({ error: 'Choose approve or decline' });
    const onlinePaymentAvailable = isSelcomConfigured();
    const [result] = await pool.execute(
      `UPDATE bookings b JOIN listings l ON l.id=b.listing_id
       SET b.status=CASE WHEN ?="confirmed" AND b.booking_kind IN ("stay","venue") AND ?=1 THEN "payment_pending" ELSE ? END,
           b.confirmed_at=IF(?="confirmed" AND (b.booking_kind NOT IN ("stay","venue") OR ?=0),
             COALESCE(b.confirmed_at, UTC_TIMESTAMP()), b.confirmed_at)
       WHERE b.id=? AND b.status="pending"
         AND (l.owner_user_id=? OR l.agent_user_id=? OR EXISTS (
           SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager')
           OR (l.managing_agent_id=? AND EXISTS (
             SELECT 1 FROM listing_agent_invitations access
             WHERE access.listing_id=l.id AND access.owner_user_id=l.owner_user_id
               AND access.agent_user_id=? AND access.status='accepted'
               AND (access.permissions_json IS NULL
                 OR JSON_CONTAINS(access.permissions_json, JSON_QUOTE('bookings.manage'))))) )`,
      [status, onlinePaymentAvailable, status, status, onlinePaymentAvailable,
        req.params.id, req.session.user.id, agentOwnerId(req),
        req.session.user.id, agentOwnerId(req), agentOwnerId(req)]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Pending booking request not found' });
    const [[booking]] = await pool.query(
      'SELECT b.guest_user_id guestId, b.booking_code bookingCode, b.booking_kind bookingKind, b.start_time startTime, b.end_time endTime, b.event_type eventType, l.title, b.check_in checkIn, b.check_out checkOut FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=?',
      [req.params.id]
    );
    const bookingStatus = status === 'confirmed'
      && ['stay', 'venue'].includes(booking?.bookingKind)
      && onlinePaymentAvailable
      ? 'payment_pending'
      : status;
    const offlinePaymentDue = status === 'confirmed'
      && ['stay', 'venue'].includes(booking?.bookingKind)
      && !onlinePaymentAvailable;
    if (status === 'declined') await pool.execute('DELETE FROM booking_date_locks WHERE booking_id=?', [req.params.id]);
    const schedule = booking.bookingKind === 'venue'
      ? [booking.checkIn, booking.startTime && booking.endTime ? `${booking.startTime}-${booking.endTime}` : null, booking.eventType].filter(Boolean).join(' · ')
      : `${booking.checkIn} to ${booking.checkOut}`;
    void notifyUser(booking.guestId, {
      type: bookingStatus === 'payment_pending' ? 'booking_payment_pending' : `booking_${status}`,
      title: bookingStatus === 'payment_pending' ? 'Booking approved — payment needed' : status === 'confirmed' ? 'Booking approved' : 'Booking declined',
      body: bookingStatus === 'payment_pending'
        ? `${booking.title} · ${schedule} · complete payment to confirm your booking.`
        : offlinePaymentDue
          ? `${booking.title} · ${schedule} · online payment is not available yet; coordinate payment directly with the property owner.`
          : `${booking.title} · ${schedule}`,
      data: { bookingId: Number(req.params.id), status: bookingStatus }
    }).catch(error => console.error('Tenant booking notification failed:', error.message));
    await audit(req, bookingStatus === 'payment_pending'
      ? 'agent_booking_approved_payment_pending'
      : offlinePaymentDue ? 'agent_booking_approved_unpaid' : `agent_booking_${status}`, 'booking', req.params.id);
    res.json({ ok: true, status, bookingStatus, onlinePaymentAvailable });
  } catch (error) { next(error); }
});

const offlineBookingPaymentHandler = isAdmin => async (req, res, next) => {
  const bookingId = positiveId(req.params.id);
  if (!bookingId) return res.status(400).json({ error: 'Choose a valid booking.' });
  const rawReference = req.body?.reference;
  const reference = typeof rawReference === 'string' ? rawReference.trim() : '';
  if (rawReference !== undefined && rawReference !== null
    && (typeof rawReference !== 'string' || reference.length > 190 || /[\u0000-\u001f\u007f]/.test(reference))) {
    return res.status(400).json({ error: 'Enter a valid payment reference of 190 characters or fewer.' });
  }
  try {
    const result = await recordOfflineBookingPayment({
      pool,
      bookingId,
      ownerUserId: req.session.user.id,
      isAdmin,
      reference: reference || null,
      request: req,
      audit,
      notifyUser,
    });
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
};

app.post(
  '/api/bookings/:id/offline-payment',
  requireAuth,
  requireAgentAccess('bookings.manage'),
  offlineBookingPaymentHandler(false),
);
app.post(
  '/api/admin/bookings/:id/offline-payment',
  requireAuth,
  requireAdminAccess('bookings'),
  offlineBookingPaymentHandler(true),
);

app.post('/api/listings/:id/save', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const [[listing]] = await pool.query(
      `SELECT l.id FROM listings l
       WHERE l.id=? AND l.status="published" AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}`,
      [listingId],
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const userId = req.session.user.id;
    const subscription = await getActiveSubscription(pool, userId, 'tenants');
    if (!subscription) return res.status(503).json({ error: 'Tenant Freemium is unavailable. Contact support before saving properties.' });
    const limit = subscription.features.saved_properties_limit;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
      const [[existing]] = await connection.execute(
        'SELECT 1 saved FROM saved_listings WHERE user_id=? AND listing_id=? LIMIT 1',
        [userId, listingId]
      );
      if (existing) {
        await connection.commit();
        return res.status(200).json({ saved: true });
      }
      if (limit !== undefined) {
        const [[usage]] = await connection.execute(
          `SELECT COUNT(*) savedCount FROM saved_listings s
           JOIN listings l ON l.id=s.listing_id
           WHERE s.user_id=? AND l.deleted_at IS NULL`,
          [userId]
        );
        if (Number(usage.savedCount || 0) >= limit) {
          await connection.rollback();
          return res.status(403).json({
            error: `${subscription.planName} allows ${limit} saved properties. Choose a larger plan to save more.`,
            upgradeRequired: true,
            audience: 'tenants',
            feature: 'saved_properties_limit',
            limit,
            usage: Number(usage.savedCount || 0),
          });
        }
      }
      await connection.execute('INSERT INTO saved_listings (user_id, listing_id) VALUES (?, ?)', [userId, listingId]);
      await connection.commit();
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
      throw error;
    } finally {
      connection.release();
    }
    res.status(201).json({ saved: true });
  } catch (error) { next(error); }
});

app.delete('/api/listings/:id/save', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    await pool.execute('DELETE FROM saved_listings WHERE user_id=? AND listing_id=?', [req.session.user.id, listingId]);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.delete('/api/listings/:id/wishlist', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute('DELETE FROM saved_listings WHERE user_id=? AND listing_id=?', [req.session.user.id, listingId]);
      await connection.execute('DELETE FROM listing_likes WHERE user_id=? AND listing_id=?', [req.session.user.id, listingId]);
      await connection.commit();
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
      throw error;
    } finally {
      connection.release();
    }
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get('/api/account/saved-listings', requireAuth, async (req, res, next) => {
  try {
    const [listings] = await pool.execute(
      `SELECT l.id, l.title, l.city, l.neighborhood, l.currency, l.transaction_type transactionType,
        l.sale_price salePrice, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice,
        l.yearly_price yearlyPrice, l.average_rating rating, l.review_count reviewCount,
        l.status listingStatus,
        EXISTS(SELECT 1 FROM listing_likes ll WHERE ll.user_id=? AND ll.listing_id=l.id) liked,
        (SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1) coverUrl
       FROM listings l
       LEFT JOIN saved_listings s ON s.user_id=? AND s.listing_id=l.id
       WHERE (s.listing_id IS NOT NULL OR EXISTS(
         SELECT 1 FROM listing_likes ll WHERE ll.user_id=? AND ll.listing_id=l.id
       )) AND l.deleted_at IS NULL
       ORDER BY GREATEST(COALESCE(s.created_at,'1000-01-01'),
         COALESCE((SELECT ll.created_at FROM listing_likes ll
           WHERE ll.user_id=? AND ll.listing_id=l.id LIMIT 1),'1000-01-01')) DESC`,
      [req.session.user.id, req.session.user.id, req.session.user.id, req.session.user.id]
    );
    res.json({ listings });
  } catch (error) { next(error); }
});

app.get('/api/account/search-alerts', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const [alerts] = await pool.execute('SELECT id, name, filters, frequency, is_active active, created_at createdAt FROM search_alerts WHERE user_id=? ORDER BY created_at DESC', [req.session.user.id]);
    res.json({ alerts });
  } catch (error) { next(error); }
});

app.delete('/api/search-alerts/:id', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const [result] = await pool.execute('DELETE FROM search_alerts WHERE id=? AND user_id=?', [req.params.id, req.session.user.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Search alert not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get('/api/property-groups/:id/details', async (req, res, next) => {
  const groupId = positiveId(req.params.id);
  if (!groupId) return res.status(400).json({ error: 'Choose a valid property group.' });
  try {
    const [[group]] = await pool.execute(
      `SELECT pg.id, pg.name, pg.description,
        COALESCE(pg.city, (SELECT unit.city FROM listings unit
          WHERE unit.property_group_id=pg.id AND unit.status='published'
            AND unit.deleted_at IS NULL
          ORDER BY unit.published_at DESC, unit.id DESC LIMIT 1)) city,
        COALESCE(pg.region, (SELECT unit.region FROM listings unit
          WHERE unit.property_group_id=pg.id AND unit.status='published'
            AND unit.deleted_at IS NULL
          ORDER BY unit.published_at DESC, unit.id DESC LIMIT 1)) region,
        pt.name propertyType,
        CASE WHEN b.public_profile_enabled=TRUE THEN b.legal_name ELSE 'Property owner' END ownerName,
        (SELECT COUNT(*) FROM listings unit
         WHERE unit.property_group_id=pg.id AND unit.status='published'
           AND unit.deleted_at IS NULL) unitCount
       FROM property_groups pg
       JOIN property_types pt ON pt.id=pg.property_type_id
       LEFT JOIN businesses b ON b.id=pg.business_id
       WHERE pg.id=?
         AND EXISTS (SELECT 1 FROM listings listing
           WHERE listing.property_group_id=pg.id
             AND listing.status='published' AND listing.deleted_at IS NULL)`,
      [groupId]
    );
    if (!group) return res.status(404).json({ error: 'Property group not found.' });
    const [units] = await pool.execute(
      `SELECT l.id, l.slug, l.title, l.description, l.city, l.neighborhood,
        l.currency, l.transaction_type transactionType, l.sale_price salePrice,
        l.nightly_price nightlyPrice, l.monthly_price monthlyPrice,
        l.yearly_price yearlyPrice, l.bedrooms, l.bathrooms, l.max_guests maxGuests,
        l.average_rating rating, l.review_count reviewCount,
        pt.name propertyType, l.structure_type structureType,
        (SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id
         ORDER BY lm.is_cover DESC, lm.sort_order, lm.id LIMIT 1) coverUrl
       FROM listings l
       JOIN property_types pt ON pt.id=l.property_type_id
       WHERE l.property_group_id=? AND l.status='published' AND l.deleted_at IS NULL
       ORDER BY l.published_at DESC, l.id DESC`,
      [groupId]
    );
    res.json({
      group: {
        ...group,
        id: Number(group.id),
        unitCount: Number(group.unitCount) || units.length
      },
      units: units.map(unit => ({ ...unit, id: Number(unit.id) }))
    });
  } catch (error) { next(error); }
});

app.get('/api/listings/:id/details', async (req, res, next) => {
  try {
    const [[listing]] = await pool.query(
      `SELECT l.id, l.title, l.description, l.neighborhood, l.city, l.region,
        EXISTS(SELECT 1 FROM listing_featured_promotions featured
          WHERE featured.listing_id=l.id AND featured.starts_at<=UTC_TIMESTAMP()
            AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
        l.district, l.ward, l.property_size propertySize, l.furnished,
        l.approximate_latitude, l.approximate_longitude, l.latitude, l.longitude,
        l.currency, l.transaction_type transactionType, l.sale_price salePrice,
        l.nightly_price nightlyPrice, l.monthly_price monthlyPrice, l.yearly_price yearlyPrice,
        l.cleaning_fee cleaningFee, l.min_stay_nights minStayNights,
        l.average_rating rating, l.review_count reviewCount, l.structure_type structureType, l.privacy_type privacyType,
        l.plot_size plotSize, l.plot_size_unit plotSizeUnit, l.land_use landUse, l.title_status titleStatus,
        l.floor_area floorArea, l.commercial_use commercialUse, l.category_details categoryDetails,
        l.venue_type venueType, l.seated_capacity seatedCapacity,
        l.standing_capacity standingCapacity, l.venue_room_count venueRoomCount,
        l.beds, l.bedrooms, l.bathrooms, l.max_guests maxGuests,
        l.rental_mode rentalMode, pt.name propertyType,
        l.owner_user_id ownerId, l.agent_user_id agentId, ap.agency_name agencyName, p.first_name firstName, p.last_name lastName,
        ap.profile_image_url profileImageUrl, ap.followers_count followers,
        CASE WHEN lv.verification_status='verified' AND lv.expires_at<CURRENT_DATE() THEN 'expired'
             ELSE COALESCE(lv.verification_status, 'unverified') END propertyVerificationStatus,
        COALESCE(lv.identity_status, 'not_reviewed') identityVerificationStatus,
        COALESCE(lv.location_status, 'not_reviewed') locationVerificationStatus,
        COALESCE(lv.authority_status, 'not_reviewed') authorityVerificationStatus,
        COALESCE(lv.documents_status, 'not_reviewed') documentReviewStatus,
        lv.verified_at propertyVerifiedAt, lv.expires_at propertyVerificationExpiresAt,
        EXISTS(SELECT 1 FROM identity_verifications iv WHERE iv.user_id=l.agent_user_id AND iv.status="approved" AND (iv.expires_at IS NULL OR iv.expires_at>=CURRENT_DATE())) verifiedAgent,
        (SELECT GROUP_CONCAT(la.name ORDER BY la.name SEPARATOR ',') FROM listing_amenity_map lam JOIN listing_amenities la ON la.id=lam.amenity_id WHERE lam.listing_id=l.id) amenities,
        (SELECT AVG(TIMESTAMPDIFF(MINUTE, b.created_at, b.confirmed_at))/60 FROM bookings b WHERE b.host_user_id=l.agent_user_id AND b.confirmed_at IS NOT NULL) responseHours,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') coverUrl,
        EXISTS(SELECT 1 FROM saved_listings s WHERE s.user_id=? AND s.listing_id=l.id) saved
       FROM listings l JOIN property_types pt ON pt.id=l.property_type_id
       LEFT JOIN agent_profiles ap ON ap.user_id=l.agent_user_id
       LEFT JOIN user_profiles p ON p.user_id=l.agent_user_id
       LEFT JOIN listing_verifications lv ON lv.listing_id=l.id
       WHERE l.id=? AND l.status="published" AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}`,
      [req.session.user?.id || 0, req.params.id]
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const listingManagerId = agentOwnerId(req);
    listing.canRespondToReviews = (Number(listingManagerId) === Number(listing.ownerId)
      || Number(listingManagerId) === Number(listing.agentId))
      && (!req.session.user?.isSubAgent || hasAgentPermission(req.session.user, 'listings.manage'));
    delete listing.ownerId;
    listing.propertyVerification = {
      status: listing.propertyVerificationStatus,
      identity: listing.identityVerificationStatus,
      location: listing.locationVerificationStatus,
      ownerOrAgentAuthorization: listing.authorityVerificationStatus,
      documents: listing.documentReviewStatus,
      verifiedAt: listing.propertyVerifiedAt,
      expiresAt: listing.propertyVerificationExpiresAt
    };
    delete listing.propertyVerificationStatus;
    delete listing.identityVerificationStatus;
    delete listing.locationVerificationStatus;
    delete listing.authorityVerificationStatus;
    delete listing.documentReviewStatus;
    delete listing.propertyVerifiedAt;
    delete listing.propertyVerificationExpiresAt;
    Object.assign(listing, withPublicListingCoordinates(listing));
    delete listing.approximate_latitude;
    delete listing.approximate_longitude;
    delete listing.latitude;
    delete listing.longitude;
    const [media] = await pool.query(
      `SELECT id, media_type mediaType, public_url mediaUrl, caption, sort_order sortOrder, is_cover isCover
       FROM listing_media WHERE listing_id=? ORDER BY is_cover DESC, sort_order ASC, id ASC`,
      [req.params.id]
    );
    const [reviews] = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.host_reply hostReply, TRUE verifiedInteraction,
        r.created_at createdAt, COALESCE(p.first_name,'Makazi Go') firstName, COALESCE(p.last_name,'guest') lastName
       FROM reviews r LEFT JOIN user_profiles p ON p.user_id=r.author_user_id
       WHERE r.listing_id=? AND r.status="published" ORDER BY r.created_at DESC LIMIT 20`,
      [req.params.id]
    );
    let reviewBookings = [];
    if (req.session.user?.roles?.includes('tenant')) {
      [reviewBookings] = await pool.execute(
        `SELECT b.id, b.created_at createdAt
         FROM bookings b JOIN listings l ON l.id=b.listing_id
         LEFT JOIN reviews r ON r.booking_id=b.id AND r.author_user_id=b.guest_user_id
         WHERE b.guest_user_id=? AND b.listing_id=? AND b.status="completed" AND r.id IS NULL
           AND l.owner_user_id<>? AND (l.agent_user_id IS NULL OR l.agent_user_id<>?)
         ORDER BY b.created_at DESC`,
        [req.session.user.id, req.params.id, req.session.user.id, req.session.user.id]
      );
    }
    const [similar] = await pool.query(
      `SELECT l.id, l.title, l.city, l.currency, l.nightly_price nightlyPrice, l.monthly_price monthlyPrice,
        EXISTS(SELECT 1 FROM listing_featured_promotions featured
          WHERE featured.listing_id=l.id AND featured.starts_at<=UTC_TIMESTAMP()
            AND featured.ends_at>UTC_TIMESTAMP()) isFeatured,
        l.average_rating rating, l.review_count reviewCount,
        COALESCE((SELECT lm.public_url FROM listing_media lm WHERE lm.listing_id=l.id ORDER BY lm.is_cover DESC, lm.sort_order ASC LIMIT 1), '/assets/ezgif-frame-018.jpg') coverUrl
       FROM listings l WHERE l.status="published" AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')} AND l.id<>?
       AND (l.city=? OR l.neighborhood=? OR l.agent_user_id=?)
       ORDER BY isFeatured DESC, l.average_rating DESC, l.updated_at DESC LIMIT 6`,
      [req.params.id, listing.city, listing.neighborhood, listing.agentId]
    );
    res.json({ listing, media, reviews, reviewBookings, similar });
  } catch (error) { next(error); }
});

app.get('/api/email/unsubscribe', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!verifyUnsubscribeToken(token)) return res.status(400).type('text').send('This unsubscribe link is invalid or expired.');
  res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences · Makazi Go</title><body style="font:16px Arial,sans-serif;max-width:560px;margin:12vh auto;padding:24px;color:#16382d"><h1>Unsubscribe from optional updates</h1><p>Security, account, booking, and payment emails will continue to be sent.</p><form method="post" action="/api/email/unsubscribe"><input type="hidden" name="token" value="${token}"><button style="padding:12px 18px;background:#087f5b;color:#fff;border:0;border-radius:6px" type="submit">Unsubscribe from optional updates</button></form></body></html>`);
});

app.post('/api/email/unsubscribe', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : String(req.body.token || '');
    const userId = verifyUnsubscribeToken(token);
    if (!userId) return res.status(400).json({ error: 'This unsubscribe link is invalid or expired.' });
    await pool.execute(
      `INSERT INTO user_notification_preferences (user_id,marketing) VALUES (?,FALSE)
       ON DUPLICATE KEY UPDATE marketing=FALSE`,
      [userId]
    );
    if (req.accepts('html')) {
      return res.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>Unsubscribed · Makazi Go</title><body style="font:16px Arial,sans-serif;max-width:560px;margin:12vh auto;padding:24px;color:#16382d"><h1>You are unsubscribed</h1><p>Optional Makazi Go marketing emails have been turned off. Security, booking, and payment emails will continue.</p></body></html>');
    }
    return res.json({ ok: true });
  } catch (error) { return next(error); }
});

app.patch('/api/account/notification-preferences', requireAuth, async (req, res, next) => {
  try {
    const keys = ['saved_searches', 'price_drops', 'booking_updates', 'messages', 'followed_agents', 'marketing', 'listing_updates', 'organization_updates', 'subscription_updates'];
    const body = req.body || {};
    if (keys.some(key => typeof body[key] !== 'boolean')) {
      return res.status(400).json({ error: 'Provide a true or false value for every notification preference.' });
    }
    const values = keys.map(key => body[key] ? 1 : 0);
    await pool.execute(
      `INSERT INTO user_notification_preferences (user_id, ${keys.join(', ')}) VALUES (${['?'].concat(keys.map(() => '?')).join(', ')})
       ON DUPLICATE KEY UPDATE ${keys.map(key => `${key}=VALUES(${key})`).join(', ')}`,
      [req.session.user.id, ...values]
    );
    res.json({ ok: true, preferences: Object.fromEntries(keys.map((key, index) => [key, Boolean(values[index])])) });
  } catch (error) { next(error); }
});

app.get('/api/account/notification-preferences', requireAuth, async (req, res, next) => {
  try {
    const [[preferences]] = await pool.query(
      'SELECT saved_searches,price_drops,booking_updates,messages,followed_agents,marketing,listing_updates,organization_updates,subscription_updates FROM user_notification_preferences WHERE user_id=?',
      [req.session.user.id]
    );
    res.json({
      preferences: preferences || {
        saved_searches: 1, price_drops: 1, booking_updates: 1, messages: 1,
        followed_agents: 1, marketing: 0, listing_updates: 1,
        organization_updates: 1, subscription_updates: 1
      }
    });
  } catch (error) { next(error); }
});

app.post('/api/account/change-password', sensitiveActionLimiter, requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const password = String(req.body.password || '');
    if (!strongPassword(password)) return res.status(400).json({ error: 'Password must be at least 12 characters with three character types' });
    if (!req.session.user.requirePasswordChange) {
      const [[user]] = await pool.query('SELECT password_hash passwordHash FROM users WHERE id=?', [req.session.user.id]);
      if (!user?.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect' });
    }
    await pool.execute('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(password, 12), req.session.user.id]);
    await pool.execute('UPDATE users SET require_password_change=FALSE WHERE id=?', [req.session.user.id]);
    req.session.user.requirePasswordChange = false;
    await audit(req, 'password_changed', 'user', req.session.user.id);
    recordSecurityAlertSafely('password_changed', 'auth', req, '/api/account/change-password');
    void notifyUser(req.session.user.id, {
      type: 'password_changed',
      title: 'Your Makazi Go password was changed',
      body: 'Your account password was changed. If you did not make this change, contact support immediately.',
      channels: ['email']
    }).catch(error => console.error('Password change notification could not be queued:', error.message));
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.delete('/api/account', sensitiveActionLimiter, requireAuth, async (req, res, next) => {
  try {
    const [[user]] = await pool.query('SELECT password_hash passwordHash,email FROM users WHERE id=?', [req.session.user.id]);
    if (!user?.passwordHash || !(await bcrypt.compare(String(req.body.password || ''), user.passwordHash))) return res.status(400).json({ error: 'Password is required to delete your account' });
    await pool.execute('INSERT INTO account_deletion_requests (user_id, reason) VALUES (?, ?) ON DUPLICATE KEY UPDATE reason=VALUES(reason)', [req.session.user.id, String(req.body.reason || '').slice(0, 500) || null]);
    await audit(req, 'account_deletion_requested', 'user', req.session.user.id);
    void queueEmail({
      userId: req.session.user.id,
      to: user.email,
      type: 'account_deletion_requested',
      subject: 'We received your Makazi Go account deletion request',
      text: 'We received your request to delete your account. The request is awaiting review; this message confirms receipt and does not mean the account has already been deleted.'
    }).catch(error => console.error('Account deletion confirmation could not be queued:', error.message));
    req.session.destroy(() => res.json({ ok: true }));
  } catch (error) { next(error); }
});

app.post('/api/search-alerts', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const filters = body.filters;
    const frequency = body.frequency || 'daily';
    if (!name || name.length > 120 || !filters || typeof filters !== 'object' || Array.isArray(filters)
      || !['instant', 'daily', 'weekly'].includes(frequency)) {
      return res.status(400).json({ error: 'Enter a search name up to 120 characters, filters, and a valid frequency' });
    }
    const serializedFilters = JSON.stringify(filters);
    if (Buffer.byteLength(serializedFilters) > 8192) {
      return res.status(400).json({ error: 'Search filters are too large to save' });
    }
    const userId = req.session.user.id;
    const subscription = await getActiveSubscription(pool, userId, 'tenants');
    if (!subscription) return res.status(503).json({ error: 'Tenant Freemium is unavailable. Contact support before creating search alerts.' });
    const limit = subscription.features.search_alerts_limit;
    const connection = await pool.getConnection();
    let result;
    try {
      await connection.beginTransaction();
      await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
      if (limit !== undefined) {
        const [[usage]] = await connection.execute(
          'SELECT COUNT(*) alertCount FROM search_alerts WHERE user_id=? AND is_active=TRUE',
          [userId]
        );
        if (Number(usage.alertCount || 0) >= limit) {
          await connection.rollback();
          return res.status(403).json({
            error: `${subscription.planName} allows ${limit} active search alerts. Choose a larger plan to create more.`,
            upgradeRequired: true,
            audience: 'tenants',
            feature: 'search_alerts_limit',
            limit,
            usage: Number(usage.alertCount || 0),
          });
        }
      }
      [result] = await connection.execute(
        'INSERT INTO search_alerts (user_id, name, filters, frequency) VALUES (?, ?, ?, ?)',
        [userId, name, serializedFilters, frequency]
      );
      await connection.commit();
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
      throw error;
    } finally {
      connection.release();
    }
    res.status(201).json({ id: result.insertId });
  } catch (error) { next(error); }
});

app.post('/api/listings/:id/reviews', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing to review' });
    const validation = validateReviewSubmission(req.body.rating, req.body.comment);
    if (validation.error) return res.status(400).json({ error: validation.error });
    const bookingId = positiveId(req.body.bookingId);
    if (!bookingId) return res.status(400).json({ error: 'Choose a completed booking to review' });
    const [eligible] = await pool.execute(
      `SELECT b.id, b.guest_user_id guestId, b.status bookingStatus,
        b.listing_id bookingListingId, b.host_user_id bookingAgentId,
        l.owner_user_id ownerId, l.agent_user_id assignedAgentId, l.title
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       WHERE b.id=?`,
      [bookingId]
    );
    if (!eligible.length || !isReviewBookingEligible({
      requesterUserId: req.session.user.id,
      guestUserId: eligible[0].guestId,
      bookingStatus: eligible[0].bookingStatus,
      bookingListingId: eligible[0].bookingListingId,
      listingId,
      bookingAgentId: eligible[0].bookingAgentId,
      assignedAgentId: eligible[0].assignedAgentId,
      ownerUserId: eligible[0].ownerId,
    })) return res.status(403).json({ error: 'A completed booking for this listing is required; owners and agents cannot review their own listing' });
    const [[existingReview]] = await pool.execute('SELECT id FROM reviews WHERE booking_id=? AND author_user_id=?', [bookingId, req.session.user.id]);
    if (existingReview) return res.status(409).json({ error: 'You have already reviewed this completed booking' });
    const [result] = await pool.execute('INSERT INTO reviews (booking_id, author_user_id, listing_id, rating, comment) VALUES (?, ?, ?, ?, ?)', [bookingId, req.session.user.id, listingId, validation.rating, validation.comment]);
    void notifyUser(eligible[0].bookingAgentId || eligible[0].ownerId, {
      type: 'listing_review_received',
      title: 'New guest review',
      body: `A guest submitted a review for ${eligible[0].title}.`,
      data: { listingId, reviewId: result.insertId }
    }).catch(error => console.error('Agent review notification failed:', error.message));
    res.status(201).json({ id: result.insertId, status: 'pending_review' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'You have already reviewed this completed booking' });
    next(error);
  }
});

app.patch('/api/listings/:id/reviews/:reviewId', requireAuth, async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    const reviewId = positiveId(req.params.reviewId);
    const validation = validateReviewSubmission(req.body.rating, req.body.comment);
    if (!listingId || !reviewId) return res.status(400).json({ error: 'Choose a valid listing review' });
    if (validation.error) return res.status(400).json({ error: validation.error });
    const connection = await pool.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [[review]] = await connection.execute(
        `SELECT r.author_user_id authorUserId, b.id, b.guest_user_id guestId, b.status bookingStatus,
          b.listing_id bookingListingId, b.host_user_id bookingAgentId,
          l.owner_user_id ownerId, l.agent_user_id assignedAgentId
         FROM reviews r
         JOIN bookings b ON b.id=r.booking_id
         JOIN listings l ON l.id=b.listing_id
         WHERE r.id=? AND r.listing_id=? FOR UPDATE`,
        [reviewId, listingId]
      );
      if (!review || !canEditReview({ requesterUserId: req.session.user.id, authorUserId: review.authorUserId })) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(404).json({ error: 'Your review was not found' });
      }
      if (!isReviewBookingEligible({
        requesterUserId: req.session.user.id,
        guestUserId: review.guestId,
        bookingStatus: review.bookingStatus,
        bookingListingId: review.bookingListingId,
        listingId,
        bookingAgentId: review.bookingAgentId,
        assignedAgentId: review.assignedAgentId,
        ownerUserId: review.ownerId,
      })) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(403).json({ error: 'Only the client with the completed booking can edit this review' });
      }
      await connection.execute(
        `UPDATE reviews SET rating=?,comment=?,status='pending_review'
         WHERE id=? AND listing_id=? AND author_user_id=?`,
        [validation.rating, validation.comment, reviewId, listingId, req.session.user.id]
      );
      await connection.execute(
        `UPDATE listings l SET
           average_rating=COALESCE((SELECT ROUND(AVG(r.rating),1) FROM reviews r WHERE r.listing_id=l.id AND r.status='published'),0),
           review_count=(SELECT COUNT(*) FROM reviews r WHERE r.listing_id=l.id AND r.status='published')
         WHERE l.id=?`,
        [listingId]
      );
      await audit(req, 'listing_review_updated', 'review', reviewId, { listingId }, connection);
      await connection.commit();
      transactionStarted = false;
      res.json({ id: reviewId, status: 'pending_review' });
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) { next(error); }
});

app.get('/api/account/reviewable-bookings', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const [bookings] = await pool.execute(
      `SELECT b.id bookingId, b.check_in checkIn, b.check_out checkOut, l.id listingId, l.title listingTitle,
        b.host_user_id agentId,
        COALESCE(NULLIF(TRIM(CONCAT(ap.first_name,' ',ap.last_name)),''),ag.email) agentName,
        lr.id listingReviewId, lr.status listingReviewStatus, lr.rating listingReviewRating,
        lr.comment listingReviewComment, ar.id agentReviewId, ar.status agentReviewStatus,
        ar.rating agentReviewRating, ar.comment agentReviewComment
       FROM bookings b
       JOIN listings l ON l.id=b.listing_id
       JOIN users ag ON ag.id=b.host_user_id
       LEFT JOIN user_profiles ap ON ap.user_id=ag.id
       LEFT JOIN reviews lr ON lr.booking_id=b.id AND lr.author_user_id=b.guest_user_id
       LEFT JOIN agent_reviews ar ON ar.booking_id=b.id AND ar.author_user_id=b.guest_user_id
       WHERE b.guest_user_id=? AND b.status="completed"
         AND l.owner_user_id<>? AND b.host_user_id<>?
       ORDER BY b.check_out DESC,b.id DESC LIMIT 100`,
      [req.session.user.id, req.session.user.id, req.session.user.id]
    );
    res.json({ bookings });
  } catch (error) { next(error); }
});

app.post('/api/agents/:id/reviews', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const targetAgentId = positiveId(req.params.id);
    const bookingId = positiveId(req.body.bookingId);
    const validation = validateReviewSubmission(req.body.rating, req.body.comment);
    if (!targetAgentId || !bookingId) return res.status(400).json({ error: 'Choose a completed booking and agent to review' });
    if (validation.error) return res.status(400).json({ error: validation.error });
    const [[booking]] = await pool.execute(
      `SELECT b.id, b.guest_user_id guestId, b.status bookingStatus,
        b.listing_id bookingListingId, l.owner_user_id ownerId,
        b.host_user_id bookingAgentId, l.agent_user_id assignedAgentId,
        l.title, COALESCE(NULLIF(TRIM(CONCAT(p.first_name,' ',p.last_name)),''),u.email) agentName
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       JOIN users u ON u.id=b.host_user_id
       LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE b.id=?`,
      [bookingId]
    );
    if (!booking || !isReviewBookingEligible({
      requesterUserId: req.session.user.id,
      guestUserId: booking.guestId,
      bookingStatus: booking.bookingStatus,
      bookingListingId: booking.bookingListingId,
      bookingAgentId: booking.bookingAgentId,
      assignedAgentId: booking.assignedAgentId,
      agentId: targetAgentId,
      ownerUserId: booking.ownerId,
    })) {
      return res.status(403).json({ error: 'A completed booking with this agent is required' });
    }
    const [result] = await pool.execute(
      'INSERT INTO agent_reviews (booking_id, author_user_id, agent_user_id, rating, comment) VALUES (?, ?, ?, ?, ?)',
      [bookingId, req.session.user.id, targetAgentId, validation.rating, validation.comment]
    );
    void notifyUser(targetAgentId, {
      type: 'agent_review_received',
      title: 'New guest review',
      body: `A guest submitted a review after staying at ${booking.title}.`,
      data: { reviewId: Number(result.insertId), bookingId }
    }).catch(error => console.error('Agent review notification failed:', error.message));
    res.status(201).json({ id: result.insertId, status: 'pending_review' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'You have already reviewed this agent for that stay' });
    next(error);
  }
});

app.patch('/api/agents/:id/reviews/:reviewId', requireAuth, requireRole('tenant'), async (req, res, next) => {
  try {
    const agentId = positiveId(req.params.id);
    const reviewId = positiveId(req.params.reviewId);
    const validation = validateReviewSubmission(req.body.rating, req.body.comment);
    if (!agentId || !reviewId) return res.status(400).json({ error: 'Choose a valid agent review' });
    if (validation.error) return res.status(400).json({ error: validation.error });
    const connection = await pool.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [[review]] = await connection.execute(
        `SELECT r.author_user_id authorUserId, b.id, b.guest_user_id guestId, b.status bookingStatus,
          b.listing_id bookingListingId, b.host_user_id bookingAgentId,
          l.owner_user_id ownerId, l.agent_user_id assignedAgentId
         FROM agent_reviews r
         JOIN bookings b ON b.id=r.booking_id
         JOIN listings l ON l.id=b.listing_id
         WHERE r.id=? AND r.agent_user_id=? FOR UPDATE`,
        [reviewId, agentId]
      );
      if (!review || !canEditReview({ requesterUserId: req.session.user.id, authorUserId: review.authorUserId })) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(404).json({ error: 'Your review was not found' });
      }
      if (!isReviewBookingEligible({
        requesterUserId: req.session.user.id,
        guestUserId: review.guestId,
        bookingStatus: review.bookingStatus,
        bookingListingId: review.bookingListingId,
        bookingAgentId: review.bookingAgentId,
        assignedAgentId: review.assignedAgentId,
        agentId,
        ownerUserId: review.ownerId,
      })) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(403).json({ error: 'Only the client with the completed booking can edit this review' });
      }
      await connection.execute(
        `UPDATE agent_reviews SET rating=?,comment=?,status='pending_review'
         WHERE id=? AND agent_user_id=? AND author_user_id=?`,
        [validation.rating, validation.comment, reviewId, agentId, req.session.user.id]
      );
      await audit(req, 'agent_review_updated', 'agent_review', reviewId, { agentId }, connection);
      await connection.commit();
      transactionStarted = false;
      res.json({ id: reviewId, status: 'pending_review' });
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) { next(error); }
});

app.post('/api/agents/:id/reviews/:reviewId/reply', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const agentId = positiveId(req.params.id);
    const reviewId = positiveId(req.params.reviewId);
    const validation = validateReviewReply(req.body?.reply);
    if (!agentId || !reviewId) return res.status(400).json({ error: 'Choose a valid agent and review' });
    if (validation.error) return res.status(400).json({ error: validation.error });
    if (!canReplyToAgentReview({ requesterUserId: agentOwnerId(req), agentUserId: agentId })) {
      return res.status(403).json({ error: 'Only this agent can respond to the review' });
    }
    const [result] = await pool.execute(
      `UPDATE agent_reviews SET agent_reply=?
       WHERE id=? AND agent_user_id=? AND status='published' AND agent_reply IS NULL`,
      [validation.reply, reviewId, agentId]
    );
    if (!result.affectedRows) {
      const [[review]] = await pool.execute(
        'SELECT agent_reply FROM agent_reviews WHERE id=? AND agent_user_id=? AND status="published"',
        [reviewId, agentId]
      );
      if (!review) return res.status(404).json({ error: 'Published review not found' });
      if (review.agent_reply) return res.status(409).json({ error: 'A response has already been published for this review' });
      return res.status(403).json({ error: 'Only this agent can respond to the review' });
    }
    await audit(req, 'agent_review_response_published', 'agent_review', reviewId, { agentId });
    res.status(201).json({ ok: true, reply: validation.reply });
  } catch (error) { next(error); }
});

app.post('/api/listings/:id/reviews/:reviewId/reply', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    const reviewId = positiveId(req.params.reviewId);
    const validation = validateReviewReply(req.body?.reply);
    if (!listingId || !reviewId) return res.status(400).json({ error: 'Choose a valid listing and review' });
    if (validation.error) return res.status(400).json({ error: validation.error });
    const [result] = await pool.execute(
      `UPDATE reviews r JOIN listings l ON l.id=r.listing_id
       SET r.host_reply=?
       WHERE r.id=? AND r.listing_id=? AND r.status='published'
         AND r.host_reply IS NULL
         AND (l.owner_user_id=? OR l.agent_user_id=?)`,
      [validation.reply, reviewId, listingId, agentOwnerId(req), agentOwnerId(req)]
    );
    if (!result.affectedRows) {
      const [[review]] = await pool.execute(
        'SELECT r.host_reply FROM reviews r WHERE r.id=? AND r.listing_id=? AND r.status="published"',
        [reviewId, listingId]
      );
      if (!review) return res.status(404).json({ error: 'Published review not found' });
      if (review.host_reply) return res.status(409).json({ error: 'A response has already been published for this review' });
      return res.status(403).json({ error: 'Only this listing’s owner or agent can respond' });
    }
    await audit(req, 'review_response_published', 'review', reviewId, { listingId });
    res.status(201).json({ ok: true, reply: validation.reply });
  } catch (error) { next(error); }
});

app.post('/api/listings/:id/geocode', requireAuth, requireAgentAccess('listings.manage'), async (req, res, next) => {
  try {
    const [rows] = await pool.execute('SELECT id, address_line1, neighborhood, city, region, country_code FROM listings WHERE id=? AND (owner_user_id=? OR agent_user_id=?)', [req.params.id, agentOwnerId(req), agentOwnerId(req)]);
    if (!rows[0]) return res.status(404).json({ error: 'Listing not found' });
    const listing = rows[0];
    const result = await geocodeAddress([listing.address_line1, listing.neighborhood, listing.city, listing.region, listing.country_code].filter(Boolean).join(', '));
    if (!result) return res.status(404).json({ error: 'Address could not be geocoded' });
    await pool.execute('UPDATE listings SET latitude=?, longitude=?, approximate_latitude=?, approximate_longitude=? WHERE id=?', [result.latitude, result.longitude, result.latitude, result.longitude, req.params.id]);
    await audit(req, 'listing_geocoded', 'listing', req.params.id, { provider: 'nominatim' });
    res.json(result);
  } catch (error) { next(error); }
});

app.post('/api/auth/mfa/setup', sensitiveActionLimiter, requireAuth, (req, res) => {
  const secret = generateSecret();
  req.session.mfaSecret = secret;
  res.json({ secret, otpauth: generateURI({ issuer: 'Makazi Go', label: String(req.session.user.id), secret }) });
});

app.post('/api/auth/mfa/enable', sensitiveActionLimiter, requireAuth, async (req, res, next) => {
  try {
    if (!req.session.mfaSecret || !(await verify({ token: req.body.code, secret: req.session.mfaSecret })).valid) return res.status(400).json({ error: 'Invalid MFA code' });
    await pool.execute('UPDATE users SET mfa_enabled=TRUE, mfa_secret_encrypted=? WHERE id=?', [encryptSecret(req.session.mfaSecret), req.session.user.id]);
    delete req.session.mfaSecret;
    req.session.user.mfaEnabled = true;
    await audit(req, 'mfa_enabled', 'user', req.session.user.id);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/auth/mfa/disable', sensitiveActionLimiter, requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const code = String(req.body.code || '');
    const [[account]] = await pool.query(
      'SELECT password_hash passwordHash, mfa_enabled mfaEnabled, mfa_secret_encrypted mfaSecretEncrypted FROM users WHERE id=?',
      [req.session.user.id]
    );
    if (!account?.mfaEnabled || !account.mfaSecretEncrypted) {
      return res.status(409).json({ error: 'Two-factor authentication is not enabled for this account.' });
    }
    if (!account.passwordHash || !(await bcrypt.compare(currentPassword, account.passwordHash))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (!(await verify({ token: code, secret: decryptSecret(account.mfaSecretEncrypted) })).valid) {
      return res.status(400).json({ error: 'Invalid authenticator code.' });
    }
    await pool.execute(
      'UPDATE users SET mfa_enabled=FALSE, mfa_secret_encrypted=NULL WHERE id=?',
      [req.session.user.id]
    );
    req.session.user.mfaEnabled = false;
    await audit(req, 'mfa_disabled', 'user', req.session.user.id);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

async function audit(req, action, entityType, entityId, metadata = {}, executor = pool) {
  await executor.execute(
    'INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, ip_address, user_agent, metadata) VALUES (?, ?, ?, ?, INET6_ATON(?), ?, ?)',
    [req.session.user?.id || null, action, entityType, entityId || null, req.ip, req.get('user-agent') || null, JSON.stringify(metadata)]
  );
}

app.post('/api/admin/gate', adminGateLimiter, async (req, res, next) => {
  try {
    if (!(await adminIpAllowed(req.ip))) return res.status(403).json({ error: 'This administrator network is not allowed' });
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const [[founderProfile]] = await pool.query('SELECT username,password_hash,display_name,email,phone,avatar_url FROM admin_founder_profile WHERE id=1');
    const expectedUsername = String(founderProfile ? founderProfile.username || '' : process.env.ADMIN_GATE_USERNAME || '');
    const passwordHash = String(founderProfile ? founderProfile.password_hash || '' : process.env.ADMIN_GATE_PASSWORD_HASH || '');
    if (!expectedUsername || !passwordHash || username.length > 120 || password.length > 200 || username !== expectedUsername || !(await bcrypt.compare(password, passwordHash))) {
      return res.status(401).json({ error: 'Invalid administrator credentials' });
    }
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.adminGate = true;
    const [firstName, ...lastNameParts] = String(founderProfile?.display_name || 'Kado Administrator').trim().split(/\s+/);
    req.session.user = {
      id: null,
      firstName: firstName || 'Founder',
      lastName: lastNameParts.join(' ') || 'Administrator',
      email: founderProfile?.email || null,
      phone: founderProfile?.phone || null,
      avatarUrl: founderProfile?.avatar_url || null,
      roles: ['administrator'],
      permissions: []
    };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    res.json({ ok: true, redirect: `${djangoAdminUrl}/admin/` });
  } catch (error) { next(error); }
});

app.post('/api/admin/profile/photo', requireAuth, requireAdminProfileAccess, upload.single('profilePic'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, WebP, or AVIF profile image' });
  const userId = positiveId(req.session.user?.id);
  let connection;
  try {
    const stored = await storeUserProfileImage(req.file, userId || 'founder-admin');
    connection = await pool.getConnection();
    await connection.beginTransaction();
    if (userId) {
      await persistProfileImageUrl(connection, userId, stored.url);
      await audit(req, 'admin_profile_photo_updated', 'user_profile', userId, {}, connection);
    } else {
      const [result] = await connection.execute(
        'UPDATE admin_founder_profile SET avatar_url=? WHERE id=1',
        [stored.url]
      );
      if (!result.affectedRows) {
        const error = new Error('The founder administrator profile is not configured in the database.');
        error.statusCode = 409;
        throw error;
      }
      await audit(req, 'admin_profile_photo_updated', 'admin_founder_profile', 1, {}, connection);
    }
    await connection.commit();
    req.session.user.avatarUrl = stored.url;
    req.session.user.profileImageUrl = stored.url;
    return res.json({ avatarUrl: stored.url, profileImageUrl: stored.url });
  } catch (error) {
    if (connection) await connection.rollback();
    return next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/admin/settings', requireAuth, requireAdminAccess('settings'), async (_req, res, next) => {
  try {
    const [settings, features, templates, rules] = await Promise.all([
      pool.query('SELECT setting_key, setting_value, updated_at FROM app_settings').then(([rows]) => rows),
      pool.query('SELECT feature_key, enabled, description, updated_at FROM feature_flags ORDER BY feature_key').then(([rows]) => rows),
      pool.query('SELECT template_key, subject, body, updated_at FROM email_templates ORDER BY template_key').then(([rows]) => rows),
      pool.query('SELECT id, rule_type, cidr, label, enabled, created_at FROM admin_ip_rules ORDER BY created_at DESC').then(([rows]) => rows)
    ]);
    res.json({ settings, features, templates, rules });
  } catch (error) { next(error); }
});

app.get('/api/admin/analytics', requireAuth, requireAdminAccess('analytics'), async (_req, res, next) => {
  try {
    res.json(await getGa4Analytics());
  } catch (error) {
    console.error('Admin analytics unavailable:', error.message);
    res.json({ available: false, error: 'Analytics data is temporarily unavailable.' });
  }
});

app.get('/api/admin/analytics/funnel', requireAuth, requireAdminAccess('analytics'), async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT event_name eventName, SUM(event_count) eventCount
       FROM analytics_funnel_daily
       WHERE event_date >= UTC_DATE() - INTERVAL 29 DAY
       GROUP BY event_name`
    );
    const totals = { search: 0, listing_view: 0, booking_start: 0, booking_request: 0 };
    for (const row of rows) totals[row.eventName] = Number(row.eventCount) || 0;
    res.json({ days: 30, totals });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/admin/settings', requireAuth, requireAdminAccess('settings'), async (req, res, next) => {
  try {
    const values = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : {};
    const allowed = Object.keys(adminSettingKeys);
    for (const key of allowed) {
      if (values[key] === undefined) continue;
      let value;
      if (key === 'maintenance_mode') {
        value = values[key] ? '1' : '0';
      } else {
        value = String(values[key]).trim().slice(0, 5000);
      }
      if (key === 'site_name' && (!value || value.length > 120)) return res.status(400).json({ error: 'Site name is required and must be shorter than 120 characters' });
      await pool.execute('INSERT INTO app_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value), updated_by=VALUES(updated_by)', [key, value, req.session.user.id || null]);
    }
    await loadRuntimeConfig();
    await audit(req, 'admin_settings_updated', 'app_settings', null, { keys: Object.keys(values).filter(key => allowed.includes(key)) });
    res.json({ ok: true, config: runtimeConfig });
  } catch (error) { next(error); }
});

app.patch('/api/admin/features/:featureKey', requireAuth, requireAdminAccess('settings'), async (req, res, next) => {
  try {
    const key = String(req.params.featureKey || '').trim().slice(0, 80);
    if (!/^[a-z0-9_]+$/.test(key)) return res.status(400).json({ error: 'Invalid feature key' });
    await pool.execute('UPDATE feature_flags SET enabled=?, updated_by=? WHERE feature_key=?', [req.body.enabled ? 1 : 0, req.session.user.id || null, key]);
    const [[feature]] = await pool.query('SELECT feature_key, enabled FROM feature_flags WHERE feature_key=?', [key]);
    if (!feature) return res.status(404).json({ error: 'Feature flag not found' });
    await audit(req, 'feature_flag_updated', 'feature_flag', null, { featureKey: key, enabled: Boolean(feature.enabled) });
    res.json({ ok: true, feature });
  } catch (error) { next(error); }
});

app.patch('/api/admin/email-templates/:templateKey', requireAuth, requireAdminAccess('settings'), async (req, res, next) => {
  try {
    const key = String(req.params.templateKey || '').trim().slice(0, 80);
    const subject = String(req.body.subject || '').trim().slice(0, 255);
    const body = String(req.body.body || '').trim().slice(0, 20000);
    if (!/^[a-z0-9_.-]+$/.test(key) || !subject || !body) return res.status(400).json({ error: 'Template key, subject, and body are required' });
    await pool.execute('INSERT INTO email_templates (template_key, subject, body, updated_by) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE subject=VALUES(subject), body=VALUES(body), updated_by=VALUES(updated_by)', [key, subject, body, req.session.user.id || null]);
    await audit(req, 'email_template_updated', 'email_template', null, { templateKey: key });
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/admin/ip-rules', requireAuth, requireAdminAccess('settings'), async (req, res, next) => {
  try {
    const type = ['allow', 'deny'].includes(req.body.ruleType) ? req.body.ruleType : null;
    const cidr = String(req.body.cidr || '').trim().slice(0, 64);
    const label = String(req.body.label || '').trim().slice(0, 120) || null;
    if (!type || !isValidIpNetwork(cidr)) return res.status(400).json({ error: 'Enter a valid IP address or CIDR range' });
    await pool.execute('INSERT INTO admin_ip_rules (rule_type, cidr, label, created_by) VALUES (?, ?, ?, ?)', [type, cidr, label, req.session.user.id || null]);
    await audit(req, 'admin_ip_rule_created', 'admin_ip_rule', null, { type, cidr });
    res.status(201).json({ ok: true });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That IP rule already exists' });
    next(error);
  }
});

app.delete('/api/admin/ip-rules/:id', requireAuth, requireAdminAccess('settings'), async (req, res, next) => {
  try {
    const [result] = await pool.execute('DELETE FROM admin_ip_rules WHERE id=?', [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'IP rule not found' });
    await audit(req, 'admin_ip_rule_deleted', 'admin_ip_rule', req.params.id);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post('/api/admin/admins', requireAuth, requireFounderAdminAccess, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const confirmationPassword = String(req.body.confirmationPassword || '');
    const password = String(req.body.password || '');
    const email = String(req.body.email || '').trim().toLowerCase();
    const username = String(req.body.username || '').trim().toLowerCase();
    const firstName = String(req.body.firstName || '').trim().slice(0, 80);
    const lastName = String(req.body.lastName || '').trim().slice(0, 80);
    const [[founderProfile]] = await pool.query('SELECT password_hash FROM admin_founder_profile WHERE id=1');
    const founderPasswordHash = founderProfile ? founderProfile.password_hash : process.env.ADMIN_GATE_PASSWORD_HASH;
    if (!founderPasswordHash || !(await bcrypt.compare(confirmationPassword, founderPasswordHash))) return res.status(403).json({ error: 'Enter your administrator password to confirm this change' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[a-z0-9._-]{3,120}$/.test(username) || !firstName || !lastName || !strongPassword(password)) return res.status(400).json({ error: 'Provide a valid username, name, email, and strong password' });
    await connection.beginTransaction();
    const [result] = await connection.execute('INSERT INTO users (username, email, password_hash, status, email_verified_at) VALUES (?, ?, ?, "active", UTC_TIMESTAMP())', [username, email, await bcrypt.hash(password, 12)]);
    await connection.execute('INSERT INTO user_profiles (user_id, first_name, last_name, avatar_url) VALUES (?, ?, ?, ?)', [result.insertId, firstName, lastName, DEFAULT_PROFILE_AVATAR]);
    await connection.execute('INSERT INTO user_roles (user_id, role_id, assigned_by) SELECT ?, id, ? FROM roles WHERE name="administrator"', [result.insertId, req.session.impersonator?.id || null]);
    await connection.execute('INSERT INTO admin_access_profiles (user_id, managed_by) VALUES (?, ?)', [result.insertId, req.session.impersonator?.id || null]);
    await connection.commit();
    await audit(req, 'administrator_created', 'user', result.insertId, { email, username });
    res.status(201).json({ ok: true, id: result.insertId });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'An account with that username or email already exists' });
    next(error);
  } finally { connection.release(); }
});

app.get('/api/admin/admin-access', requireAuth, requireFounderAdminAccess, async (_req, res, next) => {
  try {
    const [admins] = await pool.query(`
      SELECT u.id, u.username, u.email, u.status, u.mfa_enabled,
             COALESCE(p.display_name, CONCAT(p.first_name, ' ', p.last_name), u.email) name,
             ap.user_id IS NOT NULL has_access_profile
      FROM users u
      JOIN user_roles ur ON ur.user_id=u.id
      JOIN roles r ON r.id=ur.role_id AND r.name='administrator'
      LEFT JOIN user_profiles p ON p.user_id=u.id
      LEFT JOIN admin_access_profiles ap ON ap.user_id=u.id
      ORDER BY u.created_at DESC
    `);
    const [permissionRows] = await pool.query(
      'SELECT user_id, permission_key FROM admin_access_permissions'
    );
    const permissionsByAdmin = new Map();
    for (const row of permissionRows) {
      const current = permissionsByAdmin.get(Number(row.user_id)) || [];
      current.push(row.permission_key);
      permissionsByAdmin.set(Number(row.user_id), current);
    }
    res.json({
      features: ADMIN_ACCESS_FEATURES,
      admins: admins.map(admin => ({
        ...admin,
        id: Number(admin.id),
        mfa_enabled: Boolean(admin.mfa_enabled),
        has_access_profile: Boolean(admin.has_access_profile),
        permissions: permissionsByAdmin.get(Number(admin.id)) || [],
      })),
    });
  } catch (error) { next(error); }
});

app.patch('/api/admin/admin-access/:id', requireAuth, requireFounderAdminAccess, async (req, res, next) => {
  const adminId = positiveId(req.params.id);
  const requested = req.body?.permissions;
  if (!adminId || !Array.isArray(requested) || requested.some(feature => typeof feature !== 'string' || !ADMIN_ACCESS_FEATURES.includes(feature))) {
    return res.status(400).json({ error: 'Choose a valid administrator and supported feature permissions' });
  }
  const permissions = [...new Set(requested)];
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[admin]] = await connection.query(
      `SELECT u.id FROM users u
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id AND r.name='administrator'
       WHERE u.id=? FOR UPDATE`,
      [adminId]
    );
    if (!admin) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Administrator account not found' });
    }
    await connection.execute(
      'INSERT INTO admin_access_profiles (user_id, managed_by) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)',
      [adminId, req.session.user.id || null]
    );
    await connection.execute('DELETE FROM admin_access_permissions WHERE user_id=?', [adminId]);
    for (const feature of permissions) {
      await connection.execute(
        'INSERT INTO admin_access_permissions (user_id, permission_key, assigned_by) VALUES (?, ?, ?)',
        [adminId, feature, req.session.user.id || null]
      );
    }
    await audit(req, 'administrator_access_updated', 'user', adminId, { permissions }, connection);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true, id: adminId, permissions });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/admin/monetization-plans', requireAuth, requireAdminAccess('monetization'), async (_req, res, next) => {
  try {
    const [plans] = await pool.query(`
      SELECT id, plan_key, name, audience, description, price_amount, currency,
             billing_interval, features_json, is_enabled, updated_at
      FROM monetization_plans
      ORDER BY audience, price_amount, id
      LIMIT 200
    `);
    res.json({ plans });
  } catch (error) { next(error); }
});

app.post('/api/admin/monetization-plans', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  const id = req.body.id ? positiveId(req.body.id) : null;
  const planKey = String(req.body.planKey || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const audience = ['tenants', 'agents', 'agencies', 'developers', 'owners'].includes(req.body.audience) ? req.body.audience : null;
  const description = String(req.body.description || '').trim();
  const priceText = String(req.body.priceAmount ?? '').trim();
  const currency = String(req.body.currency || 'TZS').trim().toUpperCase();
  const billingInterval = ['monthly', 'yearly', 'one_time'].includes(req.body.billingInterval) ? req.body.billingInterval : null;
  const features = req.body.features;
  const isEnabled = req.body.isEnabled;
  if ((req.body.id && !id)
    || !/^[a-z0-9][a-z0-9_-]{0,59}$/.test(planKey)
    || !name || name.length > 100
    || !audience || !description || description.length > 1000
    || !/^[A-Z]{3}$/.test(currency)
    || !billingInterval
    || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(priceText)
    || !features || typeof features !== 'object' || Array.isArray(features)
    || typeof isEnabled !== 'boolean') {
    return res.status(400).json({ error: 'Provide valid plan details, price, features, and enabled state' });
  }
  if (!validateSubscriptionFeatures(audience, features)) {
    return res.status(400).json({ error: 'Tenant and owner plan feature limits must be non-negative whole numbers up to 10,000.' });
  }
  if (['tenants', 'owners'].includes(audience)
    && (currency !== 'TZS' || !Number.isSafeInteger(Number(priceText)))) {
    return res.status(400).json({ error: 'Tenant and owner subscription prices must be whole-number TZS amounts.' });
  }
  const featuresJson = JSON.stringify(features);
  if (featuresJson.length > 5000) return res.status(400).json({ error: 'Plan features must be a JSON object up to 5,000 characters' });

  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    if (['tenants', 'owners'].includes(audience) && Number(priceText) === 0 && !isEnabled) {
      const [[otherFreePlan]] = await connection.execute(
        `SELECT id FROM monetization_plans
         WHERE audience=? AND is_enabled=TRUE AND price_amount=0 AND (? IS NULL OR id<>?)
         LIMIT 1`,
        [audience, id, id]
      );
      if (!otherFreePlan) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(409).json({ error: 'Keep at least one enabled Freemium plan for each tenant or owner audience.' });
      }
    }
    let planId = id;
    if (planId) {
      const [[existing]] = await connection.query('SELECT id FROM monetization_plans WHERE id=? FOR UPDATE', [planId]);
      if (!existing) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(404).json({ error: 'Monetization plan not found' });
      }
      await connection.execute(
        `UPDATE monetization_plans SET plan_key=?, name=?, audience=?, description=?,
         price_amount=?, currency=?, billing_interval=?, features_json=?, is_enabled=?, updated_by=?
         WHERE id=?`,
        [planKey, name, audience, description, priceText, currency, billingInterval, featuresJson, isEnabled, req.session.user.id || null, planId]
      );
    } else {
      const [result] = await connection.execute(
        `INSERT INTO monetization_plans
         (plan_key, name, audience, description, price_amount, currency, billing_interval, features_json, is_enabled, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [planKey, name, audience, description, priceText, currency, billingInterval, featuresJson, isEnabled, req.session.user.id || null]
      );
      planId = result.insertId;
    }
    await audit(req, 'monetization_plan_saved', 'monetization_plan', planId, {
      planKey, audience, currency, billingInterval, enabled: isEnabled,
    }, connection);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true, id: Number(planId) });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A plan with that key already exists' });
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/admin/subscription-users', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  const search = String(req.query.search || '').trim().slice(0, 100);
  if (search.length < 2) return res.json({ users: [] });
  try {
    const searchTerm = `%${search}%`;
    const [users] = await pool.execute(
      `SELECT u.id, u.email, u.phone, u.status,
         p.first_name firstName, p.last_name lastName,
         COALESCE((SELECT GROUP_CONCAT(DISTINCT r.name ORDER BY r.name SEPARATOR ',')
           FROM user_roles ur JOIN roles r ON r.id=ur.role_id
           WHERE ur.user_id=u.id), '') roles
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE CAST(u.id AS CHAR)=? OR u.email LIKE ? OR u.phone LIKE ?
         OR p.first_name LIKE ? OR p.last_name LIKE ?
       ORDER BY CASE WHEN CAST(u.id AS CHAR)=? THEN 0 ELSE 1 END, u.id DESC
       LIMIT 50`,
      [search, searchTerm, searchTerm, searchTerm, searchTerm, search],
    );
    res.json({ users });
  } catch (error) { next(error); }
});

app.get('/api/admin/subscription-users/:userId', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  const userId = positiveId(req.params.userId);
  if (!userId) return res.status(400).json({ error: 'Choose a valid user.' });
  try {
    const [[user]] = await pool.execute(
      `SELECT u.id, u.email, u.phone, u.status,
         p.first_name firstName, p.last_name lastName,
         COALESCE((SELECT GROUP_CONCAT(DISTINCT r.name ORDER BY r.name SEPARATOR ',')
           FROM user_roles ur JOIN roles r ON r.id=ur.role_id
           WHERE ur.user_id=u.id), '') roles
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=?`,
      [userId],
    );
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const [subscriptions] = await pool.execute(
      `SELECT id, audience, plan_key planKey, plan_name planName, amount, currency,
         billing_interval billingInterval, status,
         COALESCE(subscription_status, status) lifecycleStatus,
         starts_at startsAt, expires_at expiresAt, grace_ends_at graceEndsAt,
         source, created_at createdAt
       FROM professional_subscriptions WHERE user_id=?
       ORDER BY created_at DESC, id DESC LIMIT 100`,
      [userId],
    );
    const subscriptionIds = subscriptions.map(subscription => Number(subscription.id));
    const payments = subscriptionIds.length
      ? (await pool.execute(
        `SELECT id, subscription_id subscriptionId, provider, payment_method method,
           provider_payment_id orderId, provider_reference reference, amount, currency,
           status, created_at createdAt, paid_at paidAt
         FROM payments WHERE subscription_id IN (${subscriptionIds.map(() => '?').join(',')})
         ORDER BY created_at DESC, id DESC`,
        subscriptionIds,
      ))[0]
      : [];
    const history = subscriptionIds.length
      ? (await pool.execute(
        `SELECT id, actor_user_id actorUserId, action, entity_id entityId,
           metadata, created_at createdAt
         FROM audit_logs WHERE entity_type='professional_subscription'
           AND entity_id IN (${subscriptionIds.map(() => '?').join(',')})
         ORDER BY created_at DESC, id DESC LIMIT 100`,
        subscriptionIds,
      ))[0]
      : [];
    res.json({
      user,
      entitlements: await getEntitlements(pool, userId),
      subscriptions: subscriptions.map(subscription => ({
        ...subscription,
        payments: payments.filter(payment => Number(payment.subscriptionId) === Number(subscription.id)),
      })),
      history,
    });
  } catch (error) { next(error); }
});

app.post('/api/admin/subscription-users/:userId/actions', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  const userId = positiveId(req.params.userId);
  const audience = ['owners', 'agents'].includes(req.body.audience) ? req.body.audience : null;
  const action = ['activate', 'extend', 'change_plan', 'cancel'].includes(req.body.action) ? req.body.action : null;
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (!userId || !audience || !action || !reason) {
    return res.status(400).json({ error: 'Choose a user, supported action and audience, and enter a reason.' });
  }
  if (action !== 'cancel' && !req.body.durationMonths && !req.body.endsAt) {
    return res.status(400).json({ error: 'Enter a duration in months or a custom end date.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await activateSubscription(connection, {
      userId,
      audience,
      action,
      planKey: req.body.planKey,
      durationMonths: req.body.durationMonths,
      endsAt: req.body.endsAt,
    });
    await audit(req, `subscription_admin_${action}`, 'professional_subscription',
      result.subscriptionId, {
        userId,
        audience,
        reason,
        before: result.before,
        after: result.after,
      }, connection);
    let isDowngrade = false;
    if (action === 'change_plan' && result.before?.id && result.after?.id) {
      const [[beforePlan]] = await connection.query('SELECT amount FROM professional_subscriptions WHERE id=?', [result.before.id]);
      const [[afterPlan]] = await connection.query('SELECT amount FROM professional_subscriptions WHERE id=?', [result.after.id]);
      isDowngrade = Boolean(beforePlan && afterPlan && Number(afterPlan.amount) < Number(beforePlan.amount));
    }
    await connection.commit();
    void notifyUser(userId, {
      type: action === 'cancel' ? 'subscription_cancelled'
        : action === 'extend' ? 'subscription_extended'
          : isDowngrade ? 'subscription_downgrade_applied' : 'subscription_activated',
      title: action === 'cancel' ? 'Your subscription was cancelled'
        : action === 'extend' ? 'Your subscription was extended'
          : isDowngrade ? 'Your plan was downgraded' : 'Your plan is active',
      body: `An administrator applied the requested subscription action. Reason: ${reason}`,
      data: { subscriptionId: result.subscriptionId, action, plan: result.after },
      channels: ['email', 'push'],
      dedupeKey: `admin-subscription:${result.subscriptionId}:${action}:${Date.now()}`
    }).catch(error => console.error('Admin subscription notification could not be queued:', error.message));
    void notifyAdministrators({
      type: 'admin_plan_change',
      title: 'An administrator changed a subscription',
      body: `Admin ${req.session.user.id} applied ${action} for user ${userId}.`,
      data: { adminId: req.session.user.id, userId, subscriptionId: result.subscriptionId, action, reason },
      channels: ['in_app']
    }).catch(error => console.error('Admin subscription audit notification could not be queued:', error.message));
    res.json({
      ok: true,
      ...result,
      entitlements: await getEntitlements(pool, userId),
    });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message });
    next(error);
  } finally { connection.release(); }
});

app.get('/api/admin/subscriptions', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  try {
    const where = [];
    const values = [];
    const audience = ['tenants', 'agents', 'agencies', 'developers', 'owners'].includes(req.query.audience)
      ? req.query.audience : null;
    const status = ['active', 'pending_payment', 'expired', 'cancelled', 'failed'].includes(req.query.status)
      ? req.query.status : null;
    const search = String(req.query.search || '').trim().slice(0, 100);
    if (audience) { where.push('ps.audience=?'); values.push(audience); }
    if (status) { where.push('ps.status=?'); values.push(status); }
    if (search) {
      where.push("(u.email LIKE ? OR CAST(ps.user_id AS CHAR)=? OR p.first_name LIKE ? OR p.last_name LIKE ?)");
      values.push(`%${search}%`, search, `%${search}%`, `%${search}%`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [subscriptions] = await pool.execute(
      `SELECT ps.id, ps.user_id userId, u.email, p.first_name firstName, p.last_name lastName,
        ps.audience, ps.plan_key planKey, ps.plan_name planName, ps.amount, ps.currency,
        ps.billing_interval billingInterval, ps.features_snapshot_json features,
        ps.status, ps.starts_at startsAt, ps.expires_at expiresAt, ps.created_at createdAt,
        (SELECT COUNT(*) FROM payments pay WHERE pay.subscription_id=ps.id) paymentCount
       FROM professional_subscriptions ps
       JOIN users u ON u.id=ps.user_id
       LEFT JOIN user_profiles p ON p.user_id=ps.user_id
       ${clause}
       ORDER BY ps.created_at DESC, ps.id DESC LIMIT 100`,
      values
    );
    res.json({ subscriptions });
  } catch (error) { next(error); }
});

app.get('/api/admin/subscriptions/:id', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  try {
    const id = positiveId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid subscription.' });
    const [[subscription]] = await pool.execute(
      `SELECT ps.id, ps.user_id userId, u.email, u.status userStatus,
        p.first_name firstName, p.last_name lastName, ps.audience, ps.plan_key planKey,
        ps.plan_name planName, ps.amount, ps.currency, ps.billing_interval billingInterval,
        ps.features_snapshot_json features, ps.status, ps.starts_at startsAt,
        ps.expires_at expiresAt, ps.created_at createdAt
       FROM professional_subscriptions ps
       JOIN users u ON u.id=ps.user_id
       LEFT JOIN user_profiles p ON p.user_id=ps.user_id
       WHERE ps.id=? LIMIT 1`,
      [id]
    );
    if (!subscription) return res.status(404).json({ error: 'Subscription not found.' });
    const [payments] = await pool.execute(
      `SELECT id, provider, payment_method method, provider_payment_id orderId,
        provider_reference reference, amount, currency, status, checkout_url checkoutUrl,
        created_at createdAt, paid_at paidAt
       FROM payments WHERE subscription_id=? ORDER BY created_at DESC, id DESC`,
      [id]
    );
    res.json({ subscription, payments });
  } catch (error) { next(error); }
});

app.post('/api/admin/subscriptions/:id/status', requireAuth, requireAdminAccess('monetization'), async (req, res, next) => {
  const id = positiveId(req.params.id);
  const status = ['active', 'grace', 'cancelled', 'expired'].includes(req.body.status) ? req.body.status : null;
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (!id || !status) return res.status(400).json({ error: 'Choose a valid subscription status.' });
  if (!reason) return res.status(400).json({ error: 'Enter a reason for this manual subscription change.' });
  let graceEndsAt = null;
  if (status === 'grace') {
    const parsedGraceEnd = new Date(req.body.graceEndsAt);
    if (!Number.isFinite(parsedGraceEnd.getTime()) || parsedGraceEnd <= new Date()) {
      return res.status(400).json({ error: 'A future grace end date is required.' });
    }
    graceEndsAt = parsedGraceEnd.toISOString().slice(0, 19).replace('T', ' ');
  }
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[subject]] = await connection.execute(
      'SELECT user_id userId FROM professional_subscriptions WHERE id=?',
      [id],
    );
    if (!subject) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Subscription not found.' });
    }
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [subject.userId]);
    const [[subscription]] = await connection.execute(
      `SELECT id, user_id userId, audience, billing_interval billingInterval,
        plan_key planKey, plan_name planName, amount, expires_at expiresAt,
        status currentStatus, subscription_status lifecycleStatus
       FROM professional_subscriptions WHERE id=? FOR UPDATE`,
      [id]
    );
    if (!subscription) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Subscription not found.' });
    }
    if (status === 'active') {
      if (subscription.currentStatus === 'pending_payment') {
        const [[successfulPayment]] = await connection.execute(
          "SELECT id FROM payments WHERE subscription_id=? AND status='succeeded' LIMIT 1",
          [id]
        );
        if (Number(subscription.amount) !== 0 && !successfulPayment) {
          await connection.rollback();
          transactionStarted = false;
          return res.status(409).json({ error: 'A paid subscription can only be activated after a verified successful payment.' });
        }
      } else if (subscription.currentStatus !== 'active' && subscription.currentStatus !== 'expired') {
        await connection.rollback();
        transactionStarted = false;
        return res.status(409).json({ error: 'Only a Freemium, expired, or payment-verified subscription can be activated.' });
      }
      await connection.execute(
        `UPDATE professional_subscriptions
         SET status='expired', subscription_status='expired', grace_ends_at=NULL
         WHERE user_id=? AND audience=? AND status='active' AND id<>?`,
        [subscription.userId, subscription.audience, id]
      );
      const source = subscription.currentStatus === 'pending_payment' && Number(subscription.amount) > 0
        ? 'payment'
        : 'admin';
      await connection.execute(
        `UPDATE professional_subscriptions
         SET status='active', subscription_status='active',
           source=?,
           starts_at=UTC_TIMESTAMP(), grace_ends_at=NULL,
           expires_at=CASE billing_interval
             WHEN 'monthly' THEN DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 MONTH)
             WHEN 'yearly' THEN DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 YEAR)
             ELSE NULL END
         WHERE id=?`,
        [source, id]
      );
    } else {
      if (subscription.currentStatus === 'pending_payment') {
        await connection.rollback();
        transactionStarted = false;
        return res.status(409).json({ error: 'Resolve or verify the payment before changing a pending subscription.' });
      }
      await connection.execute(
        `UPDATE professional_subscriptions
         SET status=?, subscription_status=?, source='admin', grace_ends_at=?
         WHERE id=?`,
        [status === 'grace' ? 'active' : status, status, graceEndsAt, id],
      );
    }
    await audit(req, `subscription_${status}`, 'professional_subscription', id, {
      userId: Number(subscription.userId),
      audience: subscription.audience,
      previousStatus: subscription.lifecycleStatus || subscription.currentStatus,
      reason,
      graceEndsAt,
      before: {
        planKey: subscription.planKey,
        planName: subscription.planName,
        status: subscription.lifecycleStatus || subscription.currentStatus,
        expiresAt: subscription.expiresAt,
      },
      after: { planKey: subscription.planKey, planName: subscription.planName, status, graceEndsAt },
    }, connection);
    await connection.commit();
    transactionStarted = false;
    const userEvent = status === 'grace' ? 'subscription_grace_started'
      : status === 'active' ? 'subscription_activated'
        : status === 'expired' ? 'subscription_expired' : 'subscription_cancelled';
    void notifyUser(subscription.userId, {
      type: userEvent,
      title: status === 'grace' ? 'Your plan is in its grace period'
        : status === 'active' ? 'Your Makazi Go plan is active'
          : status === 'expired' ? 'Your Makazi Go plan has expired' : 'Your subscription was cancelled',
      body: status === 'grace'
        ? `Your paid limits remain available until ${graceEndsAt}. Existing published listings stay visible afterward; the free-plan limit applies when adding listings. Reason: ${reason}`
        : `An administrator changed your subscription status to ${status}. Reason: ${reason}`,
      data: { subscriptionId: id, graceEndsAt, reason },
      channels: ['email', 'push'],
      dedupeKey: `admin-subscription-status:${id}:${status}:${Date.now()}`
    }).catch(error => console.error('Admin subscription status notification could not be queued:', error.message));
    void notifyAdministrators({
      type: 'admin_plan_change',
      title: 'An administrator changed a subscription',
      body: `Admin ${req.session.user.id} changed subscription ${id} to ${status}.`,
      data: { adminId: req.session.user.id, userId: Number(subscription.userId), subscriptionId: id, status, reason },
      channels: ['in_app']
    }).catch(error => console.error('Admin subscription audit notification could not be queued:', error.message));
    res.json({ ok: true, id, status });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/admin/announcements', requireAuth, requireAdminAccess('settings'), async (_req, res, next) => {
  try { const [announcements] = await pool.query('SELECT id, title, body, audience, status, scheduled_for, published_at, created_at FROM announcements ORDER BY created_at DESC LIMIT 100'); res.json({ announcements }); } catch (error) { next(error); }
});

app.post('/api/admin/announcements', requireAuth, requireAdminAccess('settings'), async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim().slice(0, 180);
    const body = String(req.body.body || '').trim().slice(0, 5000);
    const audience = ['all', 'tenants', 'agents', 'administrators'].includes(req.body.audience) ? req.body.audience : 'all';
    const publishNow = req.body.publishNow === true;
    if (!title || !body) return res.status(400).json({ error: 'Announcement title and message are required' });
    const [result] = await pool.execute('INSERT INTO announcements (title, body, audience, status, scheduled_for, published_at, created_by) VALUES (?, ?, ?, ?, ?, IF(?="published", UTC_TIMESTAMP(), NULL), ?)', [title, body, audience, publishNow ? 'published' : 'scheduled', publishNow ? new Date() : req.body.scheduledFor || null, publishNow ? 'published' : 'scheduled', req.session.user.id || null]);
    if (publishNow) await deliverAnnouncement(result.insertId, title, body, audience);
    await audit(req, publishNow ? 'announcement_published' : 'announcement_scheduled', 'announcement', result.insertId, { audience });
    res.status(201).json({ ok: true, id: result.insertId });
  } catch (error) { next(error); }
});

async function deliverAnnouncement(id, title, body, audience) {
  const roleClause = audience === 'all' ? '' : 'JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id AND r.name=?';
  const params = audience === 'all' ? [] : [audience.slice(0, -1)];
  const [users] = await pool.query(`SELECT DISTINCT u.id FROM users u ${roleClause} WHERE u.status='active'`, params);
  await Promise.all(users.map(user => notifyUser(user.id, { type: 'announcement', title, body, data: { announcementId: id } })));
}

app.get('/api/admin/insights', requireAuth, requireAdminAccess('analytics'), async (_req, res, next) => {
  try {
    const [[summary]] = await pool.query(`SELECT (SELECT COUNT(*) FROM users WHERE created_at>=UTC_DATE()) newUsersToday, (SELECT COUNT(*) FROM users WHERE created_at>=DATE_SUB(UTC_DATE(),INTERVAL 30 DAY)) newUsers30Days, (SELECT COUNT(*) FROM bookings WHERE created_at>=DATE_SUB(UTC_DATE(),INTERVAL 30 DAY)) bookings30Days, (SELECT COUNT(*) FROM listings WHERE status='published') publishedListings`);
    const [security] = await pool.query(`SELECT event_type, COUNT(*) count FROM security_events WHERE created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 HOUR) GROUP BY event_type`);
    res.json({ summary, security });
  } catch (error) { next(error); }
});

app.post('/api/admin/users/:id/impersonate', requireAuth, requireFounderAdminAccess, async (req, res, next) => {
  try {
    const [[target]] = await pool.query('SELECT u.id, p.first_name firstName, p.last_name lastName, GROUP_CONCAT(r.name) roles FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.id=? AND u.status="active" GROUP BY u.id', [req.params.id]);
    if (!target || Number(target.id) === Number(req.session.user.id)) return res.status(404).json({ error: 'Active user not found' });
    const administrator = { id: req.session.user.id, firstName: req.session.user.firstName, lastName: req.session.user.lastName, roles: ['administrator'] };
    await audit(req, 'admin_impersonation_started', 'user', target.id, { administratorId: administrator.id });
    req.session.impersonator = administrator;
    req.session.user = { id: target.id, firstName: target.firstName || '', lastName: target.lastName || '', roles: target.roles ? target.roles.split(',') : [] };
    res.json({ ok: true, redirect: '/' });
  } catch (error) { next(error); }
});

app.post('/api/admin/impersonation/stop', requireAuth, async (req, res, next) => {
  try {
    if (!req.session.impersonator) return res.status(400).json({ error: 'No impersonation session is active' });
    const administrator = req.session.impersonator;
    req.session.user = administrator;
    delete req.session.impersonator;
    res.json({ ok: true, redirect: `${djangoAdminUrl}/admin/` });
  } catch (error) { next(error); }
});

app.get('/api/admin/overview', requireAuth, requireAdminAccess('overview'), async (_req, res, next) => {
  try {
    const unavailableMetrics = [];
    const count = async (metric, query) => {
      try {
        const [[row]] = await pool.query(query);
        return Number(Object.values(row || {})[0] || 0);
      } catch (error) {
        console.warn('Admin overview count unavailable:', error.code || error.message);
        unavailableMetrics.push(metric);
        return 0;
      }
    };
    const stats = {
      totalUsers: await count('totalUsers', "SELECT COUNT(*) FROM users WHERE status != 'deleted'"),
      activeUsers: await count('activeUsers', "SELECT COUNT(*) FROM users WHERE status='active'"),
      suspendedUsers: await count('suspendedUsers', "SELECT COUNT(*) FROM users WHERE status='suspended'"),
      activeAgents: await count('activeAgents', "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users u ON u.id=ur.user_id WHERE r.name='agent' AND u.status='active'"),
      activeTenants: await count('activeTenants', "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users u ON u.id=ur.user_id WHERE r.name='tenant' AND u.status='active'"),
      activeSubagents: await count('activeSubagents', "SELECT COUNT(*) FROM agent_subaccounts sa JOIN users u ON u.id=sa.subagent_user_id WHERE sa.status='active' AND u.status='active'"),
      activeListings: await count('activeListings', "SELECT COUNT(*) FROM listings WHERE status='published'"),
      listingsNeedingReview: await count('listingsNeedingReview', "SELECT COUNT(*) FROM listings WHERE status IN ('pending_review','draft')"),
      pendingVerifications: await count('pendingVerifications', "SELECT COUNT(*) FROM identity_verifications WHERE status='pending'"),
      pendingBookings: await count('pendingBookings', "SELECT COUNT(*) FROM bookings WHERE status='pending'"),
      unreadNotifications: await count('unreadNotifications', 'SELECT COUNT(*) FROM notifications WHERE read_at IS NULL'),
      todaysBookings: await count('todaysBookings', 'SELECT COUNT(*) FROM bookings WHERE created_at >= UTC_DATE()'),
      grossBookingVolume: await count('grossBookingVolume', "SELECT COALESCE(SUM(total_amount),0) FROM bookings WHERE status IN ('confirmed','completed')"),
      todaysAuditEvents: await count('todaysAuditEvents', 'SELECT COUNT(*) FROM audit_logs WHERE created_at >= UTC_DATE()')
    };
    res.json({ ...stats, unavailableMetrics });
  } catch (error) { next(error); }
});

app.get('/api/admin/users', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim();
    const status = ['pending', 'active', 'suspended', 'deleted'].includes(req.query.status) ? req.query.status : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const offset = Math.min(Math.max(Math.floor(Number(req.query.offset) || 0), 0), 1_000_000);
    const params = [];
    const where = [];
    if (query) {
      where.push('(u.email LIKE ? OR u.phone LIKE ? OR p.first_name LIKE ? OR p.last_name LIKE ?)');
      const term = `%${query}%`;
      params.push(term, term, term, term);
    }
    if (status) { where.push('u.status=?'); params.push(status); }
    const [users] = await pool.query(`
      SELECT u.id, u.email, u.phone, u.status, u.mfa_enabled, u.email_verified_at, u.last_login_at, u.created_at,
             p.first_name, p.last_name, p.avatar_url,
             (SELECT COALESCE(GROUP_CONCAT(DISTINCT r.name ORDER BY r.name SEPARATOR ', '), '')
              FROM user_roles ur
              JOIN roles r ON r.id=ur.role_id
              WHERE ur.user_id=u.id) roles
      FROM users u
      LEFT JOIN user_profiles p ON p.user_id=u.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `, params);
    res.json({ users });
  } catch (error) { next(error); }
});

app.get('/api/admin/users/:id', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  const userId = positiveId(req.params.id);
  if (!userId) return res.status(400).json({ error: 'Invalid user ID' });
  try {
    const [[account]] = await pool.query(
      `SELECT u.id, u.username, u.email, u.phone, u.status, u.email_verified_at emailVerifiedAt,
              u.phone_verified_at phoneVerifiedAt, u.mfa_enabled mfaEnabled, u.last_login_at lastLoginAt,
              u.created_at createdAt, u.updated_at updatedAt, u.deleted_at deletedAt,
              p.first_name firstName, p.last_name lastName, p.display_name displayName,
              p.avatar_url avatarUrl, p.bio, p.preferred_language preferredLanguage,
              p.preferred_currency preferredCurrency, p.timezone, p.address_line1 addressLine1,
              p.address_line2 addressLine2, p.city, p.country_code countryCode,
              ap.phone agentPhone, ap.bio agentBio, ap.agency_name agencyName,
              COALESCE((SELECT GROUP_CONCAT(DISTINCT r.name ORDER BY r.name SEPARATOR ', ')
                        FROM user_roles ur
                        JOIN roles r ON r.id=ur.role_id
                        WHERE ur.user_id=u.id), '') roles,
              (SELECT COUNT(*) FROM listings l WHERE l.owner_user_id=u.id OR l.agent_user_id=u.id) listingCount,
              (SELECT COUNT(*) FROM bookings b WHERE b.guest_user_id=u.id OR b.host_user_id=u.id) bookingCount,
              (SELECT iv.status FROM identity_verifications iv WHERE iv.user_id=u.id ORDER BY iv.created_at DESC LIMIT 1) identityVerificationStatus,
              (SELECT iv.document_type FROM identity_verifications iv WHERE iv.user_id=u.id ORDER BY iv.created_at DESC LIMIT 1) identityDocumentType,
              (SELECT iv.document_last4 FROM identity_verifications iv WHERE iv.user_id=u.id ORDER BY iv.created_at DESC LIMIT 1) identityDocumentLast4
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN agent_profiles ap ON ap.user_id=u.id
       WHERE u.id=?
       LIMIT 1`,
      [userId],
    );
    if (!account) return res.status(404).json({ error: 'User not found' });
    const [[userActivity], [actorActivity]] = await Promise.all([
      pool.query(
        `SELECT id activityId, action, entity_type entityType, entity_id entityId, created_at createdAt
       FROM audit_logs
       WHERE entity_type='user' AND entity_id=?
       ORDER BY created_at DESC, id DESC LIMIT 30`,
        [userId],
      ),
      pool.query(
        `SELECT id activityId, action, entity_type entityType, entity_id entityId, created_at createdAt
       FROM audit_logs
       WHERE actor_user_id=?
       ORDER BY created_at DESC, id DESC LIMIT 30`,
        [userId],
      ),
    ]);
    const uniqueActivity = new Map();
    for (const item of [...userActivity, ...actorActivity]) {
      uniqueActivity.set(item.activityId, item);
    }
    const activity = [...uniqueActivity.values()]
      .sort((left, right) => {
        const timeDifference = new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
        return timeDifference || Number(right.activityId) - Number(left.activityId);
      })
      .slice(0, 30)
      .map(({ action, entityType, entityId, createdAt }) => ({ action, entityType, entityId, createdAt }));
    const roles = String(account.roles || '').split(',').map(role => role.trim()).filter(Boolean);
    const ownerOrganizations = roles.includes('property_owner')
      ? await getOwnerOrganizationsData(pool, userId)
      : { organizations: [] };
    res.json({
      user: {
        ...account,
        roles,
        ownerOrganizations: ownerOrganizations.organizations,
      },
      activity,
    });
  } catch (error) { next(error); }
});

app.delete('/api/admin/users/:id', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  const userId = positiveId(req.params.id);
  if (!userId) return res.status(400).json({ error: 'Invalid user ID' });
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[adminRole]] = await connection.query('SELECT id FROM roles WHERE name="administrator"');
    const [[target]] = await connection.query(
      `SELECT u.id,u.email, EXISTS(
         SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role_id=?
       ) isAdministrator FROM users u WHERE u.id=? FOR UPDATE`,
      [adminRole?.id || 0, userId],
    );
    if (!target) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'User not found' });
    }
    if (target.isAdministrator && !req.session.adminGate) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(403).json({ error: 'Only the founder administrator can permanently delete administrator accounts' });
    }
    await purgeUserAccount(connection, userId);
    await sessionStore.destroyUserSessions(userId, connection);
    await audit(req, 'user_permanently_deleted', 'user', userId, {}, connection);
    await connection.commit();
    transactionStarted = false;
    void queueEmail({
      to: target.email,
      type: 'account_deleted',
      subject: 'Your Makazi Go account was deleted',
      text: 'Your Makazi Go account has been permanently deleted by an authorized administrator. If you believe this was a mistake, contact support.'
    }).catch(error => console.error('Account deletion confirmation could not be queued:', error.message));
    res.json({ ok: true, id: userId });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/admin/listings', requireAuth, requireAdminAccess('listings'), async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim();
    const status = ['draft', 'pending_review', 'published', 'unpublished', 'rejected', 'archived'].includes(req.query.status) ? req.query.status : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const params = [];
    const where = [];
    if (query) { where.push('(l.title LIKE ? OR l.city LIKE ? OR l.neighborhood LIKE ?)'); const term = `%${query}%`; params.push(term, term, term); }
    if (status) { where.push('l.status=?'); params.push(status); }
    const sortMap = { recent: 'l.updated_at DESC', oldest: 'l.created_at ASC', title: 'l.title ASC', status: 'l.status ASC' };
    const sort = sortMap[String(req.query.sort)] || 'l.updated_at DESC';
    const [listings] = await pool.query(`
      SELECT l.id, l.title, l.city, l.status, l.currency, l.nightly_price, l.monthly_price,
             (SELECT lm.public_url FROM listing_media lm
              WHERE lm.listing_id=l.id
              ORDER BY lm.is_cover DESC, lm.sort_order ASC, lm.id ASC
              LIMIT 1) cover_url,
             l.created_at, l.updated_at, u.id owner_id, COALESCE(p.display_name, CONCAT(p.first_name, ' ', p.last_name), u.email) owner_name
      FROM listings l
      JOIN users u ON u.id=l.owner_user_id
      LEFT JOIN user_profiles p ON p.user_id=u.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${sort}
      LIMIT ${limit}
    `, params);
    res.json({ listings });
  } catch (error) { next(error); }
});

app.get('/api/admin/posts', requireAuth, requireAdminAccess('posts'), async (req, res, next) => {
  try {
    const status = ['draft','pending_review','published','unpublished','rejected','archived'].includes(req.query.status) ? req.query.status : null;
    const sortMap = { recent: 'created_at DESC', oldest: 'created_at ASC', title: 'title ASC', engagement: 'engagement DESC' };
    const sort = sortMap[String(req.query.sort)] || 'l.created_at DESC';
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const params = [];
    const where = [];
    if (status && ['draft','pending_review','published'].includes(status)) { where.push('po.status=?'); params.push(status); }
    if (req.query.q) { where.push('(l.title LIKE ? OR l.city LIKE ? OR CONCAT(p.first_name," ",p.last_name) LIKE ?)'); const q=`%${String(req.query.q).slice(0,100)}%`; params.push(q,q,q); }
    const [posts] = await pool.query(
      `SELECT po.id post_id,po.listing_id listing_id,po.post_type,po.caption,po.amenity_tags,l.title,l.city,po.status,po.created_at,po.created_at updated_at,
        COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) agent_name,
        COALESCE(lk.likes,0) likes,COALESCE(vw.views,0) views,
        (COALESCE(lk.likes,0)*3+COALESCE(vw.views,0)) engagement
       FROM posts po JOIN listings l ON l.id=po.listing_id JOIN users u ON u.id=l.agent_user_id
       LEFT JOIN user_profiles p ON p.user_id=u.id
       LEFT JOIN (SELECT listing_id,COUNT(*) likes FROM listing_likes GROUP BY listing_id) lk ON lk.listing_id=l.id
       LEFT JOIN (SELECT listing_id,COUNT(*) views FROM listing_views GROUP BY listing_id) vw ON vw.listing_id=l.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${sort.replace('l.', '')} LIMIT ${limit}`, params);
    res.json({ posts });
  } catch (error) {
    if (error.code !== 'ER_NO_SUCH_TABLE') return next(error);
    try {
      const [posts] = await pool.query(
        `SELECT NULL post_id,l.id listing_id,l.title,l.city,l.status,l.created_at,l.updated_at,
          COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) agent_name,
          COALESCE(lk.likes,0) likes,COALESCE(vw.views,0) views,(COALESCE(lk.likes,0)*3+COALESCE(vw.views,0)) engagement
         FROM listings l JOIN users u ON u.id=l.agent_user_id LEFT JOIN user_profiles p ON p.user_id=u.id
         LEFT JOIN (SELECT listing_id,COUNT(*) likes FROM listing_likes GROUP BY listing_id) lk ON lk.listing_id=l.id
         LEFT JOIN (SELECT listing_id,COUNT(*) views FROM listing_views GROUP BY listing_id) vw ON vw.listing_id=l.id
         ORDER BY l.created_at DESC LIMIT 200`
      );
      return res.json({ posts });
    } catch (fallbackError) { next(fallbackError); }
  }
});

app.post('/api/admin/posts/:id/moderation', requireAuth, requireAdminAccess('posts'), async (req, res, next) => {
  try {
    const status = ['draft', 'pending_review', 'published'].includes(req.body?.status) ? req.body.status : null;
    if (!status) return res.status(400).json({ error: 'Choose a valid post status' });
    const [result] = await pool.execute('UPDATE posts SET status=? WHERE id=?', [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Post not found' });
    await audit(req, `post_${status}`, 'post', req.params.id);
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

app.get('/api/admin/agents', requireAuth, requireAdminAccess('agents'), async (_req, res, next) => {
  try {
    const [agents] = await pool.query(`SELECT u.id,COALESCE(p.display_name,CONCAT(p.first_name,' ',p.last_name),u.email) name,
      u.email,ab.badge_label badgeLabel,ab.expires_at badgeExpiresAt
      FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
      LEFT JOIN user_profiles p ON p.user_id=u.id
      LEFT JOIN agent_badges ab ON ab.agent_user_id=u.id AND ab.starts_at<=UTC_TIMESTAMP() AND (ab.expires_at IS NULL OR ab.expires_at>UTC_TIMESTAMP())
      WHERE r.name='agent' AND u.status='active' ORDER BY name`);
    res.json({ agents });
  } catch (error) { next(error); }
});

app.post('/api/admin/agents/:id/badge', requireAuth, requireAdminAccess('badges'), async (req, res, next) => {
  try {
    const duration = String(req.body.duration || '30');
    const days = duration === 'forever' ? null : Number(duration);
    if (days !== null && ![7,30,90,365].includes(days)) return res.status(400).json({ error: 'Choose a supported badge duration' });
    const label = String(req.body.label || 'Featured agent').trim().slice(0,80) || 'Featured agent';
    const [[agent]] = await pool.query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=? AND r.name='agent' AND u.status='active'`, [req.params.id]);
    if (!agent) return res.status(404).json({ error: 'Active agent not found' });
    await pool.execute('UPDATE agent_badges SET expires_at=UTC_TIMESTAMP() WHERE agent_user_id=? AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())', [agent.id]);
    await pool.execute('INSERT INTO agent_badges (agent_user_id,badge_label,starts_at,expires_at,assigned_by) VALUES (?, ?, UTC_TIMESTAMP(), ?, ?)', [agent.id,label,days === null ? null : new Date(Date.now()+days*86400000),req.session.user.id || null]);
    await audit(req, 'agent_badge_assigned', 'user', agent.id, { label, duration });
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.delete('/api/admin/agents/:id/badge', requireAuth, requireAdminAccess('badges'), async (req, res, next) => {
  try {
    const agentId = positiveId(req.params.id);
    if (!agentId) return res.status(400).json({ error: 'Choose a valid agent' });
    const [result] = await pool.execute(
      'UPDATE agent_badges SET expires_at=UTC_TIMESTAMP() WHERE agent_user_id=? AND starts_at<=UTC_TIMESTAMP() AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())',
      [agentId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Active agent badge not found' });
    await audit(req, 'agent_badge_removed', 'user', agentId);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get('/api/admin/businesses', requireAuth, requireAdminAccess('businesses'), async (req, res, next) => {
  try {
    const status = ['pending', 'verified', 'rejected'].includes(req.query.status) ? req.query.status : null;
    const params = [];
    const where = ["b.business_type IN ('owner','agency','developer')"];
    if (status) {
      where.push('b.status=?');
      params.push(status);
    }
    const [rows] = await pool.query(`
      SELECT b.id, b.business_type, b.legal_name, b.registration_number, b.license_number,
             b.tax_identifier, b.country_code, b.status, b.direct_publish_enabled directPublishEnabled,
             b.public_profile_enabled publicProfileEnabled,
             b.created_at, b.updated_at,
             u.id owner_user_id, u.email,
             COALESCE(p.display_name, CONCAT(p.first_name, ' ', p.last_name), u.email) owner_name,
             (SELECT iv.status FROM identity_verifications iv WHERE iv.user_id=u.id ORDER BY iv.created_at DESC,iv.id DESC LIMIT 1) identityStatus,
             (SELECT iv.expires_at FROM identity_verifications iv WHERE iv.user_id=u.id ORDER BY iv.created_at DESC,iv.id DESC LIMIT 1) identityExpiresAt
      FROM businesses b
      JOIN users u ON u.id=b.owner_user_id
      LEFT JOIN user_profiles p ON p.user_id=u.id
      WHERE ${where.join(' AND ')}
      ORDER BY b.status='pending' DESC, b.created_at DESC
      LIMIT 200
    `, params);
    const businessIds = rows.map(business => Number(business.id));
    const documents = businessIds.length
      ? (await pool.query(
        `SELECT id, business_id, document_type, original_filename, created_at
         FROM business_documents WHERE is_current=TRUE
         AND business_id IN (${businessIds.map(() => '?').join(',')})
         ORDER BY created_at DESC`,
        businessIds
      ))[0]
      : [];
    res.json({
      businesses: rows.map(business => ({
        ...business,
        directPublishEnabled: business.directPublishEnabled === true || business.directPublishEnabled === 1,
        publicProfileEnabled: business.publicProfileEnabled === true || business.publicProfileEnabled === 1,
        documents: documents.filter(document => Number(document.business_id) === Number(business.id)).map(document => ({
          id: Number(document.id),
          documentType: document.document_type,
          filename: document.original_filename,
          createdAt: document.created_at
        }))
      }))
    });
  } catch (error) { next(error); }
});

app.post('/api/admin/businesses/:id/decision', requireAuth, requireAdminAccess('businesses'), async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  const status = ['verified', 'rejected'].includes(req.body.status) ? req.body.status : null;
  const reason = String(req.body.reason || '').trim().slice(0, 500);
  if (!businessId || !status) return res.status(400).json({ error: 'Choose a valid organization review decision' });
  if (status === 'rejected' && !reason) return res.status(400).json({ error: 'Enter a reason when rejecting an organization' });
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[business]] = await connection.query(
      "SELECT id, business_type, owner_user_id, legal_name FROM businesses WHERE id=? AND business_type IN ('owner','agency','developer') FOR UPDATE",
      [businessId]
    );
    if (!business) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Organization application not found' });
    }
    if (business.business_type === 'owner' && status === 'verified') {
      const ownerData = await getOwnerOrganizationData(connection, business.owner_user_id, business.id);
      if (!canEnableOwnerDirectPublishing({
        businessType: business.business_type,
        businessStatus: status,
        identityStatus: ownerData.identity.status,
        identityExpiresAt: ownerData.identity.expiresAt,
        documentTypes: ownerData.business?.documents.map(document => document.documentType) || []
      })) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(409).json({ error: 'Approve the owner identity and review all required organization documents before verifying this organization.' });
      }
    }
    await connection.execute(
      `UPDATE businesses SET status=?,
         direct_publish_enabled=IF(?='rejected' AND business_type='owner', FALSE, direct_publish_enabled),
         public_profile_enabled=IF(?='rejected' AND business_type='owner', FALSE, public_profile_enabled)
       WHERE id=? AND business_type IN ('owner','agency','developer')`,
      [status, status, status, businessId]
    );
    await audit(req, `business_verification_${status}`, 'business', businessId, {
      reason: reason || null,
      ownerId: Number(business.owner_user_id),
      businessType: business.business_type
    }, connection);
    await connection.commit();
    transactionStarted = false;
    void notifyUser(business.owner_user_id, {
      type: `owner_business_${status}`,
      title: status === 'verified' ? 'Organization verified' : 'Organization review update',
      body: status === 'verified'
        ? 'Your organization documents are verified. An administrator can now enable direct publishing after confirming your identity.'
        : `Your organization was not approved. ${reason}`,
      data: { businessId, status }
    }).catch(error => console.error('Owner organization decision notification failed:', error.message));
    res.json({ ok: true, status });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.patch('/api/admin/businesses/:id/direct-publishing', requireAuth, requireAdminAccess('businesses'), async (req, res, next) => {
  const businessId = positiveId(req.params.id);
  if (!businessId || typeof req.body.enabled !== 'boolean') {
    return res.status(400).json({ error: 'Choose a valid owner organization and publishing setting.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[business]] = await connection.execute(
      "SELECT id, owner_user_id, business_type, status FROM businesses WHERE id=? FOR UPDATE",
      [businessId]
    );
    if (!business || business.business_type !== 'owner') {
      await connection.rollback();
      return res.status(404).json({ error: 'Owner organization not found.' });
    }
    if (req.body.enabled) {
      const ownerData = await getOwnerOrganizationData(connection, business.owner_user_id, business.id);
      if (!canEnableOwnerDirectPublishing({
        businessType: business.business_type,
        businessStatus: business.status,
        identityStatus: ownerData.identity.status,
        identityExpiresAt: ownerData.identity.expiresAt,
        documentTypes: ownerData.business?.documents.map(document => document.documentType) || []
      })) {
        await connection.rollback();
        return res.status(409).json({ error: 'Direct publishing requires verified organization documents and a current approved owner identity.' });
      }
    }
    await connection.execute('UPDATE businesses SET direct_publish_enabled=? WHERE id=?', [req.body.enabled, businessId]);
    await audit(req, req.body.enabled ? 'owner_direct_publishing_enabled' : 'owner_direct_publishing_disabled', 'business', businessId, {
      ownerId: Number(business.owner_user_id)
    }, connection);
    await connection.commit();
    void notifyUser(business.owner_user_id, {
      type: req.body.enabled ? 'owner_direct_publishing_enabled' : 'owner_direct_publishing_disabled',
      title: req.body.enabled ? 'Direct publishing enabled' : 'Direct publishing disabled',
      body: req.body.enabled
        ? 'Your verified owner account can now publish eligible property listings without per-listing admin review.'
        : 'An administrator disabled direct publishing for your organization.',
      data: { businessId, enabled: req.body.enabled }
    }).catch(error => console.error('Owner publishing permission notification failed:', error.message));
    res.json({ ok: true, enabled: req.body.enabled });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/admin/business-documents/:id/download-token', requireAuth, requireAdminAccess('businesses'), async (req, res, next) => {
  try {
    const documentId = positiveId(req.params.id);
    if (!documentId) return res.status(400).json({ error: 'Choose a valid organization document.' });
    const [[document]] = await pool.execute(
      'SELECT id, business_id FROM business_documents WHERE id=? AND is_current=TRUE',
      [documentId]
    );
    if (!document) return res.status(404).json({ error: 'Organization document not found.' });
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest();
    await pool.execute(
      'INSERT INTO business_document_download_tokens (token_hash, document_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE))',
      [tokenHash, documentId]
    );
    await audit(req, 'business_document_access_granted', 'business_document', documentId, { businessId: Number(document.business_id) });
    res.json({ url: `/api/admin/business-documents/${documentId}/document?token=${encodeURIComponent(token)}` });
  } catch (error) { next(error); }
});

app.get('/api/admin/business-documents/:id/document', async (req, res, next) => {
  const documentId = positiveId(req.params.id);
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!documentId || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(404).json({ error: 'Document access link is invalid or expired.' });
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[grant]] = await connection.execute(
      'SELECT document_id FROM business_document_download_tokens WHERE token_hash=? AND document_id=? AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE',
      [tokenHash, documentId]
    );
    if (!grant) {
      await connection.rollback();
      return res.status(404).json({ error: 'Document access link is invalid or expired.' });
    }
    const [[document]] = await connection.execute(
      'SELECT storage_key, encryption_version, original_filename, business_id FROM business_documents WHERE id=?',
      [documentId]
    );
    if (!document?.storage_key) {
      await connection.rollback();
      return res.status(404).json({ error: 'Organization document not found.' });
    }
    await connection.execute(
      'UPDATE business_document_download_tokens SET consumed_at=UTC_TIMESTAMP() WHERE token_hash=? AND consumed_at IS NULL',
      [tokenHash]
    );
    await connection.commit();
    const { buffer, contentType } = await readPrivateDocument(document.storage_key, document.encryption_version);
    await audit(req, 'business_document_downloaded', 'business_document', documentId, { businessId: Number(document.business_id) });
    const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[contentType];
    res.set({
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Disposition': `inline; filename="business-document-${documentId}.${extension}"`,
      'Content-Type': contentType,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    }).send(buffer);
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.get('/api/admin/bookings', requireAuth, requireAdminAccess('bookings'), async (req, res, next) => {
  try {
    const status = ['pending', 'payment_pending', 'confirmed', 'completed', 'cancelled', 'declined'].includes(req.query.status) ? req.query.status : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const params = [];
    const where = [];
    if (status) { where.push('b.status=?'); params.push(status); }
    const [bookings] = await pool.query(`
      SELECT b.id, b.booking_code, b.booking_kind booking_kind, b.check_in, b.check_out,
             b.guests, b.currency, b.total_amount, b.status, b.payment_status,
             (SELECT p.provider_payment_id FROM payments p
               WHERE p.booking_id=b.id AND p.provider='selcom' AND p.status='pending'
               ORDER BY p.id DESC LIMIT 1) pending_payment_order_id,
             b.created_at,
             l.title, guest.id guest_id, COALESCE(gp.display_name, CONCAT(gp.first_name, ' ', gp.last_name), guest.email) guest_name,
             host.id host_id, COALESCE(hp.display_name, CONCAT(hp.first_name, ' ', hp.last_name), host.email) host_name
      FROM bookings b
      JOIN listings l ON l.id=b.listing_id
      JOIN users guest ON guest.id=b.guest_user_id
      LEFT JOIN user_profiles gp ON gp.user_id=guest.id
      LEFT JOIN users host ON host.id=b.host_user_id
      LEFT JOIN user_profiles hp ON hp.user_id=host.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY b.created_at DESC
      LIMIT ${limit}
    `, params);
    res.json({ bookings });
  } catch (error) { next(error); }
});

app.get('/api/admin/reports', requireAuth, requireAdminAccess('reports'), async (req, res, next) => {
  try {
    const status = ['open', 'reviewing', 'resolved', 'dismissed'].includes(req.query.status)
      ? req.query.status
      : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const params = [];
    const where = [];
    if (status) {
      where.push('r.status=?');
      params.push(status);
    }
    const [reports] = await pool.query(`
      SELECT r.id, r.reporter_user_id, r.reported_user_id, r.entity_type, r.entity_id,
             r.reason, r.details, r.status, r.created_at,
             COALESCE(rp.display_name, CONCAT(rp.first_name, ' ', rp.last_name), reporter.email) reporter_name,
             reporter.email reporter_email,
             COALESCE(tp.display_name, CONCAT(tp.first_name, ' ', tp.last_name), target.email) target_name,
             target.email target_email
      FROM user_reports r
      JOIN users reporter ON reporter.id=r.reporter_user_id
      LEFT JOIN user_profiles rp ON rp.user_id=reporter.id
      LEFT JOIN users target ON target.id=r.reported_user_id
      LEFT JOIN user_profiles tp ON tp.user_id=target.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ${limit}
    `, params);
    res.json({ reports });
  } catch (error) { next(error); }
});

app.post('/api/admin/reports/:id/status', requireAuth, requireAdminAccess('reports'), async (req, res, next) => {
  try {
    const reportId = positiveId(req.params.id);
    const status = ['open', 'reviewing', 'resolved', 'dismissed'].includes(req.body.status)
      ? req.body.status
      : null;
    if (!reportId || !status) return res.status(400).json({ error: 'Choose a valid report status' });
    const [result] = await pool.execute('UPDATE user_reports SET status=? WHERE id=?', [status, reportId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Report not found' });
    await audit(req, `report_${status}`, 'user_report', reportId);
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

app.get('/api/admin/reviews', requireAuth, requireAdminAccess('reviews'), async (_req, res, next) => {
  try {
    const [reviews] = await pool.query(`
      SELECT review_id, review_type, status, rating, comment, created_at,
             reviewer_name, target_name, target_detail
      FROM (
        SELECT r.id review_id, 'property' review_type, r.status, r.rating, r.comment, r.created_at,
               COALESCE(rp.display_name, CONCAT(rp.first_name, ' ', rp.last_name), ru.email) reviewer_name,
               COALESCE(l.title, CONCAT('Listing ', l.id)) target_name,
               CONCAT(COALESCE(l.city, 'Location not provided'), ' · ',
                 COALESCE(NULLIF(TRIM(CONCAT(hp.first_name, ' ', hp.last_name)), ''), hu.email)) target_detail
        FROM reviews r
        JOIN listings l ON l.id=r.listing_id
        JOIN users ru ON ru.id=r.author_user_id
        LEFT JOIN user_profiles rp ON rp.user_id=ru.id
        JOIN users hu ON hu.id=COALESCE(l.agent_user_id, l.owner_user_id)
        LEFT JOIN user_profiles hp ON hp.user_id=hu.id
        UNION ALL
        SELECT ar.id review_id, 'agent' review_type, ar.status, ar.rating, ar.comment, ar.created_at,
               COALESCE(rp.display_name, CONCAT(rp.first_name, ' ', rp.last_name), ru.email) reviewer_name,
               COALESCE(NULLIF(TRIM(CONCAT(ap.first_name, ' ', ap.last_name)), ''), au.email) target_name,
               CONCAT(COALESCE(l.title, 'Completed stay'), ' · ', COALESCE(l.city, 'Location not provided')) target_detail
        FROM agent_reviews ar
        JOIN bookings b ON b.id=ar.booking_id
        JOIN listings l ON l.id=b.listing_id
        JOIN users ru ON ru.id=ar.author_user_id
        LEFT JOIN user_profiles rp ON rp.user_id=ru.id
        JOIN users au ON au.id=ar.agent_user_id
        LEFT JOIN user_profiles ap ON ap.user_id=au.id
      ) review_queue
      ORDER BY CASE status WHEN 'pending_review' THEN 0 WHEN 'reported' THEN 1 ELSE 2 END,
               created_at DESC
      LIMIT 300
    `);
    res.json({ reviews });
  } catch (error) { next(error); }
});

app.post('/api/admin/reviews/:id/status', requireAuth, requireAdminAccess('reviews'), async (req, res, next) => {
  const reviewId = positiveId(req.params.id);
  const reviewType = ['property', 'agent'].includes(req.body.reviewType) ? req.body.reviewType : null;
  const status = ['published', 'hidden'].includes(req.body.status) ? req.body.status : null;
  const reason = String(req.body.reason || '').trim().slice(0, 1000);
  if (!reviewId || !reviewType || !status) return res.status(400).json({ error: 'Choose a valid review moderation action' });
  if (status === 'hidden' && !reason) return res.status(400).json({ error: 'Add a reason before hiding a review' });

  const table = reviewType === 'property' ? 'reviews' : 'agent_reviews';
  const reference = reviewType === 'property' ? 'listing_id' : 'booking_id';
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [[review]] = await connection.query(
      `SELECT id, ${reference} reference_id FROM ${table} WHERE id=? FOR UPDATE`,
      [reviewId]
    );
    if (!review) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Review not found' });
    }
    await connection.execute(`UPDATE ${table} SET status=? WHERE id=?`, [status, reviewId]);
    if (reviewType === 'property') {
      await connection.execute(
        `UPDATE listings SET
           average_rating=COALESCE((SELECT AVG(rating) FROM reviews WHERE listing_id=? AND status='published'),0),
           review_count=(SELECT COUNT(*) FROM reviews WHERE listing_id=? AND status='published')
         WHERE id=?`,
        [review.reference_id, review.reference_id, review.reference_id]
      );
    }
    await audit(req, `${reviewType === 'property' ? 'review' : 'agent_review'}_${status}`, reviewType === 'property' ? 'review' : 'agent_review', reviewId, { reason: reason || null }, connection);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true, status });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/admin/verifications', requireAuth, requireAdminAccess('verifications'), async (req, res, next) => {
  try {
    const status = ['pending', 'approved', 'rejected', 'needs_resubmission', 'expired'].includes(req.query.status) ? req.query.status : null;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const params = [];
    const where = [];
    if (status) { where.push('v.status=?'); params.push(status); }
    const [verifications] = await pool.query(`
      SELECT v.id, v.document_type, v.document_last4, v.status, v.created_at,
             u.email, COALESCE(p.display_name, CONCAT(p.first_name, ' ', p.last_name), u.email) applicant_name
      FROM identity_verifications v
      JOIN users u ON u.id=v.user_id
      LEFT JOIN user_profiles p ON p.user_id=u.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY v.created_at DESC
      LIMIT ${limit}
    `, params);
    res.json({ verifications });
  } catch (error) { next(error); }
});

app.post('/api/admin/verifications/:id/document-token', requireAuth, requireAdminAccess('verifications'), async (req, res, next) => {
  try {
    const verificationId = positiveId(req.params.id);
    const kind = String(req.body.kind || 'front');
    const documentColumns = {
      front: 'document_file_key',
      back: 'back_document_file_key',
      selfie: 'selfie_file_key'
    };
    const column = documentColumns[kind];
    if (!verificationId || !column) return res.status(400).json({ error: 'Choose a valid verification document' });
    const [[document]] = await pool.query(
      `SELECT ${column} file_key FROM identity_verifications WHERE id=?`,
      [verificationId]
    );
    if (!document?.file_key) return res.status(404).json({ error: 'Verification document not found' });
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest();
    await pool.execute(
      'INSERT INTO identity_document_download_tokens (token_hash, verification_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE))',
      [tokenHash, verificationId]
    );
    await audit(req, 'identity_document_access_granted', 'identity_verification', verificationId, { kind });
    res.json({
      url: `/api/admin/verifications/${verificationId}/document?kind=${encodeURIComponent(kind)}&token=${encodeURIComponent(token)}`
    });
  } catch (error) { next(error); }
});

app.get('/api/admin/verifications/:id/document', async (req, res, next) => {
  const verificationId = positiveId(req.params.id);
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const documentKind = String(req.query.kind || 'front');
  const documentColumns = {
    front: 'document_file_key',
    back: 'back_document_file_key',
    selfie: 'selfie_file_key'
  };
  const documentColumn = documentColumns[documentKind];
  if (!verificationId || !documentColumn || !/^[A-Za-z0-9_-]{43}$/.test(token)) return res.status(404).json({ error: 'Document access link is invalid or expired' });
  const tokenHash = crypto.createHash('sha256').update(token).digest();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[grant]] = await connection.execute(
      'SELECT verification_id FROM identity_document_download_tokens WHERE token_hash=? AND verification_id=? AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE',
      [tokenHash, verificationId]
    );
    if (!grant) {
      await connection.rollback();
      return res.status(404).json({ error: 'Document access link is invalid or expired' });
    }
    const [[document]] = await connection.execute(
      `SELECT ${documentColumn} document_file_key, encryption_version FROM identity_verifications WHERE id=?`,
      [verificationId]
    );
    if (!document?.document_file_key) {
      await connection.rollback();
      return res.status(404).json({ error: 'Verification document not found' });
    }
    await connection.execute(
      'UPDATE identity_document_download_tokens SET consumed_at=UTC_TIMESTAMP() WHERE token_hash=? AND consumed_at IS NULL',
      [tokenHash]
    );
    await connection.commit();
    const { buffer, contentType } = await readPrivateDocument(document.document_file_key, document.encryption_version);
    await audit(req, 'identity_document_downloaded', 'identity_verification', verificationId, { kind: documentKind });
    const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[contentType];
    res.set({
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Disposition': `inline; filename="verification-${verificationId}-${documentKind}.${extension}"`,
      'Content-Type': contentType,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    }).send(buffer);
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.get('/api/admin/agent-verifications', requireAuth, requireAdminAccess('verifications'), async (_req, res, next) => {
  try {
    const [registrations] = await pool.query(`
      SELECT u.id, CASE WHEN r.name='property_owner' THEN 'owner' ELSE 'agent' END verification_type,
             ap.approval_status verification_status, ap.approval_status status,
             u.email, u.phone, p.city, p.avatar_url avatarUrl, u.created_at,
             p.first_name, p.last_name, NULL main_agent_id, NULL main_agent_name, NULL main_agent_email, NULL main_agent_phone,
             NULL main_agent_city, NULL mainAgentAvatar, NULL account_label
      FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
      JOIN user_profiles p ON p.user_id=u.id
      JOIN agent_profiles ap ON ap.user_id=u.id
      WHERE r.name IN ('agent','property_owner')
        AND ap.approval_status IN ('pending','approved','rejected')
    `);
    const [subagents] = await pool.query(`
      SELECT u.id, 'subagent' verification_type,
             CASE WHEN sa.status='active' THEN 'approved' WHEN sa.status='revoked' THEN 'rejected' ELSE sa.status END verification_status,
             sa.status, u.email, u.phone, p.city, p.avatar_url avatarUrl, sa.created_at,
             p.first_name, p.last_name, sa.main_agent_user_id main_agent_id,
             mu.email main_agent_email, mu.phone main_agent_phone,
             COALESCE(mp.display_name, CONCAT(mp.first_name, ' ', mp.last_name), mu.email) main_agent_name,
             mp.city main_agent_city, mp.avatar_url mainAgentAvatar,
             sa.label account_label
      FROM agent_subaccounts sa JOIN users u ON u.id=sa.subagent_user_id
      JOIN user_profiles p ON p.user_id=u.id
      JOIN users mu ON mu.id=sa.main_agent_user_id LEFT JOIN user_profiles mp ON mp.user_id=mu.id
      WHERE sa.status IN ('pending','active','revoked')
    `);
    res.json({ verifications: [...registrations, ...subagents].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)) });
  } catch (error) { next(error); }
});

app.post('/api/admin/agent-verifications/:id/decision', requireAuth, requireAdminAccess('verifications'), async (req, res, next) => {
  const userId = Number(req.params.id);
  const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'rejected' ? 'rejected' : null;
  if (!Number.isSafeInteger(userId) || userId < 1 || !status) return res.status(400).json({ error: 'Invalid agent verification decision' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query(`
      SELECT u.id, u.email, u.status, p.first_name firstName, p.last_name lastName,
             r.name role, ap.approval_status, sa.id subaccount_id,
             sa.main_agent_user_id mainAgentId, sa.label
      FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
      JOIN user_profiles p ON p.user_id=u.id
      LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id
      LEFT JOIN agent_profiles ap ON ap.user_id=u.id
      WHERE u.id=? AND (
        (sa.id IS NOT NULL AND r.name='agent' AND sa.status='pending' AND u.status='pending')
        OR
        (sa.id IS NULL AND r.name IN ('agent','property_owner')
          AND ap.approval_status='pending' AND u.status='active')
      )
      FOR UPDATE`, [userId]);
    if (!user) { await connection.rollback(); return res.status(404).json({ error: 'Pending professional or sub-agent review not found' }); }
    if (user.subaccount_id) {
      await connection.execute(
        'UPDATE users SET status=? WHERE id=?',
        [status === 'approved' ? 'active' : 'suspended', userId]
      );
      await connection.execute(
        'UPDATE agent_subaccounts SET status=? WHERE id=?',
        [status === 'approved' ? 'active' : 'revoked', user.subaccount_id]
      );
    } else {
      await connection.execute('UPDATE agent_profiles SET approval_status=? WHERE user_id=?', [status, userId]);
    }
    await connection.commit();
    await audit(req, `professional_${status}`, user.subaccount_id ? 'agent_subaccount' : 'user', user.subaccount_id || userId);
    const roleLabel = user.role === 'property_owner' ? 'property owner' : user.subaccount_id ? 'sub-agent' : 'agent';
    void notifyUser(userId, {
      type: `professional_${status}`,
      title: status === 'approved' ? 'Your professional profile was approved' : 'Your professional profile was not approved',
      body: status === 'approved'
        ? `Administrator review is complete. You can now use ${roleLabel} features.`
        : `Please contact Makazi Go support to discuss your ${roleLabel} review.`,
      data: { userId, status, role: user.role, subaccountId: user.subaccount_id || null, approvalContact }
    }).catch(error => console.error('Professional approval notification failed:', error.message));
    res.json({ ok: true, status, professionalApprovalStatus: status });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

app.post('/api/admin/users/:id/status', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const status = ['pending', 'active', 'suspended', 'deleted'].includes(req.body.status) ? req.body.status : null;
    const userId = Number(req.params.id);
    if (!status || !Number.isSafeInteger(userId) || userId < 1) return res.status(400).json({ error: 'Invalid user status or ID' });
    await connection.beginTransaction();
    const [[adminRole]] = await connection.query('SELECT id FROM roles WHERE name="administrator" FOR UPDATE');
    const [[target]] = await connection.query(
      `SELECT u.id, u.status, EXISTS(
        SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role_id=?
      ) isAdministrator FROM users u WHERE u.id=? FOR UPDATE`,
      [adminRole?.id || 0, userId]
    );
    if (!target) {
      await connection.rollback();
      return res.status(404).json({ error: 'User not found' });
    }
    if (!req.session.adminGate && target.isAdministrator) {
      await connection.rollback();
      return res.status(403).json({ error: 'Only the founder administrator can change administrator account status' });
    }
    if (userId === req.session.user.id && status !== 'active') {
      await connection.rollback();
      return res.status(400).json({ error: 'You cannot deactivate your own administrator account' });
    }
    if (target.isAdministrator && target.status === 'active' && status !== 'active') {
      const [[activeAdmins]] = await connection.query(
        `SELECT COUNT(*) count FROM user_roles ur JOIN users u ON u.id=ur.user_id
         WHERE ur.role_id=? AND u.status='active'`,
        [adminRole.id]
      );
      if (Number(activeAdmins.count) <= 1) {
        await connection.rollback();
        return res.status(400).json({ error: 'The last active administrator cannot be deactivated' });
      }
    }
    await connection.execute('UPDATE users SET status=?, deleted_at=IF(?="deleted", UTC_TIMESTAMP(), NULL) WHERE id=?', [status, status, userId]);
    if (status !== 'active') {
      await connection.execute('UPDATE agent_subaccounts SET status=? WHERE subagent_user_id=?', [status === 'deleted' ? 'revoked' : 'suspended', userId]);
      await sessionStore.destroyUserSessions(userId, connection);
    }
    await audit(req, `user_${status}`, 'user', userId, { reason: String(req.body.reason || '') }, connection);
    await connection.commit();
    res.json({ ok: true, status });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/admin/users/:id/mfa/reset', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    const userId = positiveId(req.params.id);
    if (!userId) return res.status(400).json({ error: 'Invalid user ID' });
    if (!req.session.adminGate && await isAdministratorAccount(userId)) return res.status(403).json({ error: 'Only the founder administrator can change administrator account security' });
    await connection.beginTransaction();
    transactionStarted = true;
    const [result] = await connection.execute('UPDATE users SET mfa_enabled=FALSE, mfa_secret_encrypted=NULL WHERE id=?', [userId]);
    if (!result.affectedRows) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'User not found' });
    }
    await sessionStore.destroyUserSessions(userId, connection);
    await audit(req, 'user_mfa_reset', 'user', userId, {}, connection);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true });
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/admin/users/:id/email/verify', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  try {
    const userId = positiveId(req.params.id);
    if (!userId) return res.status(400).json({ error: 'Invalid user ID' });
    if (!req.session.adminGate && await isAdministratorAccount(userId)) return res.status(403).json({ error: 'Only the founder administrator can change administrator account security' });
    const [result] = await pool.execute('UPDATE users SET email_verified_at=COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id=? AND email IS NOT NULL', [userId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'User not found or has no email' });
    await audit(req, 'user_email_verified', 'user', userId);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/admin/users/:id/role', requireAuth, requireAdminAccess('access'), async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const role = isSupportedRole(req.body.role) ? req.body.role : null;
    const userId = Number(req.params.id);
    if (!role || !Number.isSafeInteger(userId) || userId < 1) return res.status(400).json({ error: 'Invalid role or user ID' });
    if (!canAssignRole(role, { isFounder: req.session.adminGate === true })) {
      return res.status(403).json({ error: 'Only the founder administrator can assign this role' });
    }
    await connection.beginTransaction();
    const [userRows] = await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
    if (!userRows.length) { await connection.rollback(); return res.status(404).json({ error: 'User not found' }); }
    const alreadyAdministrator = await isAdministratorAccount(userId, connection);
    if (!req.session.adminGate && alreadyAdministrator) { await connection.rollback(); return res.status(403).json({ error: 'Only the founder administrator can manage administrator accounts' }); }
    await connection.execute('DELETE ur FROM user_roles ur JOIN roles old_role ON old_role.id=ur.role_id WHERE ur.user_id=? AND old_role.name IN ("tenant","agent","property_owner")', [userId]);
    await assignUserRoles(
      connection,
      userId,
      role === 'property_owner' ? ['tenant', 'property_owner'] : [role],
      req.session.user?.id || null
    );
    if (role === 'administrator' && !alreadyAdministrator) {
      await connection.execute('INSERT INTO admin_access_profiles (user_id, managed_by) VALUES (?, ?)', [userId, req.session.user.id || null]);
    }
    if (['agent', 'property_owner', 'agency', 'developer'].includes(role)) await connection.execute('INSERT IGNORE INTO agent_profiles (user_id) VALUES (?)', [userId]);
    await connection.commit();
    await audit(req, 'user_role_assigned', 'user', userId, { role });
    void notifyUser(userId, {
      type: 'role_changed',
      title: 'Your Makazi Go role was changed',
      body: `An administrator changed your account role to ${role}. Your previous role data remains stored securely.`,
      data: { role }
    }).catch(error => console.error('Role change notification failed:', error.message));
    res.json({ ok: true, role });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

app.delete('/api/admin/users/:id/role/:role', requireAuth, requireAdminAccess('access'), async (req, res, next) => {
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    const userId = positiveId(req.params.id);
    const role = isSupportedRole(req.params.role) ? req.params.role : null;
    if (!userId || !role) return res.status(400).json({ error: 'Invalid role or user ID' });
    if (!canAssignRole(role, { isFounder: req.session.adminGate === true })) {
      return res.status(403).json({ error: 'Only the founder administrator can remove this role' });
    }
    if (userId === req.session.user.id && role === 'administrator') return res.status(400).json({ error: 'You cannot remove your own administrator role' });
    await connection.beginTransaction();
    transactionStarted = true;
    if (!req.session.adminGate && await isAdministratorAccount(userId, connection)) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(403).json({ error: 'Only the founder administrator can manage administrator accounts' });
    }
    const roleId = await ensureRoleCatalogEntry(connection, role);
    if (role === 'administrator') {
      const [[count]] = await connection.query(
        `SELECT COUNT(*) count FROM user_roles ur JOIN users u ON u.id=ur.user_id
         WHERE ur.role_id=? AND u.status='active'`,
        [roleId]
      );
      if (Number(count.count) <= 1) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(400).json({ error: 'The last active administrator cannot be removed' });
      }
    }
    const [result] = await connection.execute('DELETE FROM user_roles WHERE user_id=? AND role_id=?', [userId, roleId]);
    if (!result.affectedRows) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Role assignment not found' });
    }
    await audit(req, 'user_role_removed', 'user', userId, { role }, connection);
    if (role === 'administrator') await sessionStore.destroyUserSessions(userId, connection);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true, role });
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/admin/bookings/:id/status', requireAuth, requireAdminAccess('bookings'), async (req, res, next) => {
  try {
    const status = ['confirmed', 'declined', 'cancelled', 'completed'].includes(req.body.status) ? req.body.status : null;
    const bookingId = Number(req.params.id);
    if (!status || !Number.isSafeInteger(bookingId) || bookingId < 1) return res.status(400).json({ error: 'Invalid booking status or ID' });
    const onlinePaymentAvailable = isSelcomConfigured();
    const [result] = await pool.execute(
      `UPDATE bookings
       SET status=CASE
             WHEN ?="confirmed" AND booking_kind IN ("stay","venue") AND ?=1
               AND payment_status IN ("unpaid","failed") THEN "payment_pending"
             ELSE ? END,
           confirmed_at=IF(?="confirmed" AND
             (booking_kind NOT IN ("stay","venue") OR ?=0),
             COALESCE(confirmed_at, UTC_TIMESTAMP()), confirmed_at)
       WHERE id=? AND status NOT IN ("completed","cancelled")
         AND NOT (payment_status="paid" AND ?="confirmed")
         AND NOT (status="payment_pending" AND ? IN ("cancelled","completed") AND EXISTS (
           SELECT 1 FROM payments p WHERE p.booking_id=bookings.id AND p.provider="selcom" AND p.status="pending"
         ))`,
      [status, onlinePaymentAvailable, status, status, onlinePaymentAvailable, bookingId, status, status]
    );
    if (!result.affectedRows) {
      const [[pendingPayment]] = await pool.execute(
        'SELECT id FROM payments WHERE booking_id=? AND provider="selcom" AND status="pending" LIMIT 1',
        [bookingId]
      );
      if (pendingPayment && ['cancelled', 'completed'].includes(status)) {
        return res.status(409).json({ error: 'A Selcom payment is in progress. Reconcile its status before closing this booking.' });
      }
      return res.status(404).json({ error: 'Booking not found or already finalised' });
    }
    const [[booking]] = await pool.execute('SELECT status FROM bookings WHERE id=?', [bookingId]);
    const bookingStatus = booking?.status || status;
    await audit(req, `booking_${bookingStatus}`, 'booking', bookingId);
    res.json({ ok: true, status: bookingStatus });
  } catch (error) { next(error); }
});

app.get('/api/admin/login-security', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  try {
    const [locked] = await pool.query(
      `SELECT u.id,u.email,u.phone,u.failed_login_count,u.failed_login_round,u.login_locked_until,u.last_failed_login_at,
              COALESCE(p.first_name,'') firstName,COALESCE(p.last_name,'') lastName
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE u.login_locked_until>UTC_TIMESTAMP() OR u.failed_login_count>0
       ORDER BY u.login_locked_until DESC,u.last_failed_login_at DESC LIMIT 300`
    );
    const [history] = await pool.query(
      `SELECT la.id,la.user_id,la.successful,la.attempted_at,
              COALESCE(p.first_name,'') firstName,COALESCE(p.last_name,'') lastName
       FROM login_attempts la LEFT JOIN user_profiles p ON p.user_id=la.user_id
       ORDER BY la.attempted_at DESC LIMIT 300`
    );
    res.json({ locked, history });
  } catch (error) { next(error); }
});

app.post('/api/admin/users/:id/unlock', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  try {
    const userId = positiveId(req.params.id);
    await pool.execute(
      'UPDATE users SET failed_login_count=0,failed_login_round=0,login_locked_until=NULL,last_failed_login_at=NULL WHERE id=?',
      [userId]
    );
    await audit(req, 'account_lockout_unlocked', 'user', userId, { unlockedBy: req.session.user?.id || null });
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/admin/password-recovery-requests', requireAuth, requireAdminAccess('users'), async (_req, res, next) => {
  try {
    const [requests] = await pool.query(
      `SELECT pr.id,pr.user_id,pr.status,pr.requested_at,pr.handled_at,pr.note,
              u.email,u.phone,COALESCE(p.first_name,'') firstName,COALESCE(p.last_name,'') lastName
       FROM password_reset_requests pr LEFT JOIN users u ON u.id=pr.user_id
       LEFT JOIN user_profiles p ON p.user_id=pr.user_id
       ORDER BY pr.requested_at DESC LIMIT 300`
    );
    res.json({ requests });
  } catch (error) { next(error); }
});

app.post('/api/admin/password-recovery-requests/:id/issue', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    const requestId = positiveId(req.params.id);
    await connection.beginTransaction();
    transactionStarted = true;
    const [[request]] = await connection.execute(
      'SELECT id,user_id,status FROM password_reset_requests WHERE id=? FOR UPDATE',
      [requestId]
    );
    if (!request || !['pending','approved'].includes(request.status) || !request.user_id) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ error: 'Recovery request is unavailable or already handled' });
    }
    if (Number(request.user_id) === Number(req.session.user?.id)) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({ error: 'Use the self-service password change flow for your own account.' });
    }
    const temporaryPassword = crypto.randomBytes(18).toString('base64url') + '!A7';
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    await connection.execute(
      'UPDATE temporary_passwords SET expires_at=UTC_TIMESTAMP() WHERE user_id=? AND used_at IS NULL',
      [request.user_id]
    );
    await connection.execute(
      'INSERT INTO temporary_passwords (request_id,user_id,password_hash,expires_at,issued_by) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR), ?)',
      [requestId, request.user_id, passwordHash, req.session.user?.id || null]
    );
    await connection.execute(
      'UPDATE password_reset_requests SET status="approved",handled_by=?,handled_at=UTC_TIMESTAMP() WHERE id=?',
      [req.session.user?.id || null, requestId]
    );
    await connection.execute(
      'UPDATE users SET require_password_change=TRUE,failed_login_count=0,failed_login_round=0,login_locked_until=NULL WHERE id=?',
      [request.user_id]
    );
    await sessionStore.destroyUserSessions(request.user_id, connection);
    await audit(req, 'password_recovery_temporary_password_issued', 'password_reset_request', requestId, { userId: request.user_id }, connection);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true, temporaryPassword, expiresInHours: 24, warning: 'Show this password once and store nothing except the hash.' });
  } catch (error) {
    if (transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/admin/password-recovery-requests/:id/decision', requireAuth, requireAdminAccess('users'), async (req, res, next) => {
  try {
    const requestId = positiveId(req.params.id);
    const status = req.body.status === 'rejected' ? 'rejected' : req.body.status === 'expired' ? 'expired' : null;
    if (!status) return res.status(400).json({ error: 'Choose rejected or expired.' });
    const [result] = await pool.execute(
      'UPDATE password_reset_requests SET status=?,handled_by=?,handled_at=UTC_TIMESTAMP() WHERE id=? AND status="pending"',
      [status, req.session.user?.id || null, requestId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Recovery request not found or already handled' });
    await audit(req, `password_recovery_request_${status}`, 'password_reset_request', requestId);
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

app.get('/api/admin/security-alerts', requireAuth, requireAdminAccess('audit'), async (req, res, next) => {
  try {
    const allowed = {
      status: ['new', 'acknowledged', 'resolved'],
      severity: ['low', 'medium', 'high', 'critical'],
      source: ['api', 'auth', 'client_web', 'client_mobile', 'monitor', 'test'],
    };
    const filters = [];
    const params = [];
    for (const [key, values] of Object.entries(allowed)) {
      if (req.query[key] === undefined || req.query[key] === '') continue;
      const value = String(req.query[key]);
      if (!values.includes(value)) return res.status(400).json({ error: `Choose a supported alert ${key}.` });
      filters.push(`${key}=?`);
      params.push(value);
    }
    const { page, limit, offset } = boundedPage(req.query, { defaultLimit: 50, maxLimit: 100 });
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [[count]] = await pool.execute(`SELECT COUNT(*) total FROM security_alerts ${where}`, params);
    const [alerts] = await pool.execute(
      `SELECT id,alert_type type,severity,source,route_template route,request_id requestId,summary,status,
              occurrence_count occurrenceCount,incident_count incidentCount,first_seen_at firstSeenAt,
              last_seen_at lastSeenAt,acknowledged_at acknowledgedAt,resolved_at resolvedAt
       FROM security_alerts ${where}
       ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
                last_seen_at DESC,id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    const total = Number(count.total);
    res.json({
      alerts,
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
      testEnabled: process.env.NODE_ENV !== 'production' || process.env.SECURITY_ALERT_TESTS_ENABLED === 'true',
    });
  } catch (error) { next(error); }
});

app.patch('/api/admin/security-alerts/:id/status', requireAuth, requireAdminAccess('audit'), async (req, res, next) => {
  try {
    const alertId = positiveId(req.params.id);
    const status = ['acknowledged', 'resolved'].includes(req.body?.status) ? req.body.status : null;
    if (!alertId || !status) return res.status(400).json({ error: 'Choose acknowledged or resolved.' });
    const actorId = req.session.user.id;
    const [result] = await pool.execute(
      `UPDATE security_alerts
       SET status=?,
           acknowledged_by=IF(?='acknowledged',?,NULL),
           acknowledged_at=IF(?='acknowledged',UTC_TIMESTAMP(),NULL),
           resolved_by=IF(?='resolved',?,NULL),
           resolved_at=IF(?='resolved',UTC_TIMESTAMP(),NULL)
       WHERE id=? AND status<>'resolved' AND status<>?`,
      [status, status, actorId, status, status, actorId, alertId, status],
    );
    if (!result.affectedRows) {
      const [[existing]] = await pool.execute('SELECT status FROM security_alerts WHERE id=?', [alertId]);
      if (!existing) return res.status(404).json({ error: 'Security alert not found.' });
      if (existing.status !== status) return res.status(409).json({ error: 'A resolved alert cannot be reopened here.' });
      return res.json({ ok: true, status });
    }
    await audit(req, `security_alert_${status}`, 'security_alert', alertId);
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

const securityAlertTestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitResponse('api'),
});
app.post('/api/admin/security-alerts/test', requireAuth, requireAdminAccess('audit'), securityAlertTestLimiter, async (req, res, next) => {
  if (process.env.NODE_ENV === 'production' && process.env.SECURITY_ALERT_TESTS_ENABLED !== 'true') {
    return res.sendStatus(404);
  }
  const type = req.body?.type;
  if (!SUPPORTED_SECURITY_ALERT_TYPES.includes(type)) {
    return res.status(400).json({ error: 'Choose a supported security alert type.' });
  }
  try {
    const alert = await securityAlerts.record({
      type,
      source: 'test',
      routeTemplate: '/synthetic',
      requestId: req.requestId,
    });
    await audit(req, 'security_alert_test_triggered', 'security_alert', alert.id, { type });
    res.status(202).json({ ok: true, alertId: alert.id, type });
  } catch (error) { next(error); }
});

app.get('/api/admin/audit-logs', requireAuth, requireAdminAccess('audit'), async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const offset = (page - 1) * limit;
    const params = [];
    const where = [];
    const query = String(req.query.q || '').trim().slice(0, 100);
    const action = String(req.query.action || '').trim().slice(0, 80);
    const entityType = String(req.query.entityType || '').trim().slice(0, 60);
    const actorId = positiveId(req.query.actorId);
    const from = String(req.query.from || '').match(/^\d{4}-\d{2}-\d{2}$/)?.[0];
    const to = String(req.query.to || '').match(/^\d{4}-\d{2}-\d{2}$/)?.[0];
    if (query) { const term = `%${query}%`; where.push('(al.action LIKE ? OR al.entity_type LIKE ? OR CAST(al.entity_id AS CHAR) LIKE ? OR COALESCE(p.first_name,"") LIKE ? OR COALESCE(p.last_name,"") LIKE ?)'); params.push(term, term, term, term, term); }
    if (action) { where.push('al.action=?'); params.push(action); }
    if (entityType) { where.push('al.entity_type=?'); params.push(entityType); }
    if (actorId) { where.push('al.actor_user_id=?'); params.push(actorId); }
    if (from) { where.push('al.created_at>=?'); params.push(`${from} 00:00:00`); }
    if (to) { where.push('al.created_at<?'); params.push(`${to} 00:00:00`); const end = new Date(`${to}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 1); params[params.length - 1] = end.toISOString().slice(0, 19).replace('T', ' '); }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [[count]] = await pool.query(`SELECT COUNT(*) total FROM audit_logs al LEFT JOIN user_profiles p ON p.user_id=al.actor_user_id ${clause}`, params);
    const [rows] = await pool.query(
      `SELECT al.id, al.actor_user_id, COALESCE(p.display_name, CONCAT(p.first_name, ' ', p.last_name), CASE WHEN al.actor_user_id IS NULL THEN 'system' ELSE CONCAT('user #', al.actor_user_id) END) actor_name,
        al.action, al.entity_type, al.entity_id, INET6_NTOA(al.ip_address) ip_address, al.user_agent, al.metadata, al.created_at
       FROM audit_logs al LEFT JOIN user_profiles p ON p.user_id=al.actor_user_id
       ${clause} ORDER BY al.created_at DESC, al.id DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    res.json({ logs: rows, page, limit, total: Number(count.total), pages: Math.ceil(Number(count.total) / limit) });
  } catch (error) { next(error); }
});

app.post('/api/admin/listings/:id/ownership-proof', requireAuth, requireAdminAccess('listings'), async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'rejected' ? 'rejected' : null;
    if (!listingId || !status) return res.status(400).json({ error: 'Choose approved or rejected for ownership proof' });
    const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (status === 'rejected' && !reason) return res.status(400).json({ error: 'Add a rejection reason' });
    const [result] = await pool.execute(
      'UPDATE listings SET ownership_proof_status=? WHERE id=?',
      [status, listingId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Listing not found' });
    await audit(req, `listing_ownership_proof_${status}`, 'listing', listingId, { reason: reason || null });
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

app.post('/api/admin/listings/:id/moderation', requireAuth, requireAdminAccess('listings'), async (req, res, next) => {
  try {
    const status = ['published', 'rejected', 'unpublished'].includes(req.body.status) ? req.body.status : null;
    if (!status) return res.status(400).json({ error: 'Invalid listing moderation status' });
    const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (status === 'rejected' && !reason) return res.status(400).json({ error: 'Add a rejection reason' });
    const [[listing]] = await pool.query('SELECT id, title, agent_user_id, owner_user_id FROM listings WHERE id=? AND status != "archived"', [req.params.id]);
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    if (status === 'published') {
      const actorIds = [...new Set([listing.owner_user_id, listing.agent_user_id].filter(Boolean))];
      for (const actorId of actorIds) {
        const [[identity]] = await pool.query(
          `SELECT id FROM identity_verifications
           WHERE user_id=? AND status='approved' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE())
           LIMIT 1`,
          [actorId]
        );
        if (!identity) return res.status(409).json({ error: 'Approve identity verification for the property owner and advertising agent before publishing' });
      }
      const [[verification]] = await pool.query(
        `SELECT verification_status,
                (expires_at IS NULL OR expires_at>=CURRENT_DATE()) is_current
         FROM listing_verifications
         WHERE listing_id=?`,
        [listing.id]
      );
      if (!isPropertyVerificationPublishable(verification)) {
        return res.status(409).json({ error: 'Complete identity, location, authorization, and document checks before publishing this property' });
      }
    }
    const [result] = await pool.execute('UPDATE listings SET status=?, published_at=IF(?="published", COALESCE(published_at, UTC_TIMESTAMP()), published_at) WHERE id=? AND status != "archived"', [status, status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Listing not found' });
    await audit(req, `listing_${status}`, 'listing', req.params.id, { reason });
    const recipient = listing.agent_user_id || listing.owner_user_id;
    void notifyUser(recipient, {
      type: `listing_${status}`,
      title: status === 'published' ? 'Listing approved' : status === 'rejected' ? 'Listing rejected' : 'Listing unpublished',
      body: `"${listing.title}" was ${status === 'published' ? 'approved and published' : status}.${reason ? ` Reason: ${reason}` : ''}`,
      data: { listingId: listing.id, status, reason }
    }).catch(error => console.error('Listing moderation notification failed:', error.message));
    res.json({ ok: true, status });
  } catch (error) { next(error); }
});

app.get('/api/admin/listings/:id/verification-history', requireAuth, requireAdminAccess('verifications'), async (req, res, next) => {
  try {
    const listingId = positiveId(req.params.id);
    if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
    const [[listing]] = await pool.query(
      `SELECT l.id, l.title,
              CASE WHEN v.verification_status='verified' AND v.expires_at<CURRENT_DATE() THEN 'expired'
                   ELSE COALESCE(v.verification_status, 'unverified') END verificationStatus,
              COALESCE(v.identity_status, 'not_reviewed') identityStatus,
              COALESCE(v.location_status, 'not_reviewed') locationStatus,
              COALESCE(v.authority_status, 'not_reviewed') authorityStatus,
              COALESCE(v.documents_status, 'not_reviewed') documentsStatus,
              v.verified_at verifiedAt, v.expires_at expiresAt
       FROM listings l LEFT JOIN listing_verifications v ON v.listing_id=l.id
       WHERE l.id=?`,
      [listingId]
    );
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const [events] = await pool.execute(
      `SELECT e.check_name checkName, e.previous_status previousStatus, e.new_status newStatus,
              e.reason, e.created_at createdAt, e.actor_user_id actorUserId,
              COALESCE(e.actor_label, p.display_name, CONCAT(p.first_name, ' ', p.last_name), u.email, 'System') actorName
       FROM listing_verification_events e
       LEFT JOIN users u ON u.id=e.actor_user_id
       LEFT JOIN user_profiles p ON p.user_id=e.actor_user_id
       WHERE e.listing_id=? ORDER BY e.created_at DESC, e.id DESC LIMIT 100`,
      [listingId]
    );
    res.json({ listing, events });
  } catch (error) { next(error); }
});

app.post('/api/admin/listings/:id/verification', requireAuth, requireAdminAccess('verifications'), async (req, res, next) => {
  const decision = validatePropertyVerificationDecision(req.body);
  if (decision.error) return res.status(400).json({ error: decision.error });
  const listingId = positiveId(req.params.id);
  if (!listingId) return res.status(400).json({ error: 'Choose a valid listing' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[listing]] = await connection.execute(
      'SELECT id, owner_user_id, agent_user_id FROM listings WHERE id=? FOR UPDATE',
      [listingId]
    );
    if (!listing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Listing not found' });
    }
    if (!isBookingKindAllowed(listing, bookingKind)) {
      await connection.rollback();
      return res.status(400).json({ error: 'This property does not support the selected request type' });
    }
    let [[verification]] = await connection.execute(
      'SELECT * FROM listing_verifications WHERE listing_id=? FOR UPDATE',
      [listingId]
    );
    if (!verification) {
      await connection.execute(
        'INSERT INTO listing_verifications (listing_id, verification_status, submitted_at) VALUES (?, "submitted", UTC_TIMESTAMP())',
        [listingId]
      );
      [[verification]] = await connection.execute(
        'SELECT * FROM listing_verifications WHERE listing_id=? FOR UPDATE',
        [listingId]
      );
    }
    const nextCheck = nextPropertyVerificationCheck(verification);
    if (nextCheck !== decision.check) {
      await connection.rollback();
      return res.status(409).json({
        error: nextCheck
          ? `Complete the ${nextCheck.replace('_status', '').replace('_', ' ')} check first`
          : 'All listing verification checks are already complete'
      });
    }
    if (['identity_status', 'documents_status'].includes(decision.check)) {
      const [[document]] = await connection.execute(
        `SELECT id FROM identity_verifications
         WHERE user_id IN (?, ?) AND document_file_key IS NOT NULL
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [listing.owner_user_id, listing.agent_user_id]
      );
      if (!document) {
        await connection.rollback();
        return res.status(409).json({ error: 'An advertiser identity document must be available before this check' });
      }
    }
    const previousCheckStatus = verification[decision.check];
    const nextChecks = {
      identity_status: verification.identity_status,
      location_status: verification.location_status,
      authority_status: verification.authority_status,
      documents_status: verification.documents_status,
      [decision.check]: decision.status
    };
    const nextOverallStatus = resolvePropertyVerificationStatus(nextChecks);
    await connection.execute(
      `UPDATE listing_verifications SET ${decision.check}=?, verification_status=?,
       reviewed_by=?, verified_at=IF(?='verified', UTC_TIMESTAMP(), NULL),
       rejection_reason=? WHERE listing_id=?`,
      [
        decision.status,
        nextOverallStatus,
        req.session.user.id,
        nextOverallStatus,
        decision.status === 'rejected' ? decision.reason : null,
        listingId
      ]
    );
    await connection.execute(
      `INSERT INTO listing_verification_events
       (listing_id, actor_user_id, actor_label, check_name, previous_status, new_status, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        listingId,
        req.session.user.id,
        `${req.session.user.firstName || ''} ${req.session.user.lastName || ''}`.trim() || req.session.user.email || 'Administrator',
        decision.check,
        previousCheckStatus,
        decision.status,
        decision.reason
      ]
    );
    await connection.commit();
    await audit(req, `property_${decision.check.replace('_status', '')}_${decision.status}`, 'listing', listingId, {
      check: decision.check,
      verificationStatus: nextOverallStatus
    });
    res.json({ ok: true, check: decision.check, status: decision.status, verificationStatus: nextOverallStatus });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/admin/verifications/:id/decision', requireAuth, requireAdminAccess('verifications'), async (req, res, next) => {
  try {
    const status = ['approved', 'rejected', 'needs_resubmission'].includes(req.body.status) ? req.body.status : null;
    const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (!status) return res.status(400).json({ error: 'Invalid verification decision' });
    if (['rejected', 'needs_resubmission'].includes(status) && !reason) return res.status(400).json({ error: 'A reason is required for rejection or resubmission' });
    const [result] = await pool.execute(
      'UPDATE identity_verifications SET status=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP(),rejection_reason=?,resubmission_reason=? WHERE id=? AND status IN ("pending","needs_resubmission")',
      [status, req.session.user.id, status === 'rejected' ? reason : null, status === 'needs_resubmission' ? reason : null, req.params.id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Verification not found' });
    await audit(req, `verification_${status}`, 'identity_verification', req.params.id);
    const [[verification]] = await pool.query(
      'SELECT user_id userId,document_type documentType FROM identity_verifications WHERE id=?',
      [req.params.id]
    );
    if (verification) {
      void notifyUser(verification.userId, {
        type: 'verification_status_changed',
        title: status === 'approved' ? 'Your identity verification was approved' : 'Your identity verification needs attention',
        body: status === 'approved'
          ? 'Your identity verification was approved. Eligible Makazi Go features are now available.'
          : `Your identity verification status is ${status}.${reason ? ` Reason: ${reason}` : ''}`,
        data: { verificationId: Number(req.params.id), documentType: verification.documentType, status, reason },
        channels: ['email', 'push'],
        dedupeKey: `identity-verification:${req.params.id}:${status}`
      }).catch(error => console.error('Identity verification notification could not be queued:', error.message));
    }
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/listings/:id/media', requireAuth, requireAgentAccess('media.manage'), requireOrganizationListingAccess, listingMediaUpload.fields([
  { name: 'images', maxCount: 30 },
  { name: 'videos', maxCount: 10 },
]), async (req, res, next) => {
  const listingId = positiveId(req.params.id);
  const actorId = agentOwnerId(req);
  let principalId = actorId;
  const images = req.files?.images || [];
  const videos = req.files?.videos || [];
  if (!listingId) return res.status(400).json({ error: 'Choose a valid listing.' });
  if (!images.length && !videos.length) return res.status(400).json({ error: 'Choose at least one photo or video to upload.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[listing]] = await connection.execute(
      `SELECT id,owner_user_id ownerId,business_id businessId FROM listings l
       WHERE id=? AND deleted_at IS NULL AND (owner_user_id=? OR agent_user_id=?
         OR EXISTS (SELECT 1 FROM business_agent_invitations manager
           WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
             AND manager.status='accepted' AND manager.organization_role='manager'))
       FOR UPDATE`,
      [listingId, actorId, actorId, req.session.user.id],
    );
    if (!listing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Listing not found' });
    }
    principalId = listing.businessId ? Number(listing.ownerId) : actorId;
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [principalId]);
    const audience = await getPlanAudience(connection, principalId);
    if (!audience) {
      await connection.rollback();
      return res.status(403).json({ error: 'An owner or agent plan is required to manage listing media.' });
    }
    const entitlements = await getEntitlements(connection, principalId, audience);
    const [[photoUsage]] = await connection.execute(
      "SELECT COUNT(*) photoCount FROM listing_media WHERE listing_id=? AND media_type='image'",
      [listingId],
    );
    await assertPlanLimit(
      connection,
      entitlements,
      'max_photos_per_listing',
      Number(photoUsage?.photoCount || 0),
      images.length,
    );
    if (videos.length) await assertPlanFeature(connection, entitlements, 'video_upload');

    const uploaded = [];
    for (const file of [...images, ...videos]) {
      const isVideo = file.mimetype.startsWith('video/');
      const result = isVideo
        ? await storeListingVideo(file, listingId)
        : await storeListingImage(file, listingId);
      await connection.execute(
        'INSERT INTO listing_media (listing_id, media_type, storage_key, public_url) VALUES (?, ?, ?, ?)',
        [listingId, isVideo ? 'video' : 'image', result.key, result.url],
      );
      uploaded.push(result);
    }
    await connection.commit();
    await audit(req, 'listing_media_uploaded', 'listing', listingId, {
      count: uploaded.length,
      photos: images.length,
      videos: videos.length,
    });
    res.status(201).json({ files: uploaded });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/listings/:id/feature', requireAuth, requireAgentAccess('listings.manage'), requireOrganizationListingAccess, async (req, res, next) => {
  const listingId = positiveId(req.params.id);
  const days = Number(req.body?.days);
  const actorId = agentOwnerId(req);
  let principalId = actorId;
  if (!listingId || !Number.isSafeInteger(days) || days < 1 || days > 31) {
    return res.status(400).json({ error: 'Choose a valid listing and a feature duration from 1 to 31 days.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[listing]] = await connection.execute(
      `SELECT l.id,l.owner_user_id ownerId,l.business_id businessId FROM listings l
       WHERE l.id=? AND l.status='published' AND l.deleted_at IS NULL
         AND (l.owner_user_id=? OR l.agent_user_id=?
           OR EXISTS (SELECT 1 FROM business_agent_invitations manager
             WHERE manager.business_id=l.business_id AND manager.agent_user_id=?
               AND manager.status='accepted' AND manager.organization_role='manager'))
         AND ${listingPlanVisibilitySql('l')}
       FOR UPDATE`,
      [listingId, actorId, actorId, req.session.user.id],
    );
    if (!listing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Published listing not found.' });
    }
    principalId = listing.businessId ? Number(listing.ownerId) : actorId;
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [principalId]);
    const audience = await getPlanAudience(connection, principalId);
    if (!audience) {
      await connection.rollback();
      return res.status(403).json({ error: 'An owner or agent plan is required to feature listings.' });
    }
    const entitlements = await getEntitlements(connection, principalId, audience);
    const [[activePromotion]] = await connection.execute(
      `SELECT id FROM listing_featured_promotions
       WHERE listing_id=? AND ends_at>UTC_TIMESTAMP()
       LIMIT 1 FOR UPDATE`,
      [listingId],
    );
    if (activePromotion) {
      await connection.rollback();
      return res.status(409).json({ error: 'This listing already has an active featured placement.' });
    }
    if (audience === 'owners') {
      await assertPlanLimit(
        connection,
        entitlements,
        'featured_days_per_month',
        entitlements.usage.featuredDaysThisMonth,
        days,
      );
    } else {
      await assertPlanFeature(
        connection,
        entitlements,
        'boosted_placement',
        entitlements.usage.featuredDaysThisMonth,
      );
    }
    const [result] = await connection.execute(
      `INSERT INTO listing_featured_promotions
       (listing_id, user_id, audience, days, starts_at, ends_at)
       VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${days} DAY))`,
      [listingId, principalId, audience, days],
    );
    const [[promotion]] = await connection.execute(
      `SELECT id, starts_at startsAt, ends_at endsAt
       FROM listing_featured_promotions WHERE id=?`,
      [result.insertId],
    );
    await connection.commit();
    await audit(req, 'listing_featured_placement_created', 'listing_featured_promotion', result.insertId, {
      listingId,
      audience,
      days,
    });
    res.status(201).json({
      id: Number(result.insertId),
      listingId,
      days,
      startsAt: promotion.startsAt,
      endsAt: promotion.endsAt,
    });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    next(error);
  } finally { connection.release(); }
});

app.post('/api/identity-documents', requireAuth, requireAgentAccess('identity.manage'), identityDocumentUpload, async (req, res, next) => {
  try {
    const submission = validateIdentityDocuments(req.body, req.files);
    if (submission.error) return res.status(400).json({ error: submission.error });
    const verificationId = await saveIdentityVerification(pool, req.session.user.id, submission.value);
    await audit(req, 'identity_document_uploaded', 'identity_verification', verificationId);
    void notifyAdministrators({
      type: 'identity_verification_pending',
      title: 'New identity verification request',
      body: `User ${req.session.user.id} submitted identity documents for review.`,
      data: { verificationId, userId: req.session.user.id },
      channels: ['email', 'in_app']
    }).catch(error => console.error('Identity verification administrator alert could not be queued:', error.message));
    res.status(201).json({ id: verificationId, status: 'pending' });
  } catch (error) { next(error); }
});

app.post('/api/bookings', requireAuth, requireBookingCustomer, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    if (!(await isFeatureEnabled('bookings'))) return res.status(503).json({ error: 'Booking requests are temporarily paused' });
    let { listingId, checkIn, checkOut, guests = 1, bookingKind = 'stay', appointmentAt = null,
      startTime = null, endTime = null, eventType = null, addons = [],
      startDate = null, rentalPeriod = null, rentalPeriods = null } = req.body;
    const validListingId = positiveId(listingId);
    const idempotencyKey = req.get('idempotency-key')?.trim();
    const isViewing = bookingKind === 'viewing';
    const isRental = bookingKind === 'rental';
    let normalizedAppointment = null;
    if (isViewing) {
      if (typeof appointmentAt !== 'string'
        || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(appointmentAt)) {
        return res.status(400).json({ error: 'Choose a valid viewing date and time' });
      }
      const appointmentDate = new Date(appointmentAt);
      if (!Number.isFinite(appointmentDate.getTime()) || appointmentDate <= new Date()) {
        return res.status(400).json({ error: 'Viewing requests must be scheduled for a future date and time' });
      }
      normalizedAppointment = appointmentDate.toISOString().slice(0, 19).replace('T', ' ');
      checkIn = appointmentDate.toISOString().slice(0, 10);
      const nextDay = new Date(appointmentDate);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      checkOut = nextDay.toISOString().slice(0, 10);
      guests = 1;
    }
    if (bookingKind === 'venue') {
      if (!isValidDate(checkIn)) return res.status(400).json({ error: 'Choose a valid venue date' });
      checkOut = checkIn;
      startTime = typeof startTime === 'string' ? startTime : '';
      endTime = typeof endTime === 'string' ? endTime : '';
    }
    if (isRental) {
      if (!isValidDate(startDate) || (rentalPeriod !== 'monthly' && rentalPeriod !== 'yearly')) {
        return res.status(400).json({ error: 'Choose a valid rental start date and monthly or yearly rate' });
      }
      checkIn = startDate;
      guests = 1;
    }
    if (!validListingId || !['stay', 'viewing', 'venue', 'rental'].includes(bookingKind)
      || (!isViewing && !isRental && (!isValidDate(checkIn) || !isValidDate(checkOut)
        || !Number.isSafeInteger(Number(guests)) || Number(guests) < 1 || Number(guests) > 100))) {
      return res.status(400).json({ error: 'Invalid listing, dates, or guest count' });
    }
    if (!isViewing && checkIn < new Date().toISOString().slice(0, 10)) {
      return res.status(400).json({ error: isRental ? 'Rental start date must be today or later' : 'Check-in must be today or a future date' });
    }
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) return res.status(400).json({ error: 'Invalid idempotency key' });
    await connection.beginTransaction();
    if (idempotencyKey) {
      const [prior] = await connection.execute('SELECT response_json FROM request_idempotency WHERE user_id=? AND idempotency_key=? FOR UPDATE', [req.session.user.id, idempotencyKey]);
      if (prior[0]) {
        await connection.rollback();
        return res.status(200).json(JSON.parse(prior[0].response_json));
      }
    }
    const [[listingOwner]] = await connection.execute(
      `SELECT owner_user_id ownerId FROM listings
       WHERE id=? AND status='published' AND deleted_at IS NULL
       FOR UPDATE`,
      [validListingId],
    );
    if (!listingOwner) {
      await connection.rollback();
      return res.status(404).json({ error: 'Listing not found' });
    }
    const ownerAudience = await getPlanAudience(connection, Number(listingOwner.ownerId));
    if (ownerAudience === 'owners') {
      await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [listingOwner.ownerId]);
      const ownerEntitlements = await getEntitlements(connection, Number(listingOwner.ownerId), 'owners');
      await assertPlanLimit(
        connection,
        ownerEntitlements,
        'booking_requests_per_month',
        ownerEntitlements.usage.requestsThisMonth,
      );
    }
    const [listingRows] = await connection.execute(
      `SELECT l.id,l.owner_user_id,l.agent_user_id,l.managing_agent_id,l.title,l.currency,l.transaction_type,
              l.nightly_price,l.monthly_price,l.yearly_price,l.cleaning_fee,l.min_stay_nights,l.max_guests,pt.name propertyType,
              l.rental_mode rentalMode,l.seated_capacity,l.standing_capacity,l.venue_rules,l.venue_pricing,l.venue_availability
       FROM listings l JOIN property_types pt ON pt.id=l.property_type_id
       WHERE l.id=? AND l.status="published" FOR UPDATE`,
      [validListingId]
    );
    const listing = listingRows[0];
    if (!listing) {
      await connection.rollback();
      return res.status(404).json({ error: 'Listing not found' });
    }
    if (isRental && !['rent', 'both'].includes(listing.transaction_type)) {
      await connection.rollback();
      return res.status(400).json({ error: 'Only long-term rental listings accept rental requests' });
    }
    if (!isViewing && !isRental && bookingKind !== 'venue' && !['stay', 'both'].includes(listing.transaction_type)) {
      await connection.rollback();
      return res.status(400).json({ error: 'Only short-stay listings accept booking requests. Contact the agent about this property instead.' });
    }
    if (!isViewing && !isRental) {
      const guestValidation = validateBookingGuestCount(guests, listing.max_guests);
      if (guestValidation.error) {
        await connection.rollback();
        return res.status(400).json({ error: guestValidation.error });
      }
      guests = guestValidation.guestCount;
    }
    let booking;
    if (bookingKind === 'stay') {
      const [blockedRows] = await connection.execute(
        `SELECT id FROM listing_availability
         WHERE listing_id=? AND status='blocked' AND available_from<? AND available_to>?
         LIMIT 1`,
        [validListingId, checkOut, checkIn]
      );
      if (blockedRows.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'Those dates are unavailable for this property.' });
      }
    }
    if (isRental) {
      try {
        booking = calculateRentalBooking({
          startDate,
          period: rentalPeriod,
          periodCount: rentalPeriods,
          monthlyPrice: listing.monthly_price,
          yearlyPrice: listing.yearly_price
        });
        checkOut = booking.checkOut;
      } catch (error) {
        await connection.rollback();
        return res.status(400).json({ error: error.message });
      }
      const [blockedRows] = await connection.execute(
        `SELECT id FROM listing_availability
         WHERE listing_id=? AND status='blocked' AND available_from<? AND available_to>?
         LIMIT 1`,
        [validListingId, checkOut, checkIn]
      );
      if (blockedRows.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'Those dates are unavailable for this property.' });
      }
      const [overlaps] = await connection.execute(
        `SELECT id FROM bookings
         WHERE listing_id=? AND booking_kind IN ("stay","rental")
         AND status IN ("pending","payment_pending","confirmed")
         AND check_in < ? AND check_out > ? FOR UPDATE`,
        [validListingId, checkOut, checkIn]
      );
      if (overlaps.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'Those rental dates are no longer available' });
      }
    } else if (bookingKind === 'venue') {
      if (listing.propertyType !== 'venue') {
        await connection.rollback();
        return res.status(400).json({ error: 'Venue booking requests require a venue listing' });
      }
      const [blockedRows] = await connection.execute(
        'SELECT available_from,available_to FROM listing_availability WHERE listing_id=? AND status="blocked" AND available_from<=? AND available_to>?',
        [listing.id, checkIn, checkIn]
      );
      const [confirmedRows] = await connection.execute(
        `SELECT check_in date,start_time startTime,end_time endTime
         FROM bookings WHERE listing_id=? AND booking_kind="venue"
         AND status IN ("pending","payment_pending","confirmed") AND check_in=?`,
        [listing.id, checkIn]
      );
      const venueRules = typeof listing.venue_rules === 'string' ? JSON.parse(listing.venue_rules || '{}') : listing.venue_rules || {};
      const venuePricing = typeof listing.venue_pricing === 'string' ? JSON.parse(listing.venue_pricing || '{}') : listing.venue_pricing || {};
      const venueAvailability = typeof listing.venue_availability === 'string' ? JSON.parse(listing.venue_availability || '{}') : listing.venue_availability || {};
      const validation = validateVenueBooking({
        venue: {
          seated_capacity: listing.seated_capacity,
          standing_capacity: listing.standing_capacity,
          venue_rules: venueRules,
          venue_pricing: venuePricing,
          venue_availability: venueAvailability
        },
        date: checkIn,
        startTime,
        endTime,
        guests,
        addons: Array.isArray(addons) ? addons : [],
        confirmedBookings: confirmedRows,
        blockedDates: blockedRows.length ? [checkIn] : []
      });
      if (validation.error) {
        await connection.rollback();
        return res.status(validation.error.includes('overlaps') ? 409 : 400).json(validation);
      }
      booking = { nights: 1, subtotal: validation.value.subtotal, total: validation.value.subtotal };
    } else if (isViewing) {
      booking = { nights: 1, subtotal: 0, total: 0 };
    } else {
      const [overlaps] = await connection.execute('SELECT id FROM bookings WHERE listing_id=? AND booking_kind IN ("stay","rental") AND status IN ("pending","payment_pending","confirmed") AND check_in < ? AND check_out > ? FOR UPDATE', [validListingId, checkOut, checkIn]);
      if (overlaps.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'Those dates are no longer available' });
      }
      try {
        booking = calculateBooking({ nightlyPrice: listing.nightly_price || 0, cleaningFee: listing.cleaning_fee || 0, checkIn, checkOut, minimumNights: listing.min_stay_nights });
      } catch {
        await connection.rollback();
        return res.status(400).json({ error: 'Invalid dates or minimum stay not met' });
      }
    }
    const bookingCode = `SN${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const { nights, subtotal, total } = booking;
    const bookingHost = listing.agent_user_id || listing.owner_user_id;
    const venueBuffer = bookingKind === 'venue'
      ? Number(typeof listing.venue_rules === 'string' ? JSON.parse(listing.venue_rules || '{}').bufferMinutes : listing.venue_rules?.bufferMinutes || 0)
      : 0;
    const [result] = await connection.execute(
      `INSERT INTO bookings
       (booking_code,listing_id,guest_user_id,host_user_id,booking_kind,appointment_at,check_in,check_out,
        rental_period,rental_periods,rental_rate,guests,currency,nightly_rate,nights,subtotal,cleaning_fee,
        total_amount,start_time,end_time,event_type,venue_addons,venue_buffer_minutes,status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "pending")`,
      [
        bookingCode, validListingId, req.session.user.id, bookingHost, bookingKind, normalizedAppointment,
        checkIn, checkOut, isRental ? rentalPeriod : null, isRental ? booking.rentalPeriods : null,
        isRental ? booking.rentalRate : null, guests, listing.currency,
        isViewing || isRental ? 0 : listing.nightly_price || 0,
        booking.nights || 1, subtotal, isViewing || isRental ? 0 : listing.cleaning_fee || 0, total,
        bookingKind === 'venue' ? startTime : null,
        bookingKind === 'venue' ? endTime : null,
        bookingKind === 'venue' ? String(eventType || '').slice(0, 80) || null : null,
        bookingKind === 'venue' ? JSON.stringify(Array.isArray(addons) ? addons : []) : null,
        venueBuffer
      ]
    );
    if (!isViewing && !isRental) {
      for (let date = new Date(`${checkIn}T00:00:00Z`); date < new Date(`${checkOut}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + 1)) {
        await connection.execute('INSERT INTO booking_date_locks (listing_id, stay_date, booking_id, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE))', [validListingId, date.toISOString().slice(0, 10), result.insertId]);
      }
    }
    const response = { bookingId: result.insertId, bookingCode, amount: total, bookingKind };
    if (idempotencyKey) await connection.execute('INSERT INTO request_idempotency (user_id, idempotency_key, response_json) VALUES (?, ?, ?)', [req.session.user.id, idempotencyKey, JSON.stringify(response)]);
    await connection.commit();
    await audit(req, 'booking_created', 'booking', result.insertId, { listingId: validListingId });
    const venueSchedule = [checkIn, startTime && endTime ? `${startTime}-${endTime}` : null, eventType].filter(Boolean).join(' · ');
    const rentalSchedule = isRental
      ? `${booking.rentalPeriods} ${booking.rentalPeriod} period${booking.rentalPeriods === 1 ? '' : 's'} · ${listing.currency || 'TZS'} ${total.toLocaleString()}`
      : null;
    const bookingRecipients = [...new Set([
      listing.owner_user_id,
      listing.agent_user_id,
      listing.managing_agent_id
    ].filter(Boolean))];
    for (const recipientId of bookingRecipients) {
      void notifyUser(recipientId, {
        type: 'booking_request',
        title: isViewing ? 'New viewing request' : isRental ? 'New rental request' : bookingKind === 'venue' ? 'New venue booking request' : 'New stay request',
        body: isViewing
          ? `Viewing requested for ${listing.title || 'your listing'} at ${normalizedAppointment} UTC.`
          : isRental
            ? `Long-term rental requested for ${listing.title || 'your listing'} · ${rentalSchedule} · ${checkIn} to ${checkOut}.`
          : bookingKind === 'venue'
            ? `Venue request for ${listing.title || 'your listing'} · ${venueSchedule}.`
            : `Stay requested for ${listing.title || 'your listing'} from ${checkIn} to ${checkOut}.`,
        data: { bookingId: result.insertId, listingId }
      }).catch(error => console.error('Owner/agent booking notification failed:', error.message));
    }
    void notifyUser(req.session.user.id, {
      type: 'booking_created',
      title: isViewing ? 'Viewing request sent' : isRental ? 'Rental request sent' : bookingKind === 'venue' ? 'Venue request sent' : 'Stay request sent',
      body: isViewing
        ? `${listing.title || 'Your selected property'} · viewing requested for ${normalizedAppointment} UTC.`
        : isRental
          ? `${listing.title || 'Your selected home'} · ${rentalSchedule} · awaiting agent review.`
        : bookingKind === 'venue'
          ? `${listing.title || 'Your selected venue'} · ${venueSchedule} · awaiting agent review.`
          : `${listing.title || 'Your selected home'} · awaiting agent review.`,
      data: { bookingId: result.insertId, listingId, status: 'pending' }
    }).catch(error => console.error('Tenant booking notification failed:', error.message));
    res.status(201).json(response);
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Those dates are no longer available' });
    next(error);
  } finally { connection.release(); }
});

app.post('/api/bookings/:id/payments', requireAuth, requireBookingCustomer, async (req, res, next) => {
  const bookingId = positiveId(req.params.id);
  const method = req.body.method === 'hosted' || req.body.method === 'wallet_push' ? req.body.method : null;
  if (!bookingId) return res.status(400).json({ error: 'Choose a valid booking.' });
  if (!method) return res.status(400).json({ error: 'Choose hosted checkout or mobile money.' });
  if (!isSelcomConfigured()) return res.status(503).json({ error: 'Online payments are not configured yet. Contact support for help.' });

  const connection = await pool.getConnection();
  let orderId;
  let buyer;
  let amount;
  let currency;
  try {
    await connection.beginTransaction();
    const [[booking]] = await connection.execute(
      `SELECT b.id, b.booking_kind bookingKind, b.status, b.payment_status paymentStatus,
        b.total_amount totalAmount, b.currency, u.email, u.phone,
        TRIM(CONCAT(COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))) buyerName
       FROM bookings b
       JOIN users u ON u.id=b.guest_user_id
       LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE b.id=? AND b.guest_user_id=? FOR UPDATE`,
      [bookingId, req.session.user.id]
    );
    if (!booking) {
      await connection.rollback();
      return res.status(404).json({ error: 'Booking not found.' });
    }
    if (!['stay', 'venue'].includes(booking.bookingKind)
      || !['payment_pending', 'confirmed', 'completed'].includes(booking.status)
      || !['unpaid', 'failed'].includes(booking.paymentStatus)) {
      await connection.rollback();
      return res.status(409).json({ error: 'This booking is not eligible for online payment.' });
    }
    amount = Number(booking.totalAmount);
    currency = String(booking.currency || '').toUpperCase();
    if (currency !== 'TZS' || !Number.isSafeInteger(amount) || amount <= 0) {
      await connection.rollback();
      return res.status(409).json({ error: 'This booking does not have a payable TZS total.' });
    }
    buyer = {
      email: String(booking.email || '').trim(),
      name: String(booking.buyerName || '').trim() || 'Makazi Go guest',
      phone: normalizeTanzaniaPhone(booking.phone)
    };
    if (!buyer.email || !buyer.phone) {
      await connection.rollback();
      return res.status(400).json({ error: 'Add an email address and phone number to your account before paying.' });
    }

    const [[existingPayment]] = await connection.execute(
      `SELECT provider_payment_id orderId, payment_method method, checkout_url checkoutUrl
       FROM payments WHERE booking_id=? AND provider='selcom' AND status='pending'
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [bookingId]
    );
    if (existingPayment) {
      await connection.commit();
      return res.json({
        orderId: existingPayment.orderId,
        status: 'pending',
        method: existingPayment.method,
        checkoutUrl: existingPayment.checkoutUrl,
        message: 'A payment request is already in progress. Check its status before starting another.'
      });
    }

    orderId = `SN${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    await connection.execute(
      `INSERT INTO payments
       (booking_id, purpose, provider, payment_method, provider_payment_id, amount, currency, status)
       VALUES (?, 'booking', 'selcom', ?, ?, ?, ?, 'pending')`,
      [bookingId, method, orderId, amount, currency]
    );
    await connection.commit();
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    return next(error);
  } finally {
    connection.release();
  }

  try {
    const checkout = await beginSelcomCheckout({
      orderId,
      buyer,
      amount,
      description: `Makazi Go booking ${bookingId}`,
      method,
      config: getSelcomConfig()
    });
    await pool.execute(
      'UPDATE payments SET provider_reference=?, checkout_url=? WHERE provider="selcom" AND provider_payment_id=?',
      [checkout.reference, checkout.checkoutUrl, orderId]
    );
    res.status(201).json({
      orderId,
      status: 'pending',
      method,
      checkoutUrl: checkout.checkoutUrl,
      message: method === 'wallet_push'
        ? checkout.message || 'Approve the payment request on your mobile phone.'
        : 'Continue to Selcom to complete your payment.'
    });
  } catch (error) {
    console.error('Selcom booking checkout could not be started:', error.message);
    if (error.definitive) {
      await pool.execute(
        'UPDATE payments SET status="failed" WHERE provider="selcom" AND provider_payment_id=? AND status="pending"',
        [orderId]
      );
      return res.status(502).json({ error: 'Selcom rejected the checkout request. Please review your account details or contact support.' });
    }
    res.status(202).json({
      orderId,
      status: 'pending',
      method,
      checkoutUrl: null,
      message: 'Selcom has not confirmed the checkout response. Check payment status before trying again.'
    });
  }
});

app.get('/api/payments/selcom/:orderId', requireAuth, async (req, res, next) => {
  try {
    const orderId = String(req.params.orderId || '');
    if (!/^[A-Za-z0-9._:-]{1,190}$/.test(orderId)) return res.status(400).json({ error: 'Choose a valid payment order.' });
    const professionalId = agentOwnerId(req) || req.session.user.id;
    const [[payment]] = await pool.execute(
      `SELECT p.status, p.purpose, p.booking_id bookingId, b.status bookingStatus,
        b.payment_status paymentStatus
       FROM payments p
       LEFT JOIN bookings b ON b.id=p.booking_id
       LEFT JOIN professional_subscriptions ps ON ps.id=p.subscription_id
       WHERE p.provider='selcom' AND p.provider_payment_id=?
         AND (b.guest_user_id=? OR ps.user_id=?)`,
      [orderId, req.session.user.id, professionalId]
    );
    if (!payment) return res.status(404).json({ error: 'Payment order not found.' });
    let status = payment.status;
    let bookingStatus = payment.bookingStatus || null;
    let paymentStatus = payment.paymentStatus || payment.status;
    if (status === 'pending') {
      if (!isSelcomConfigured()) return res.status(503).json({ error: 'Online payments are not configured yet.' });
      const current = await reconcileSelcomPayment(orderId);
      status = current.status;
      bookingStatus = current.bookingStatus;
      paymentStatus = current.paymentStatus;
    }
    res.json({ orderId, status, bookingStatus, paymentStatus });
  } catch (error) { next(error); }
});

// The Django service owns the administrator console.
const redirectToDjangoAdmin = (_req, res) => res.redirect(302, `${djangoAdminUrl}/admin/`);
app.get('/admin/', redirectToDjangoAdmin);
app.get('/posts.html', (_req, res) => res.redirect('/index.html#explore'));
app.get(['/explore', '/explore/'], async (_req, res, next) => {
  try {
    const html = await readFile(path.resolve(process.cwd(), 'dist', 'index.html'), 'utf8');
    res.type('html').send(html);
  } catch (error) { next(error); }
});
app.get(['/privacy', '/terms', '/help'], (req, res) => {
  const pages = {
    '/privacy': ['Privacy at Makazi Go', 'Optional analytics are off until you opt in. On the website, Google Analytics may use cookies and device identifiers; Makazi Go stores daily booking-funnel totals without account or listing identifiers. In the mobile app, only aggregate daily funnel totals are recorded. You can change these choices later in Cookie settings on the website or Optional analytics in app settings. Contact support to request access or correction of your account data.'],
    '/terms': ['Makazi Go terms', 'Makazi Go connects guests with property professionals. Listing information, availability, and booking requests are subject to host confirmation and the applicable laws of Tanzania.'],
    '/help': ['Makazi Go help center', 'Need help with a listing, account, or booking? Contact support and include the listing title and request ID so our team can assist you quickly.']
  };
  const [title, body] = pages[req.path] || pages['/help'];
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/styles.css"></head><body><main class="section" style="max-width:760px;margin:0 auto;min-height:70vh"><p class="eyebrow">Makazi Go</p><h1>${title}</h1><p>${body}</p><p><a class="primary" href="/">Return home <span>→</span></a></p></main></body></html>`);
});
// Only the public application shell should be reachable from the project root.
// Keep source, database files, dependencies, and private storage out of static hosting.
app.use((req, res, next) => {
  const pathname = decodeURIComponent(req.path).replace(/^\/+/, '').toLowerCase();
  const blocked = /^(?:server|database|node_modules|storage|tests|dist|\.git)(?:\/|$)|^(?:\.env|package(?:-lock)?\.json|vite\.config\.)/;
  if (blocked.test(pathname)) return res.status(404).end();
  next();
});
app.get('/app.js', async (_req, res, next) => {
  try {
    const source = await readFile(path.resolve(process.cwd(), 'app.js'), 'utf8');
    const browserSource = source.replace(
      "import L from 'leaflet';\nimport 'leaflet/dist/leaflet.css';",
      "import * as L from '/vendor/leaflet-src.esm.js';\nconst leafletStyles = document.createElement('link');\nleafletStyles.rel = 'stylesheet';\nleafletStyles.href = '/vendor/leaflet.css';\ndocument.head.append(leafletStyles);"
    );
    res.type('application/javascript').send(browserSource);
  } catch (error) {
    next(error);
  }
});
app.use('/api', createAgentEcosystemRouter({
  pool,
  requireAuth,
  requireAgentAccess,
  requireAdminAccess,
  requireRole,
  agentOwnerId,
  audit
}));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Makazi Go API route not found. Refresh the page and restart the application.' }));
app.use((req, res, next) => {
  const route = resolveLegacyAiRoute(req.method, req.path);
  if (!route) return next();
  res.set('Cache-Control', 'no-store');
  if (route.location) return res.redirect(route.status, route.location);
  if (route.allow) res.set('Allow', route.allow);
  return res.status(route.status).json({ error: route.error });
});
app.get(['/', '/index.html', '/listings.html'], async (req, res, next) => {
  try {
    const fileName = req.path === '/listings.html' ? 'listings.html' : 'index.html';
    const template = await readFile(path.resolve(process.cwd(), 'dist', fileName), 'utf8');
    const canonicalPath = fileName === 'index.html' ? '/' : '/listings.html';
    const canonicalUrl = new URL(canonicalPath, publicAppUrl()).href;
    res.type('html').send(renderCanonicalPageHtml(template, canonicalUrl));
  } catch (error) { next(error); }
});
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(buildRobotsTxt(publicAppUrl()));
});
app.get('/sitemap.xml', async (_req, res, next) => {
  try {
    const [listings] = await pool.query(
      `SELECT id,title,updated_at
       FROM listings
       WHERE status='published' AND deleted_at IS NULL
       ORDER BY updated_at DESC, id DESC
       LIMIT 10000`
    );
    const [locations] = await pool.query(
      `SELECT neighborhood,city,region,COUNT(*) listingCount
       FROM listings
       WHERE status='published' AND deleted_at IS NULL
         AND (NULLIF(TRIM(city),'') IS NOT NULL OR NULLIF(TRIM(neighborhood),'') IS NOT NULL)
       GROUP BY neighborhood,city,region
       HAVING COUNT(*)>=3
       ORDER BY listingCount DESC,region,city,neighborhood
       LIMIT 1000`
    );
    res.type('application/xml').send(buildSitemapXml(publicAppUrl(), listings, locations));
  } catch (error) { next(error); }
});
async function loadSeoLocations() {
  const [locations] = await pool.query(
    `SELECT neighborhood,city,region,COUNT(*) listingCount
     FROM listings
     WHERE status='published' AND deleted_at IS NULL
       AND (NULLIF(TRIM(city),'') IS NOT NULL OR NULLIF(TRIM(neighborhood),'') IS NOT NULL)
     GROUP BY neighborhood,city,region
     HAVING COUNT(*)>=3
     ORDER BY listingCount DESC,region,city,neighborhood
     LIMIT 1000`
  );
  return buildLocationLandingPages(locations);
}
app.get('/locations/', async (_req, res, next) => {
  try {
    const locations = await loadSeoLocations();
    res.type('html').send(renderLocationIndexPage(publicAppUrl(), locations));
  } catch (error) { next(error); }
});
app.get(/^\/locations\/([a-z0-9-]+)\/?$/, async (req, res, next) => {
  try {
    const locations = await loadSeoLocations();
    const location = locations.find(item => item.path === `/locations/${req.params[0]}/`);
    if (!location) return res.status(404).send('Location guide not found');
    const [listings] = await pool.query(
      `SELECT l.id,l.title,l.description,l.city,l.neighborhood,l.region,l.currency,
              l.transaction_type transactionType,l.sale_price salePrice,
              l.nightly_price nightlyPrice,l.monthly_price monthlyPrice,l.yearly_price yearlyPrice,
              COALESCE(pt.name,'Property') propertyType,
              (SELECT lm.public_url FROM listing_media lm
               WHERE lm.listing_id=l.id
               ORDER BY lm.is_cover DESC,lm.sort_order ASC,lm.id ASC LIMIT 1) coverUrl
       FROM listings l
       LEFT JOIN property_types pt ON pt.id=l.property_type_id
       WHERE l.status='published' AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}
         AND COALESCE(l.neighborhood,'')=COALESCE(?,'')
         AND COALESCE(l.city,'')=COALESCE(?,'')
         AND COALESCE(l.region,'')=COALESCE(?,'')
       ORDER BY l.updated_at DESC,l.id DESC
       LIMIT 100`,
      [location.neighborhood || null, location.city || null, location.region || null]
    );
    const html = renderLocationLandingPage(publicAppUrl(), location, listings);
    if (!html) return res.status(404).send('Location guide not found');
    res.type('html').send(html);
  } catch (error) { next(error); }
});
app.get(/^\/properties\/([a-z0-9-]+)\/?$/, async (req, res, next) => {
  try {
    const listingPath = req.params[0];
    const pathMatch = listingPath.match(/^(?:([1-9]\d*)|[a-z0-9-]+-([1-9]\d*))$/);
    if (!pathMatch) return res.status(404).send('Property not found');
    const listingId = pathMatch[1] || pathMatch[2];
    const [[listing]] = await pool.query(
      `SELECT l.id,l.title,l.description,l.city,l.neighborhood,l.region,l.currency,
         l.sale_price salePrice,l.nightly_price nightlyPrice,l.monthly_price monthlyPrice,
         l.yearly_price yearlyPrice,COALESCE(pt.name,'Property') propertyType,
         (SELECT lm.public_url FROM listing_media lm
          WHERE lm.listing_id=l.id
          ORDER BY lm.is_cover DESC, lm.sort_order ASC, lm.id ASC
          LIMIT 1) coverUrl
       FROM listings l LEFT JOIN property_types pt ON pt.id=l.property_type_id
       WHERE l.id=? AND l.status='published' AND l.deleted_at IS NULL
         AND ${listingPlanVisibilitySql('l')}`,
      [listingId]
    );
    if (!listing) return res.status(404).send('Property not found');
    const canonicalPath = listingCanonicalPath(listing);
    if (req.path !== canonicalPath) {
      const requestedUrl = new URL(req.originalUrl, publicAppUrl());
      requestedUrl.pathname = canonicalPath;
      return res.redirect(301, `${requestedUrl.pathname}${requestedUrl.search}`);
    }
    const template = await readFile(path.resolve(process.cwd(), 'dist', 'listing-detail.html'), 'utf8');
    const canonicalUrl = new URL(canonicalPath, publicAppUrl()).href;
    res.type('html').send(renderListingSeoHtml(template, listing, canonicalUrl));
  } catch (error) { next(error); }
});
app.use('/assets', express.static(path.resolve(process.cwd(), 'dist', 'assets'), {
  fallthrough: true,
  index: false,
  maxAge: '1d',
  setHeaders: res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
}));
app.use(express.static(path.resolve(process.cwd(), 'dist')));
app.use((error, req, res, _next) => {
  const multerStatus = typeof error.code === 'string' && error.code.startsWith('LIMIT_')
    ? error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
    : null;
  const candidateStatus = error.statusCode || error.status || multerStatus;
  const status = Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus < 600 ? candidateStatus : 500;
  const errorCode = typeof error.code === 'string' && /^[A-Z0-9_]{1,60}$/.test(error.code)
    ? error.code
    : null;
  const errorType = typeof error.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,59}$/.test(error.name)
    ? error.name
    : 'Error';
  console.error(JSON.stringify({
    level: 'error',
    event: status >= 500 ? 'request_failed' : 'request_rejected',
    requestId: req.requestId,
    method: req.method,
    route: routeTemplateForRequest(req),
    errorType,
    code: errorCode,
  }));
  if (status >= 500) recordSecurityAlertSafely('server_error', 'api', req);
  if (res.headersSent) return;
  const message = status === 500 ? 'Internal server error' : error.message;
  const response = { error: message, requestId: req.requestId };
  const planLimit = planLimitResponse(error);
  if (planLimit) {
    Object.assign(response, planLimit);
    if (req.session?.user?.id) {
      void notifyUser(req.session.user.id, {
        type: 'plan_limit_reached',
        title: 'You reached a plan limit',
        body: `You have reached the ${String(planLimit.limit || 'current plan')} limit. Upgrade your plan to unlock more usage.`,
        data: {
          limit: planLimit.limit,
          currentUsage: planLimit.currentUsage,
          limitValue: planLimit.limitValue,
          suggestedUpgradePlan: planLimit.suggestedUpgradePlan
        },
        channels: ['in_app'],
        dedupeKey: `plan-limit:${req.session.user.id}:${planLimit.limit}:${new Date().toISOString().slice(0, 10)}`
      }).catch(notificationError => console.error('Plan limit notification could not be queued:', notificationError.message));
    }
  } else if (error.code === 'PLAN_CONFIGURATION_MISSING') {
    response.code = error.code;
  }
  res.status(status).json(response);
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
assertDatabaseConnection()
  .then(ensureSchemaMigrations)
  .then(ensureListingPricePrecision)
  .then(ensureListingAmenityIdPrecision)
  .then(ensureOperationalTables)
  .then(ensureSessionTable)
  .then(loadRuntimeConfig)
  .then(() => app.listen(port, host, () => {
    console.log(`Makazi Go server listening on http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`);
    console.log(JSON.stringify({
      level: 'info',
      event: 'ga4_configuration',
      propertyId: process.env.GA4_PROPERTY_ID || null,
      credentialsConfigured: Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS),
      credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS || null
    }));
    startNotificationWorker();
    startNotificationScheduler();
    startRecommendationSearchQueueWorker(pool);
    setInterval(async () => {
      try {
        const [rows] = await pool.query('SELECT id, title, body, audience FROM announcements WHERE status="scheduled" AND scheduled_for IS NOT NULL AND scheduled_for<=UTC_TIMESTAMP() LIMIT 20');
        for (const announcement of rows) {
          await deliverAnnouncement(announcement.id, announcement.title, announcement.body, announcement.audience);
          await pool.execute('UPDATE announcements SET status="published", published_at=UTC_TIMESTAMP() WHERE id=? AND status="scheduled"', [announcement.id]);
        }
      } catch (error) { console.error('Scheduled announcement processing failed:', error.message); }
    }, 60 * 1000);
    setInterval(() => { void loadRuntimeConfig(); }, 30 * 1000);
  }))
  .catch(error => { console.error('Database connection failed:', error.message); process.exitCode = 1; });

/*x*/
