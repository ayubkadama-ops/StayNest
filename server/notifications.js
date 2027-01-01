import crypto from 'node:crypto';
import { pool } from './db.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { sendBrandedEmail } from './email.js';

const EMAIL_DELAY_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 5;
export const EVENT_PREFERENCES = [
  'saved_searches',
  'price_drops',
  'booking_updates',
  'messages',
  'followed_agents',
  'marketing',
  'listing_updates',
  'organization_updates',
  'subscription_updates'
];

const eventCopy = {
  account_deleted: ['Your Makazi Go account was deleted', 'Your account deletion is complete. Any legally required transaction records may be retained.'],
  booking_about_to_expire: ['A booking request needs your reply', "Reply to this booking request soon to keep the guest's dates available."],
  booking_balance_due: ['Your booking balance is due soon', 'A remaining balance is due before check-in. Open your booking to review payment options.'],
  booking_checkin_reminder: ['Your stay is coming up', 'Your check-in is in two days. Review the address and host contact details below.'],
  booking_created: ['Your booking request was sent', 'We sent your request to the host. We will let you know when they respond.'],
  booking_declined: ['Your booking request was declined', 'The host cannot accept this request. You can browse similar available homes.'],
  booking_lapsed: ['Your booking request expired', 'The host did not respond before the request expired. You can send a new request or browse similar homes.'],
  booking_request: ['A guest sent a booking request', 'A guest is waiting for your response. Review the dates and respond from your bookings.'],
  booking_review_request: ['How was your stay?', 'Your stay has ended. Share a review to help other guests and hosts.'],
  booking_rescheduled: ['A guest changed booking dates', 'Review the updated dates and respond to the booking request.'],
  listing_hidden_plan_limit: ['Your listing plan limit changed', 'Existing published listings remain visible. Your plan limit applies when adding new listings.'],
  listing_pending_review: ['Your listing was submitted', 'Your listing is under review. We will email you when its status changes.'],
  listing_published: ['Your listing is approved', 'Your listing is now published and visible to guests.'],
  listing_rejected: ['Your listing needs changes', 'Review the moderation reason and update your listing before resubmitting.'],
  new_message: ['You have a new Makazi Go message', 'You have unread messages. Open your inbox to reply.'],
  payment_completed: ['Your payment was received', 'Your payment was completed. Keep this email as your receipt.'],
  payment_failed: ['Your payment was not completed', 'Your payment did not go through. Review the booking and try another payment method.'],
  payment_pending_reminder: ['Your payment is still pending', 'Your payment has not completed yet. Check its status before trying again.'],
  payment_refunded: ['Your refund was issued', 'A refund was issued for your payment. The time it takes to appear depends on your payment provider.'],
  password_changed: ['Your Makazi Go password was changed', 'Your account password was changed. If you did not make this change, contact support immediately.'],
  security_new_device: ['New sign-in to your Makazi Go account', 'We noticed a successful sign-in from a new network. If this was not you, change your password and contact support.'],
  security_suspicious_login: ['Security alert for your Makazi Go account', 'We noticed a sign-in after several failed attempts. If this was not you, change your password and contact support.'],
  subscription_activated: ['Your Makazi Go plan is active', 'Your plan is active. Your included listings, organization, and agent limits are now available.'],
  subscription_downgrade_applied: ['Your Makazi Go plan changed', 'Your new plan has lower limits. Existing published listings remain visible; listing limits apply when adding listings.'],
  subscription_expiry_reminder: ['Your Makazi Go plan expires in 3 days', 'Renew or change your plan to keep your current limits.'],
  subscription_grace_started: ['Your plan is in its grace period', 'Your paid limits remain available during grace. Existing published listings stay visible after grace; the free-plan limit applies when adding listings.'],
  subscription_expired: ['Your Makazi Go plan has expired', 'Your account has moved to the free plan. Existing published listings remain visible; upgrade to add listings beyond the free-plan limit or restore other paid features.']
};

export function isMandatoryEvent(type) {
  return /^(security_|password_changed|account_deleted|account_deletion_requested|payment_|refund_)/.test(type)
    || /(^|_)payment_/.test(type);
}

