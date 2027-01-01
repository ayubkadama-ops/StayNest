import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { recordOfflineBookingPayment } from '../server/offline-booking-payment.js';

function createHarness({
  booking = {
    id: 12,
    bookingKind: 'stay',
    status: 'confirmed',
    paymentStatus: 'unpaid',
    totalAmount: '125000.00',
    currency: 'TZS',
    guestId: 55,
    ownerUserId: 7,
  },
  hasPendingSelcomPayment = false,
} = {}) {
  const state = {
    booking,
    paymentInsert: null,
    audit: null,
    notifications: [],
    committed: false,
    rolledBack: false,
  };
  const connection = {
    async beginTransaction() {},
    async commit() { state.committed = true; },
    async rollback() { state.rolledBack = true; },
    release() {},
    async execute(sql, values) {
      if (sql.includes('FROM bookings b JOIN listings l')) {
        const ownerCanAccess = !sql.includes('l.owner_user_id=?') || values[1] === booking.ownerUserId;
        return [ownerCanAccess ? [{
          id: booking.id,
          bookingKind: booking.bookingKind,
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          totalAmount: booking.totalAmount,
          currency: booking.currency,
          guestId: booking.guestId,
        }] : [], []];
      }
      if (sql.includes("status IN ('pending','authorized','succeeded')")) {
        return [hasPendingSelcomPayment ? [{ id: 3, provider: 'selcom', status: 'pending' }] : [], []];
      }
      if (sql.includes('INSERT INTO payments')) {
        state.paymentInsert = values;
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith('UPDATE bookings')) {
        if (values[0] !== booking.id || !['unpaid', 'failed'].includes(booking.paymentStatus)) {
          return [{ affectedRows: 0 }, []];
        }
        booking.paymentStatus = 'paid';
        if (booking.status === 'payment_pending') booking.status = 'confirmed';
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected offline payment SQL: ${sql}`);
    },
  };
  const pool = { getConnection: async () => connection };
  const helpers = {
    async audit(...args) { state.audit = args; },
    async notifyUser(userId, notification) { state.notifications.push({ userId, notification }); },
  };
  return { state, pool, helpers };
}

test('owner records a full offline payment using the stored booking total', async () => {
  const { state, pool, helpers } = createHarness();
  const result = await recordOfflineBookingPayment({
    pool,
    bookingId: 12,
    ownerUserId: 7,
    isAdmin: false,
    reference: null,
    request: { session: { user: { id: 7 } } },
    ...helpers,
  });

  assert.deepEqual(result, { ok: true, bookingStatus: 'confirmed', paymentStatus: 'paid' });
  assert.equal(state.paymentInsert[0], 12);
  assert.match(state.paymentInsert[1], /^OFFLINE-12-[A-F0-9]{24}$/);
  assert.equal(state.paymentInsert[2], null);
  assert.equal(state.paymentInsert[3], 125000);
  assert.equal(state.paymentInsert[4], 'TZS');
  assert.equal(state.booking.paymentStatus, 'paid');
  assert.equal(state.audit[1], 'booking_offline_payment_received');
  assert.equal(state.committed, true);
  assert.equal(state.notifications[0].userId, 55);
});

test('another owner cannot record payment for a booking they do not own', async () => {
  const { state, pool, helpers } = createHarness();
  const result = await recordOfflineBookingPayment({
    pool,
    bookingId: 12,
    ownerUserId: 99,
    isAdmin: false,
    reference: null,
    request: { session: { user: { id: 99 } } },
    ...helpers,
  });

  assert.equal(result.status, 404);
  assert.equal(state.paymentInsert, null);
  assert.equal(state.committed, false);
  assert.equal(state.rolledBack, true);
});

test('offline payment is refused while a Selcom payment is pending', async () => {
  const { state, pool, helpers } = createHarness({ hasPendingSelcomPayment: true });
  const result = await recordOfflineBookingPayment({
    pool,
    bookingId: 12,
    ownerUserId: 7,
    isAdmin: false,
    reference: null,
    request: { session: { user: { id: 7 } } },
    ...helpers,
  });

  assert.equal(result.status, 409);
  assert.equal(state.paymentInsert, null);
  assert.equal(state.rolledBack, true);
});

test('offline-payment endpoints keep owner checks and admin booking permission server-side', async () => {
  const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const ownerRoute = server.slice(
    server.indexOf("'/api/bookings/:id/offline-payment'"),
    server.indexOf("'/api/admin/bookings/:id/offline-payment'"),
  );
  const adminRoute = server.slice(
    server.indexOf("'/api/admin/bookings/:id/offline-payment'"),
    server.indexOf("app.post('/api/listings/:id/save'"),
  );

  assert.match(ownerRoute, /requireAgentAccess\('bookings\.manage'\)/);
  assert.match(adminRoute, /requireAdminAccess\('bookings'\)/);
});

test('booking approval remains confirmed and unpaid without the gateway, then accepts later online payment', async () => {
  const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const ownerDecision = server.slice(
    server.indexOf("app.post('/api/agent/bookings/:id/decision'"),
    server.indexOf('const offlineBookingPaymentHandler'),
  );
  const checkout = server.slice(
    server.indexOf("app.post('/api/bookings/:id/payments'"),
    server.indexOf("app.get('/api/payments/selcom/:orderId'"),
  );
  const reconciliation = server.slice(
    server.indexOf('async function reconcileSelcomPayment'),
    server.indexOf("app.get('/api/health'"),
  );

  assert.match(ownerDecision, /const onlinePaymentAvailable = isSelcomConfigured\(\)/);
  assert.match(ownerDecision, /bookingStatus === 'payment_pending'/);
  assert.match(ownerDecision, /offlinePaymentDue/);
  assert.match(checkout, /\['payment_pending', 'confirmed', 'completed'\]\.includes\(booking\.status\)/);
  assert.match(reconciliation, /status IN \("payment_pending","confirmed"\)/);
});
