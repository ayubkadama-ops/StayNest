import { pool } from './db.js';
import { notifyUser } from './notifications.js';
import { listingPlanVisibilitySql } from './subscriptions.js';

function dateOnly(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
}

async function notifyBookingOwners(booking, notification) {
  const [recipients] = await pool.execute(
    `SELECT DISTINCT u.id FROM bookings b
     JOIN listings l ON l.id=b.listing_id
     JOIN users u ON u.id IN (l.owner_user_id,l.agent_user_id,l.managing_agent_id,b.host_user_id)
     WHERE b.id=? AND u.status='active'`,
    [booking.id]
  );
  await Promise.all(recipients.map(({ id }) => notifyUser(id, notification)));
}

async function notifyPendingBookingReminders() {
  const [bookings] = await pool.query(
    `SELECT b.id,b.guest_user_id guestId,b.host_user_id hostId,l.title
     FROM bookings b JOIN listings l ON l.id=b.listing_id
     WHERE b.status='pending'
       AND b.created_at<=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 20 HOUR)
       AND b.created_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 24 HOUR)
     ORDER BY b.created_at LIMIT 100`
  );
  for (const booking of bookings) {
    await notifyBookingOwners(booking, {
      type: 'booking_about_to_expire',
      title: 'Booking request expires soon',
      body: `Please respond to the request for ${booking.title || 'your listing'} before it expires.`,
      data: { bookingId: Number(booking.id) },
      dedupeKey: `booking-reminder:${booking.id}`
    });
  }
}

