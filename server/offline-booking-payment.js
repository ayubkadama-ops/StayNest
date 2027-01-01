import crypto from 'node:crypto';

export async function recordOfflineBookingPayment({
  pool,
  bookingId,
  ownerUserId,
  isAdmin,
  reference,
  request,
  audit,
  notifyUser,
}) {
  const connection = await pool.getConnection();
  let transactionStarted = false;
  let notification = null;
  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const ownerClause = isAdmin ? '' : 'AND l.owner_user_id=?';
    const values = isAdmin ? [bookingId] : [bookingId, ownerUserId];
    const [[booking]] = await connection.execute(
      `SELECT b.id, b.booking_kind bookingKind, b.status, b.payment_status paymentStatus,
         b.total_amount totalAmount, b.currency, b.guest_user_id guestId
       FROM bookings b JOIN listings l ON l.id=b.listing_id
       WHERE b.id=? ${ownerClause}
       FOR UPDATE`,
      values,
    );
    if (!booking) {
      await connection.rollback();
      transactionStarted = false;
      return { ok: false, status: 404, error: 'Booking not found.' };
    }

    if (!['stay', 'venue'].includes(booking.bookingKind)
      || !['confirmed', 'completed', 'payment_pending'].includes(booking.status)
      || !['unpaid', 'failed'].includes(booking.paymentStatus)) {
      await connection.rollback();
      transactionStarted = false;
      return { ok: false, status: 409, error: 'This booking is not eligible for an offline payment record.' };
    }

    const amount = Number(booking.totalAmount);
    const currency = String(booking.currency || '').toUpperCase();
    if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(currency)) {
      await connection.rollback();
      transactionStarted = false;
      return { ok: false, status: 409, error: 'This booking does not have a payable total.' };
    }

    const [[activePayment]] = await connection.execute(
      `SELECT id, provider, status FROM payments
       WHERE booking_id=? AND purpose='booking' AND status IN ('pending','authorized','succeeded')
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [bookingId],
    );
    if (activePayment) {
      await connection.rollback();
      transactionStarted = false;
      return {
        ok: false,
        status: 409,
        error: activePayment.provider === 'selcom' && activePayment.status === 'pending'
          ? 'A Selcom payment is in progress. Check its status before recording an offline payment.'
          : 'A payment is already in progress or complete for this booking.',
      };
    }

    const providerPaymentId = `OFFLINE-${bookingId}-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    await connection.execute(
      `INSERT INTO payments
       (booking_id, purpose, provider, provider_payment_id, provider_reference, amount, currency, status, paid_at)
       VALUES (?, 'booking', 'offline_manual', ?, ?, ?, ?, 'succeeded', UTC_TIMESTAMP())`,
      [bookingId, providerPaymentId, reference, amount, currency],
    );
    const [bookingUpdate] = await connection.execute(
      `UPDATE bookings
       SET payment_status='paid',
         status=IF(status='payment_pending', 'confirmed', status),
         confirmed_at=COALESCE(confirmed_at, UTC_TIMESTAMP())
       WHERE id=? AND status IN ('confirmed','completed','payment_pending')
         AND payment_status IN ('unpaid','failed')`,
      [bookingId],
    );
    if (bookingUpdate.affectedRows !== 1) {
      await connection.rollback();
      transactionStarted = false;
      return { ok: false, status: 409, error: 'The booking payment status changed. Refresh and try again.' };
    }

    await audit(
      request,
      'booking_offline_payment_received',
      'booking',
      bookingId,
      { amount, currency, provider: 'offline_manual' },
      connection,
    );
    notification = { userId: booking.guestId, amount, currency };
    await connection.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        error.rollbackError = rollbackError;
      }
    }
    throw error;
  } finally {
    connection.release();
  }

  if (notification) {
    void notifyUser(notification.userId, {
      type: 'payment_completed',
      title: 'Payment recorded',
      body: `Your offline booking payment of ${notification.currency} ${notification.amount.toLocaleString()} was recorded by the property owner.`,
      data: { bookingId: Number(bookingId), status: 'succeeded', method: 'offline' },
    }).catch(error => console.error('Offline payment notification failed:', error?.name || 'Error'));
  }

  return { ok: true, bookingStatus: 'confirmed', paymentStatus: 'paid' };
}
