import { verifyWebhookSignature } from './rules.js';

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
        || !event.id || !event.paymentId || !event.bookingId || !event.status) {
        return res.status(400).json({ error: 'Invalid webhook payload' });
      }

      let paymentNotification = null;
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [existing] = await connection.execute(
          'SELECT id FROM payments WHERE raw_event_id=? FOR UPDATE',
          [event.id],
        );
        if (!existing.length) {
          await connection.execute(
            `INSERT INTO payments
             (booking_id, provider, provider_payment_id, amount, currency, status, paid_at, raw_event_id)
             VALUES (?, ?, ?, ?, ?, ?, IF(?="succeeded", UTC_TIMESTAMP(), NULL), ?)`,
            [
              event.bookingId,
              event.provider || 'provider',
              event.paymentId,
              event.amount || 0,
              event.currency || 'USD',
              event.status,
              event.status,
              event.id,
            ],
          );
          if (event.status === 'succeeded') {
            await connection.execute(
              'UPDATE bookings SET payment_status="paid", status="confirmed", confirmed_at=UTC_TIMESTAMP() WHERE id=?',
              [event.bookingId],
            );
          }
          if (event.status === 'failed') {
            await connection.execute(
              'UPDATE bookings SET payment_status="failed", status="cancelled" WHERE id=? AND status="payment_pending"',
              [event.bookingId],
            );
          }
          if (event.status === 'succeeded' || event.status === 'failed') {
            const [[booking]] = await connection.execute(
              `SELECT b.guest_user_id guestId, l.title
               FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=?`,
              [event.bookingId],
            );
            if (booking) {
              paymentNotification = {
                userId: booking.guestId,
                succeeded: event.status === 'succeeded',
                title: booking.title || 'Your property booking',
              };
            }
          }
        }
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
          data: { bookingId: Number(event.bookingId), status: succeeded ? 'succeeded' : 'failed' },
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