async function expireUnansweredBookings() {
  const connection = await pool.getConnection();
  let expired = [];
  try {
    await connection.beginTransaction();
    const [bookings] = await connection.query(
      `SELECT b.id,b.guest_user_id guestId,b.host_user_id hostId,l.title
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       WHERE b.status='pending' AND b.created_at<=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 24 HOUR)
       ORDER BY b.created_at LIMIT 100 FOR UPDATE`
    );
    for (const booking of bookings) {
      const [result] = await connection.execute(
        'UPDATE bookings SET status="lapsed" WHERE id=? AND status="pending"',
        [booking.id]
      );
      if (result.affectedRows) {
        await connection.execute('DELETE FROM booking_date_locks WHERE booking_id=?', [booking.id]);
        expired.push(booking);
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  for (const booking of expired) {
    await notifyUser(booking.guestId, {
      type: 'booking_lapsed',
      title: 'Booking request expired',
      body: `The host did not respond to your request for ${booking.title || 'the selected listing'} within 24 hours.`,
      data: { bookingId: Number(booking.id) },
      dedupeKey: `booking-lapsed:${booking.id}`
    });
  }
}

async function notifyUpcomingStays() {
  const [checkIns] = await pool.query(
    `SELECT b.id,b.guest_user_id guestId,b.check_in checkIn,l.id listingId,l.title,
       l.address_line1 address,l.neighborhood,l.city,u.phone hostPhone
     FROM bookings b JOIN listings l ON l.id=b.listing_id
     LEFT JOIN users u ON u.id=b.host_user_id
     WHERE b.status='confirmed' AND b.check_in=DATE_ADD(UTC_DATE(),INTERVAL 2 DAY)
     ORDER BY b.id LIMIT 200`
  );
  for (const booking of checkIns) {
    const address = [booking.address, booking.neighborhood, booking.city].filter(Boolean).join(', ');
    await notifyUser(booking.guestId, {
      type: 'booking_checkin_reminder',
      title: 'Check-in in two days',
      body: `${booking.title || 'Your booking'} starts ${dateOnly(booking.checkIn)}.${address ? ` Address: ${address}.` : ''}${booking.hostPhone ? ` Host contact: ${booking.hostPhone}.` : ''}`,
      data: { bookingId: Number(booking.id), listingId: Number(booking.listingId) },
      dedupeKey: `booking-checkin:${booking.id}`
    });
  }

  await pool.execute(
    `UPDATE bookings SET status='completed'
     WHERE status='confirmed' AND check_out<UTC_DATE()`
  );
  const [checkouts] = await pool.query(
    `SELECT b.id,b.guest_user_id guestId,l.id listingId,l.title
     FROM bookings b JOIN listings l ON l.id=b.listing_id
     WHERE b.status='completed' AND b.check_out=DATE_SUB(UTC_DATE(),INTERVAL 1 DAY)
     ORDER BY b.id LIMIT 200`
  );
  for (const booking of checkouts) {
    await notifyUser(booking.guestId, {
      type: 'booking_review_request',
      title: 'Share a review of your stay',
      body: `Your stay at ${booking.title || 'your booked listing'} has ended. Leave a review for the host and help future guests.`,
      data: { bookingId: Number(booking.id), listingId: Number(booking.listingId) },
      dedupeKey: `booking-review:${booking.id}`
    });
  }
}

async function notifyListingsHiddenByPlanLimit() {
  const [listings] = await pool.query(
    `SELECT l.id,l.title,l.owner_user_id ownerId,l.agent_user_id agentId,
       l.managing_agent_id managingAgentId
     FROM listings l
     WHERE l.status='published' AND l.deleted_at IS NULL
       AND NOT ${listingPlanVisibilitySql('l')}
     ORDER BY l.updated_at DESC,l.id DESC LIMIT 100`
  );
  for (const listing of listings) {
    const recipients = new Set([listing.ownerId, listing.agentId, listing.managingAgentId]
      .filter(Boolean).map(Number));
    for (const userId of recipients) {
      await notifyUser(userId, {
        type: 'listing_hidden_plan_limit',
        title: 'A listing is hidden by your current plan',
        body: `"${listing.title || 'Your listing'}" is not visible because your current plan allows fewer active listings. Upgrade your plan or review which listings should stay active.`,
        data: { listingId: Number(listing.id) },
        dedupeKey: `listing-plan-hidden:${listing.id}:${userId}`
      });
    }
  }
}

async function notifyPaymentEvents() {
  const [pending] = await pool.query(
    `SELECT p.id,p.booking_id bookingId,COALESCE(b.guest_user_id,ps.user_id) userId,
       COALESCE(l.title,ps.plan_name,'your Makazi Go purchase') title
     FROM payments p
     LEFT JOIN bookings b ON b.id=p.booking_id
     LEFT JOIN listings l ON l.id=b.listing_id
     LEFT JOIN professional_subscriptions ps ON ps.id=p.subscription_id
     WHERE p.status='pending' AND p.created_at<=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 MINUTE)
       AND COALESCE(b.guest_user_id,ps.user_id) IS NOT NULL
     ORDER BY p.created_at LIMIT 100`
  );
  for (const payment of pending) {
    await notifyUser(payment.userId, {
      type: 'payment_pending_reminder',
      title: 'Your payment is still pending',
      body: `Payment for ${payment.title} has been pending for 30 minutes. Check its status before trying again.`,
      data: { paymentId: Number(payment.id), bookingId: payment.bookingId ? Number(payment.bookingId) : null },
      dedupeKey: `payment-pending:${payment.id}`
    });
  }

  const [balances] = await pool.query(
    `SELECT b.id,b.guest_user_id guestId,b.total_amount totalAmount,b.currency,
       b.check_in checkIn,l.id listingId,l.title,DATEDIFF(b.check_in,UTC_DATE()) daysUntilCheckIn,
       COALESCE((SELECT SUM(p.amount) FROM payments p
         WHERE p.booking_id=b.id AND p.status='succeeded'),0) paidAmount
     FROM bookings b JOIN listings l ON l.id=b.listing_id
     WHERE b.status='confirmed'
       AND b.check_in IN (DATE_ADD(UTC_DATE(),INTERVAL 5 DAY),DATE_ADD(UTC_DATE(),INTERVAL 1 DAY))
     ORDER BY b.check_in LIMIT 200`
  );
  for (const booking of balances) {
    const days = Number(booking.daysUntilCheckIn);
    if (Number(booking.totalAmount) <= Number(booking.paidAmount)) continue;
    await notifyUser(booking.guestId, {
      type: 'booking_balance_due',
      title: `Booking balance due in ${days} day${days === 1 ? '' : 's'}`,
      body: `A remaining balance is due for ${booking.title || 'your booking'} before check-in. Open the booking to review payment options.`,
      data: { bookingId: Number(booking.id), listingId: Number(booking.listingId), daysUntilCheckIn: days },
      dedupeKey: `booking-balance:${booking.id}:${days}`
    });
  }

  const [refunds] = await pool.query(
    `SELECT p.id,p.booking_id bookingId,COALESCE(b.guest_user_id,ps.user_id) userId,
       p.amount,p.currency,COALESCE(l.title,ps.plan_name,'your Makazi Go purchase') title
     FROM payments p
     LEFT JOIN bookings b ON b.id=p.booking_id
     LEFT JOIN listings l ON l.id=b.listing_id
     LEFT JOIN professional_subscriptions ps ON ps.id=p.subscription_id
     WHERE p.status='refunded' AND COALESCE(b.guest_user_id,ps.user_id) IS NOT NULL
     ORDER BY p.created_at DESC LIMIT 100`
  );
  for (const payment of refunds) {
    await notifyUser(payment.userId, {
      type: 'payment_refunded',
      title: 'Your refund was issued',
      body: `${payment.currency} ${Number(payment.amount).toLocaleString()} was refunded for ${payment.title}. The posting time depends on your payment provider.`,
      data: { paymentId: Number(payment.id), bookingId: payment.bookingId ? Number(payment.bookingId) : null },
      dedupeKey: `payment-refund:${payment.id}`
    });
  }
}

async function processSubscriptionLifecycle() {
  const configuredGraceDays = Number.parseInt(process.env.SUBSCRIPTION_GRACE_DAYS || '3', 10);
  const graceDays = Number.isInteger(configuredGraceDays) ? Math.min(30, Math.max(1, configuredGraceDays)) : 3;
  await pool.execute(
    `UPDATE professional_subscriptions
     SET status='active',subscription_status='grace',
       grace_ends_at=DATE_ADD(expires_at,INTERVAL ? DAY)
     WHERE amount>0 AND COALESCE(subscription_status,status)='active'
       AND expires_at IS NOT NULL AND expires_at<=UTC_TIMESTAMP()`,
    [graceDays]
  );
  await pool.execute(
    `UPDATE professional_subscriptions SET status='expired',subscription_status='expired'
     WHERE subscription_status='grace' AND grace_ends_at IS NOT NULL
       AND grace_ends_at<=UTC_TIMESTAMP()`
  );

  const [expiring] = await pool.query(
    `SELECT id,user_id userId,plan_name planName,expires_at expiresAt,
       DATEDIFF(expires_at,UTC_DATE()) daysUntilExpiry
     FROM professional_subscriptions
     WHERE amount>0 AND COALESCE(subscription_status,status)='active'
       AND expires_at>UTC_TIMESTAMP()
       AND DATEDIFF(expires_at,UTC_DATE())=3
     ORDER BY expires_at LIMIT 200`
  );
  for (const plan of expiring) {
    await notifyUser(plan.userId, {
      type: 'subscription_expiry_reminder',
      title: 'Your plan expires in 3 days',
      body: `${plan.planName} expires on ${dateOnly(plan.expiresAt)}. Renew to keep your current limits.`,
      data: { subscriptionId: Number(plan.id) },
      dedupeKey: `subscription-expiry:${plan.id}:${dateOnly(plan.expiresAt)}`
    });
  }

  const [grace] = await pool.query(
    `SELECT id,user_id userId,plan_name planName,grace_ends_at graceEndsAt
     FROM professional_subscriptions WHERE subscription_status='grace'
       AND grace_ends_at IS NOT NULL ORDER BY grace_ends_at LIMIT 200`
  );
  for (const plan of grace) {
    await notifyUser(plan.userId, {
      type: 'subscription_grace_started',
      title: 'Your plan is in its grace period',
      body: `Your ${plan.planName} plan remains active until ${dateOnly(plan.graceEndsAt)}. Listings above your free-plan limit may be hidden after that date.`,
      data: { subscriptionId: Number(plan.id), graceEndsAt: plan.graceEndsAt },
      dedupeKey: `subscription-grace:${plan.id}`
    });
  }

  const [expired] = await pool.query(
    `SELECT id,user_id userId,plan_name planName,grace_ends_at graceEndsAt
     FROM professional_subscriptions WHERE subscription_status='expired'
       AND grace_ends_at IS NOT NULL AND grace_ends_at<=UTC_TIMESTAMP()
     ORDER BY grace_ends_at DESC LIMIT 200`
  );
  for (const plan of expired) {
    await notifyUser(plan.userId, {
      type: 'subscription_expired',
      title: 'Your grace period has ended',
      body: `Your ${plan.planName} plan has expired. Upgrade to restore paid limits.`,
      data: { subscriptionId: Number(plan.id), graceEndsAt: plan.graceEndsAt },
      dedupeKey: `subscription-expired:${plan.id}`
    });
  }
}

export async function scheduleNotifications() {
  await notifyPendingBookingReminders();
  await expireUnansweredBookings();
  await notifyUpcomingStays();
  await notifyListingsHiddenByPlanLimit();
  await notifyPaymentEvents();
  await processSubscriptionLifecycle();
}

let schedulerBusy = false;
export function startNotificationScheduler() {
  const timer = setInterval(() => {
    if (schedulerBusy) return;
    schedulerBusy = true;
    void scheduleNotifications()
      .catch(error => console.error('Scheduled notification processing failed:', error.message))
      .finally(() => { schedulerBusy = false; });
  }, 60 * 1000);
  timer.unref?.();
  return timer;
}
