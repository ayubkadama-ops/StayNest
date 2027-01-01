import { verifyWebhookSignature } from './rules.js';

function amountInMinorUnits(value) {
  const amount = typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : typeof value === 'string'
      ? value
      : '';
  if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(amount)) return null;
  const [whole, fraction = ''] = amount.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function createPaymentWebhookHandler({ pool, notifyUser, notifyAdmins, secret }) {
  return async (req, res, next) => {
    try {
      const signature = req.get('x-payment-signature') || '';
      const webhookSecret = typeof secret === 'function' ? secret() : secret;
      if (!Buffer.isBuffer(req.body)
        || !verifyWebhookSignature(req.body, signature, webhookSecret)) {
        return res.status(401).json({ error: 'Invalid webhook signature' });
      }

      let event;
      try {
        event = JSON.parse(req.body.toString('utf8'));
      } catch {
        return res.status(400).json({ error: 'Invalid webhook payload' });
      }
      if (!event || typeof event !== 'object' || Array.isArray(event)
        || typeof event.id !== 'string' || !event.id.trim() || event.id.length > 190
        || typeof event.paymentId !== 'string' || !event.paymentId.trim() || event.paymentId.length > 190
        || !Number.isSafeInteger(Number(event.bookingId)) || Number(event.bookingId) < 1
        || typeof event.provider !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(event.provider)
        || typeof event.currency !== 'string' || !/^[A-Z]{3}$/.test(event.currency)
        || !['succeeded', 'failed'].includes(event.status)
        || amountInMinorUnits(event.amount) === null) {
        return res.status(400).json({ error: 'Invalid webhook payload' });
      }

      const bookingId = Number(event.bookingId);
      const eventAmount = amountInMinorUnits(event.amount);
      let paymentNotification = null;
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [existing] = await connection.execute(
          'SELECT id FROM payments WHERE raw_event_id=? FOR UPDATE',
          [event.id],
        );
        if (existing.length) {
          await connection.commit();
          return res.status(204).end();
        }

        const [[payment]] = await connection.execute(
          `SELECT p.id, p.amount paymentAmount, p.currency paymentCurrency, p.status paymentStatus,
             b.id bookingId, b.total_amount bookingAmount, b.currency bookingCurrency,
             b.status bookingStatus, b.payment_status bookingPaymentStatus,
             b.guest_user_id guestId, l.title
           FROM payments p
           JOIN bookings b ON b.id=p.booking_id
           JOIN listings l ON l.id=b.listing_id
           WHERE p.provider=? AND p.provider_payment_id=? AND p.booking_id=? AND p.purpose='booking'
           FOR UPDATE`,
          [event.provider, event.paymentId, bookingId],
        );
        if (!payment
          || amountInMinorUnits(String(payment.paymentAmount)) !== eventAmount
          || amountInMinorUnits(String(payment.bookingAmount)) !== eventAmount
          || payment.paymentCurrency !== event.currency
          || payment.bookingCurrency !== event.currency
          || payment.paymentStatus !== 'pending'
          || payment.bookingStatus !== 'payment_pending'
          || !['unpaid', 'failed'].includes(payment.bookingPaymentStatus)) {
          await connection.rollback();
          return res.status(409).json({ error: 'Payment event does not match a pending booking payment' });
        }

        const [paymentUpdate] = await connection.execute(
          `UPDATE payments SET status=?, paid_at=IF(?="succeeded", UTC_TIMESTAMP(), NULL), raw_event_id=?
           WHERE id=? AND status='pending'`,
          [event.status, event.status, event.id, payment.id],
        );
        if (paymentUpdate.affectedRows !== 1) {
          await connection.rollback();
          return res.status(409).json({ error: 'Payment event does not match a pending booking payment' });
        }

        const [bookingUpdate] = event.status === 'succeeded'
          ? await connection.execute(
            `UPDATE bookings SET payment_status="paid", status="confirmed", confirmed_at=UTC_TIMESTAMP()
             WHERE id=? AND status="payment_pending" AND payment_status IN ("unpaid","failed")`,
            [bookingId],
          )
          : await connection.execute(
            `UPDATE bookings SET payment_status="failed", status="cancelled"
             WHERE id=? AND status="payment_pending" AND payment_status IN ("unpaid","failed")`,
            [bookingId],
          );
        if (bookingUpdate.affectedRows !== 1) {
          await connection.rollback();
          return res.status(409).json({ error: 'Payment event does not match a pending booking payment' });
        }

        paymentNotification = {
          userId: payment.guestId,
          succeeded: event.status === 'succeeded',
          title: payment.title || 'Your property booking',
        };
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }

      if (paymentNotification) {
        const succeeded = paymentNotification.succeeded;
        void notifyUser(paymentNotification.userId, {
          type: succeeded ? 'payment_completed' : 'payment_failed',
          title: succeeded ? 'Payment complete' : 'Payment failed',
          body: succeeded
            ? `Payment for ${paymentNotification.title} was completed.`
            : `Payment for ${paymentNotification.title} could not be completed.`,
          data: { bookingId, status: succeeded ? 'succeeded' : 'failed' },
        }).catch(error => console.error('Payment notification failed:', error.message));
      }
      return res.status(204).end();
    } catch (error) {
      if (notifyAdmins) {
        void notifyAdmins({
          type: 'payment_webhook_failed',
          title: 'URGENT: Payment webhook processing failed',
          body: `A signed payment webhook could not be processed. Review server logs and provider reconciliation. Error: ${String(error.message || 'unknown error').slice(0, 300)}`,
          data: { provider: 'generic' },
          channels: ['email', 'in_app']
        }).catch(notificationError => console.error('Payment webhook failure alert could not be queued:', notificationError.message));
      }
      return next(error);
    }
  };
}