export function preferenceForEvent(type) {
  if (type === 'plan_limit_reached') return null;
  if (/^(security_|password_changed|account_deleted|payment_|refund_)/.test(type)) return null;
  if (type === 'announcement' || type.startsWith('marketing_')) return 'marketing';
  if (type === 'new_message' || type.startsWith('message_')) return 'messages';
  if (type.startsWith('booking_')) return 'booking_updates';
  if (type === 'response_time_nudge') return 'booking_updates';
  if (type.startsWith('listing_agent_')) return 'organization_updates';
  if (type.startsWith('listing_') || type === 'owner_listing_published') return 'listing_updates';
  if (type === 'agent_review_received') return 'listing_updates';
  if (type.startsWith('organization_')
    || type.startsWith('owner_business_')
    || type.startsWith('subagent_')
    || type.startsWith('verification_')
    || type === 'team_access_updated'
    || type === 'role_changed') return 'organization_updates';
  if (type.startsWith('subscription_') || type.startsWith('plan_')) return 'subscription_updates';
  if (type === 'agent_followed' || type.startsWith('followed_agent_')) return 'followed_agents';
  if (type.startsWith('saved_search_')) return 'saved_searches';
  if (type.startsWith('price_drop_')) return 'price_drops';
  return null;
}

function appUrl() {
  return String(process.env.PUBLIC_APP_URL || process.env.APP_ORIGIN || 'https://staynest-np7j.onrender.com').replace(/\/$/, '');
}

function actionForEvent(type, data) {
  if (Number(data.bookingId)) return { url: `${appUrl()}/index.html?bookingId=${Number(data.bookingId)}`, label: 'View booking' };
  if (Number(data.subscriptionId)) return { url: `${appUrl()}/index.html?managePlans=account`, label: 'View your plan' };
  if (Number(data.paymentId) && type.startsWith('payment_')) return { url: `${appUrl()}/index.html?managePlans=account`, label: 'Review payment' };
  if (Number(data.listingId)) return { url: `${appUrl()}/index.html?listing=${Number(data.listingId)}`, label: 'View listing' };
  if (Number(data.conversationId)) return { url: `${appUrl()}/index.html?messages=1&conversationId=${Number(data.conversationId)}`, label: 'Open your inbox' };
  if (Number(data.organizationInvitationId)) return { url: `${appUrl()}/index.html?notifications=1`, label: 'Review invitation' };
  if (type.startsWith('subscription_') || type.startsWith('plan_')) return { url: `${appUrl()}/index.html?managePlans=account`, label: 'View your plan' };
  return { url: `${appUrl()}/index.html?notifications=1`, label: 'Open Makazi Go' };
}

function unsubscribeUrl(userId) {
  const secret = process.env.APP_ENCRYPTION_KEY || process.env.SESSION_SECRET;
  if (!secret) throw new Error('APP_ENCRYPTION_KEY or SESSION_SECRET is required for unsubscribe links');
  const expires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  const value = `${Number(userId)}.${expires}`;
  const signature = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  return `${appUrl()}/api/email/unsubscribe?token=${encodeURIComponent(`${value}.${signature}`)}`;
}

export function verifyUnsubscribeToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) return null;
  const userId = Number(parts[0]);
  const expires = Number(parts[1]);
  const secret = process.env.APP_ENCRYPTION_KEY || process.env.SESSION_SECRET;
  if (!Number.isSafeInteger(userId) || userId < 1 || !Number.isSafeInteger(expires)
    || expires <= Math.floor(Date.now() / 1000) || !secret) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  let actual;
  try { actual = Buffer.from(parts[2], 'base64url'); } catch { return null; }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected) ? userId : null;
}

export function buildNotificationEmail({ userId, type, title, body, data = {} }) {
  const [subject, guidance] = eventCopy[type] || [title, 'Sign in to Makazi Go to review this update.'];
  const action = actionForEvent(type, data);
  const optional = preferenceForEvent(type) === 'marketing';
  const text = `Hello,\n\n${guidance}\n\n${body}${optional ? '\n\nYou are receiving optional Makazi Go updates because you opted in.' : ''}`;
  return {
    subject,
    text,
    actionUrl: action.url,
    actionLabel: action.label,
    unsubscribeUrl: optional ? unsubscribeUrl(userId) : undefined
  };
}

async function deliverSms(to, text) {
  if (!process.env.SMS_API_URL || !process.env.SMS_API_KEY) return false;
  const response = await fetch(process.env.SMS_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SMS_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: process.env.SMS_FROM, to, body: text })
  });
  if (!response.ok) throw new Error(`SMS provider returned ${response.status}`);
  return true;
}

