import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { once } from 'node:events';
import test from 'node:test';

import { createPaymentWebhookHandler } from '../server/payment-webhook.js';

const webhookSecret = 'test-payment-webhook-secret';

function signatureFor(body) {
  return crypto.createHmac('sha256', webhookSecret).update(body).digest('hex');
}

function createWebhookApp(state) {
  const pool = {
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async execute(sql, values) {
          if (sql.includes('SELECT id FROM payments WHERE raw_event_id=')) {
            const existing = state.events.has(values[0]);
            return [existing ? [{ id: 1 }] : [], []];
          }
          if (sql.includes('FROM payments p') && sql.includes('JOIN bookings b')) {
            const payment = state.payment;
            if (!payment || payment.provider !== values[0]
              || payment.providerPaymentId !== values[1] || payment.bookingId !== values[2]) {
              return [[], []];
            }
            return [[{
              id: payment.id,
              paymentAmount: payment.amount,
              paymentCurrency: payment.currency,
              paymentStatus: payment.status,
              bookingId: payment.bookingId,
              bookingAmount: state.booking.amount,
              bookingCurrency: state.booking.currency,
              bookingStatus: state.booking.status,
              bookingPaymentStatus: state.booking.paymentStatus,
              guestId: 77,
              title: 'Dar es Salaam apartment',
            }], []];
          }
          if (sql.startsWith('UPDATE payments SET status=')) {
            state.payment.status = values[0];
            state.payment.rawEventId = values[2];
            state.events.set(values[2], { id: state.events.size + 1 });
            state.paymentUpdates += 1;
            return [{ affectedRows: 1 }, []];
          }
          if (sql.startsWith('UPDATE bookings SET payment_status="paid"')) {
            state.booking.status = 'confirmed';
            state.booking.paymentStatus = 'paid';
            state.confirmations += 1;
            return [{ affectedRows: 1 }, []];
          }
          if (sql.startsWith('UPDATE bookings SET payment_status="failed"')) {
            state.booking.status = 'cancelled';
            state.booking.paymentStatus = 'failed';
            state.failures += 1;
            return [{ affectedRows: 1 }, []];
          }
          throw new Error(`Unexpected webhook SQL: ${sql}`);
        },
      };
    },
  };
  const app = express();
  app.post(
    '/webhook',
    express.raw({ type: 'application/json' }),
    createPaymentWebhookHandler({
      pool,
      notifyUser: async (userId, notification) => {
        state.notifications.push({ userId, notification });
      },
      secret: webhookSecret,
    }),
  );
  app.use((error, _req, res, _next) => {
    res.status(500).json({ error: error.message });
  });
  return app;
}

async function postRaw(t, app, body, signature) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  return fetch(`http://127.0.0.1:${server.address().port}/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-payment-signature': signature,
    },
    body,
  });
}

test('signed booking webhook is accepted once and repeated event IDs are idempotent', async t => {
  const state = {
    events: new Map(),
    payment: { id: 10, provider: 'test-provider', providerPaymentId: 'payment-88', bookingId: 88, amount: '125000.00', currency: 'TZS', status: 'pending' },
    booking: { amount: '125000.00', currency: 'TZS', status: 'payment_pending', paymentStatus: 'unpaid' },
    paymentUpdates: 0,
    confirmations: 0,
    failures: 0,
    notifications: [],
  };
  const app = createWebhookApp(state);
  const event = {
    id: 'evt-once',
    paymentId: 'payment-88',
    bookingId: 88,
    provider: 'test-provider',
    amount: 125000,
    currency: 'TZS',
    status: 'succeeded',
  };
  const body = Buffer.from(JSON.stringify(event));
  const signature = signatureFor(body);

  const first = await postRaw(t, app, body, signature);
  const repeated = await postRaw(t, app, body, signature);

  assert.equal(first.status, 204);
  assert.equal(repeated.status, 204);
  assert.equal(state.paymentUpdates, 1);
  assert.equal(state.confirmations, 1);
  assert.equal(state.notifications.length, 1);
});

test('unsigned and malformed payment webhooks are rejected without database changes', async t => {
  const state = {
    events: new Map(),
    payment: { id: 11, provider: 'test-provider', providerPaymentId: 'payment-89', bookingId: 89, amount: '25000.00', currency: 'TZS', status: 'pending' },
    booking: { amount: '25000.00', currency: 'TZS', status: 'payment_pending', paymentStatus: 'unpaid' },
    paymentUpdates: 0,
    confirmations: 0,
    failures: 0,
    notifications: [],
  };
  const app = createWebhookApp(state);
  const body = Buffer.from(JSON.stringify({
    id: 'evt-invalid',
    paymentId: 'payment-89',
    bookingId: 89,
    provider: 'test-provider',
    amount: 25000,
    currency: 'TZS',
    status: 'succeeded',
  }));
  const invalidSignature = await postRaw(t, app, body, 'forged');
  const invalidPayload = Buffer.from('{not-json');
  const signedMalformedPayload = await postRaw(t, app, invalidPayload, signatureFor(invalidPayload));

  assert.equal(invalidSignature.status, 401);
  assert.equal(signedMalformedPayload.status, 400);
  assert.equal(state.paymentUpdates, 0);
  assert.equal(state.confirmations, 0);
});

test('signed webhook with mismatched amount or currency cannot mark a booking paid', async t => {
  const state = {
    events: new Map(),
    payment: { id: 12, provider: 'test-provider', providerPaymentId: 'payment-90', bookingId: 90, amount: '125000.00', currency: 'TZS', status: 'pending' },
    booking: { amount: '125000.00', currency: 'TZS', status: 'payment_pending', paymentStatus: 'unpaid' },
    paymentUpdates: 0,
    confirmations: 0,
    failures: 0,
    notifications: [],
  };
  const app = createWebhookApp(state);
  const mismatches = [
    { id: 'evt-wrong-amount', amount: 1, currency: 'TZS' },
    { id: 'evt-wrong-currency', amount: 125000, currency: 'USD' },
  ];

  for (const mismatch of mismatches) {
    const body = Buffer.from(JSON.stringify({
      ...mismatch,
      paymentId: 'payment-90',
      bookingId: 90,
      provider: 'test-provider',
      status: 'succeeded',
    }));
    const response = await postRaw(t, app, body, signatureFor(body));
    assert.equal(response.status, 409);
  }

  assert.equal(state.paymentUpdates, 0);
  assert.equal(state.confirmations, 0);
  assert.equal(state.notifications.length, 0);
});

test('signed webhook cannot create a payment or confirm a booking without a pending payment intent', async t => {
  const state = {
    events: new Map(),
    payment: null,
    booking: { amount: '125000.00', currency: 'TZS', status: 'payment_pending', paymentStatus: 'unpaid' },
    paymentUpdates: 0,
    confirmations: 0,
    failures: 0,
    notifications: [],
  };
  const app = createWebhookApp(state);
  const body = Buffer.from(JSON.stringify({
    id: 'evt-without-intent',
    paymentId: 'payment-without-intent',
    bookingId: 91,
    provider: 'test-provider',
    amount: 125000,
    currency: 'TZS',
    status: 'succeeded',
  }));
  const response = await postRaw(t, app, body, signatureFor(body));

  assert.equal(response.status, 409);
  assert.equal(state.paymentUpdates, 0);
  assert.equal(state.confirmations, 0);
  assert.equal(state.booking.status, 'payment_pending');
  assert.equal(state.events.size, 0);
});