async function deliverExpoPush(userId, { title, body, data }) {
  const [devices] = await pool.execute(
    'SELECT id, expo_push_token token FROM notification_devices WHERE user_id=? AND enabled=TRUE',
    [userId]
  );
  if (!devices.length) return 0;

  let delivered = 0;
  for (let offset = 0; offset < devices.length; offset += 100) {
    const batch = devices.slice(offset, offset + 100);
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(batch.map(device => ({
        to: device.token,
        title,
        body,
        data,
        sound: 'default',
        priority: 'high',
        ttl: 60 * 60 * 24,
        channelId: 'makazi-go-updates'
      })))
    });
    if (!response.ok) throw new Error(`Expo push service returned ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload.data) || payload.data.length !== batch.length) {
      throw new Error('Expo push service returned an invalid ticket response');
    }

    for (let index = 0; index < payload.data.length; index += 1) {
      const ticket = payload.data[index];
      if (ticket.status === 'ok') {
        delivered += 1;
      } else if (ticket.details?.error === 'DeviceNotRegistered') {
        await pool.execute('UPDATE notification_devices SET enabled=FALSE WHERE id=?', [batch[index].id]);
      } else {
        throw new Error(`Expo push ticket failed: ${String(ticket.message || ticket.details?.error || 'unknown error').slice(0, 300)}`);
      }
    }
  }
  return delivered;
}

async function createJob({ notificationId = null, deliveryId = null, userId = null, email = null, type, channel, payload, availableAt, dedupeKey = null }) {
  const [result] = await pool.execute(
    `INSERT INTO notification_delivery_jobs
     (notification_id,delivery_id,user_id,recipient_email,type,channel,status,payload_encrypted,available_at,dedupe_key)
     VALUES (?,?,?,?,?,?,'queued',?,COALESCE(?,UTC_TIMESTAMP()),?)
     ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`,
    [
      notificationId,
      deliveryId,
      userId,
      email,
      type.slice(0, 80),
      channel,
      encryptSecret(JSON.stringify(payload)),
      availableAt || null,
      dedupeKey
    ]
  );
  return Number(result.insertId);
}

export async function queueEmail({ userId = null, to, type, subject, text, actionUrl, actionLabel, dedupeKey = null }) {
  if (!to) return false;
  await createJob({
    userId,
    email: to,
    type,
    channel: 'email',
    payload: { subject, text, actionUrl, actionLabel },
    dedupeKey: dedupeKey ? `${dedupeKey}:email`.slice(0, 190) : null
  });
  return true;
}

async function readPreferences(userId) {
  const columns = EVENT_PREFERENCES.join(', ');
  const [[preferences]] = await pool.execute(
    `SELECT ${columns} FROM user_notification_preferences WHERE user_id=?`,
    [userId]
  );
  return Object.fromEntries(EVENT_PREFERENCES.map(key => [
    key,
    preferences ? Boolean(preferences[key]) : key !== 'marketing'
  ]));
}

export async function notifyUser(userId, {
  type, title, body, data = {}, channels = null, dedupeKey = null, bypassPreferences = false
}) {
  const normalizedUserId = Number(userId);
  if (!Number.isSafeInteger(normalizedUserId) || normalizedUserId < 1) throw new Error('Notification recipient is invalid');
  if (!type || !title || !body) throw new Error('Notification type, title, and body are required');

  const [[user]] = await pool.execute(
    'SELECT id, email, phone FROM users WHERE id=? AND status IN ("active","pending")',
    [normalizedUserId]
  );
  if (!user) throw new Error('Notification recipient not found');
  const preferences = await readPreferences(normalizedUserId);
  const preference = preferenceForEvent(type);
  const mandatory = isMandatoryEvent(type);
  if (!mandatory && !bypassPreferences && preference && !preferences[preference]) return { suppressed: true };

  if (dedupeKey) {
    const [[existing]] = await pool.execute('SELECT id FROM notifications WHERE event_key=? LIMIT 1', [dedupeKey]);
    if (existing) return { duplicate: true, notificationId: Number(existing.id) };
  }

  let notificationId;
  try {
    const [notification] = await pool.execute(
      'INSERT INTO notifications (user_id,type,title,body,data,event_key) VALUES (?,?,?,?,?,?)',
      [normalizedUserId, type.slice(0, 60), title.slice(0, 180), body, JSON.stringify(data), dedupeKey]
    );
    notificationId = Number(notification.insertId);
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY' || !dedupeKey) throw error;
    const [[existing]] = await pool.execute('SELECT id FROM notifications WHERE event_key=? LIMIT 1', [dedupeKey]);
    if (!existing) throw error;
    return { duplicate: true, notificationId: Number(existing.id) };
  }

  const [delivery] = await pool.execute(
    'INSERT INTO notification_deliveries (user_id,type,status) VALUES (?,?,"pending")',
    [normalizedUserId, type.slice(0, 60)]
  );
  const requestedChannels = channels || ['push', 'email'];
  const deliveryData = { ...data, type };
  const messageBatchKey = type === 'new_message'
    ? `message-batch:${normalizedUserId}:${Math.floor(Date.now() / EMAIL_DELAY_MS)}`
    : null;

  for (const channel of requestedChannels) {
    if (channel === 'in_app') continue;
    if (!['push', 'email', 'sms'].includes(channel)) throw new Error(`Unsupported notification channel: ${channel}`);
    const channelDedupeKey = messageBatchKey || (dedupeKey ? `${dedupeKey}:${channel}` : null);
    const delay = channel === 'email' && type === 'new_message' ? EMAIL_DELAY_MS : 0;
    const availableAt = delay ? new Date(Date.now() + delay) : null;
    const payload = channel === 'email'
      ? {
          ...buildNotificationEmail({ userId: normalizedUserId, type, title, body, data }),
          groupedMessages: type === 'new_message'
        }
      : channel === 'push'
        ? { title, body, data: deliveryData }
        : { to: user.phone, text: body };

    const shouldQueue = channel !== 'sms' || (user.phone && process.env.SMS_API_URL && process.env.SMS_API_KEY);
    if (!shouldQueue) continue;
    const jobId = await createJob({
      notificationId,
      deliveryId: delivery.insertId,
      userId: normalizedUserId,
      email: channel === 'email' ? user.email : null,
      type,
      channel,
      payload,
      availableAt,
      dedupeKey: channelDedupeKey ? `${channelDedupeKey}:${channel}`.slice(0, 190) : null
    });
    if (channel === 'email' && messageBatchKey) {
      const [[emailJob]] = await pool.execute(
        'SELECT delivery_id deliveryId FROM notification_delivery_jobs WHERE id=?',
        [jobId]
      );
      if (Number(emailJob?.deliveryId) !== Number(delivery.insertId)) {
        await pool.execute(
          `UPDATE notification_deliveries
           SET status='in_app',delivered_at=UTC_TIMESTAMP(),
             metadata=JSON_SET(COALESCE(metadata,JSON_OBJECT()),'$.email','grouped')
           WHERE id=?`,
          [delivery.insertId]
        );
      }
    }
  }

  const queuedChannels = requestedChannels.filter(channel => channel !== 'in_app'
    && (channel !== 'sms' || (user.phone && process.env.SMS_API_URL && process.env.SMS_API_KEY)));
  if (!queuedChannels.length) {
    await pool.execute('UPDATE notification_deliveries SET status="in_app", delivered_at=UTC_TIMESTAMP() WHERE id=?', [delivery.insertId]);
  }
  return { notificationId, deliveryId: Number(delivery.insertId) };
}

async function deliverEmailJob(job, payload) {
  if (!job.recipient_email) return { skipped: true, reason: 'No email address is associated with this account' };
  if (payload.groupedMessages) {
    const [[row]] = await pool.execute(
      `SELECT COUNT(*) unreadCount FROM notifications
       WHERE user_id=? AND type='new_message' AND read_at IS NULL
         AND created_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 MINUTE)`,
      [job.user_id]
    );
    const unreadCount = Number(row?.unreadCount || 0);
    if (!unreadCount) return { skipped: true, reason: 'Messages were read before the email reminder' };
    if (unreadCount > 1) {
      payload.subject = `You have ${unreadCount} unread messages on Makazi Go`;
      payload.text = `Hello,\n\nYou have ${unreadCount} unread messages. Open your inbox to reply.`;
    }
  }
  const sent = await sendBrandedEmail({ to: job.recipient_email, ...payload });
  if (!sent) throw new Error('No email provider is configured; set SMTP or an email API before delivery');
  return { sent: true };
}

async function markDelivery(job, status, errorMessage = null) {
  await pool.execute(
    `UPDATE notification_delivery_jobs
     SET status=?,locked_at=NULL,sent_at=IF(?='sent',UTC_TIMESTAMP(),sent_at),last_error=?
     WHERE id=?`,
    [status, status, errorMessage ? String(errorMessage).slice(0, 500) : null, job.id]
  );
  if (job.delivery_id && status !== 'queued' && status !== 'processing') {
    await pool.execute(
      `UPDATE notification_deliveries
       SET status=IF(?='sent','sent',IF(status='sent','sent',?)),
         delivered_at=IF(?='sent',UTC_TIMESTAMP(),delivered_at),
         metadata=JSON_SET(COALESCE(metadata,JSON_OBJECT()), ?, ?),
         error_message=IF(? IS NULL,error_message,?) WHERE id=?`,
      [
        status,
        status === 'failed' ? 'failed' : 'in_app',
        status,
        `$.${job.channel}`,
        status,
        errorMessage ? String(errorMessage).slice(0, 500) : null,
        errorMessage ? String(errorMessage).slice(0, 500) : null,
        job.delivery_id
      ]
    );
  }
}

async function claimJobs(limit = 20) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [jobs] = await connection.query(
      `SELECT id,notification_id notificationId,delivery_id deliveryId,user_id userId,
        recipient_email recipientEmail,type,channel,payload_encrypted payload,attempts
       FROM notification_delivery_jobs
       WHERE (status='queued' AND available_at<=UTC_TIMESTAMP())
         OR (status='processing' AND locked_at<=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))
       ORDER BY available_at,id LIMIT ? FOR UPDATE`,
      [limit]
    );
    for (const job of jobs) {
      await connection.execute(
        `UPDATE notification_delivery_jobs
         SET status='processing',attempts=attempts+1,locked_at=UTC_TIMESTAMP()
         WHERE id=?`,
        [job.id]
      );
    }
    await connection.commit();
    return jobs.map(job => ({
      id: Number(job.id),
      notification_id: job.notificationId,
      delivery_id: job.deliveryId,
      user_id: job.userId,
      recipient_email: job.recipientEmail,
      type: job.type,
      channel: job.channel,
      payload: job.payload,
      attempts: Number(job.attempts) + 1
    }));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

let workerBusy = false;
export async function processNotificationQueue() {
  if (workerBusy) return;
  workerBusy = true;
  try {
    const jobs = await claimJobs();
    for (const job of jobs) {
      try {
        const payload = JSON.parse(decryptSecret(job.payload));
        if (job.channel === 'email') {
          const result = await deliverEmailJob(job, payload);
          await markDelivery(job, result.skipped ? 'skipped' : 'sent', result.reason);
        } else if (job.channel === 'push') {
          const delivered = await deliverExpoPush(job.user_id, payload);
          await markDelivery(job, delivered ? 'sent' : 'skipped', delivered ? null : 'No enabled push device is registered');
        } else {
          const sent = await deliverSms(payload.to, payload.text);
          await markDelivery(job, sent ? 'sent' : 'skipped', sent ? null : 'SMS delivery is not configured');
        }
      } catch (error) {
        const finalFailure = job.attempts >= MAX_ATTEMPTS;
        console.error(JSON.stringify({
          level: 'error',
          event: 'notification_delivery_failed',
          jobId: job.id,
          channel: job.channel,
          type: job.type,
          attempt: job.attempts,
          finalFailure,
          error: String(error.message || error).slice(0, 300)
        }));
        if (finalFailure) {
          await markDelivery(job, 'failed', error.message);
        } else {
          const delaySeconds = Math.min(60 * 60, 30 * (2 ** (job.attempts - 1)));
          await pool.execute(
            `UPDATE notification_delivery_jobs
             SET status='queued',locked_at=NULL,available_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? SECOND),last_error=?
             WHERE id=?`,
            [delaySeconds, String(error.message).slice(0, 500), job.id]
          );
        }
      }
    }
  } finally {
    workerBusy = false;
  }
}

export function startNotificationWorker() {
  const timer = setInterval(() => {
    void processNotificationQueue().catch(error => console.error('Notification queue processing failed:', error.message));
  }, 5000);
  timer.unref?.();
  return timer;
}
