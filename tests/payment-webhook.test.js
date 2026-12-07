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
          if (sql.includes('INSERT INTO payments')) {
            state.events.set(values[7], { id: state.events.size + 1 });
            state.inserts += 1;
            return [{ insertId: state.inserts }, []];
          }
          if (sql.startsWith('UPDATE bookings SET payment_status="paid"')) {
            state.confirmations += 1;
            return [{ affectedRows: 1 }, []];
          }
          if (sql.startsWith('UPDATE bookings SET payment_status="failed"')) {
            state.failures += 1;
            return [{ affectedRows: 1 }, []];
          }
          if (sql.includes('SELECT b.guest_user_id guestId')) {
            return [[{ guestId: 77, title: 'Dar es Salaam apartment' }], []];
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
  const state = { events: new Map(), inserts: 0, confirmations: 0, failures: 0, notifications: [] };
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
  assert.equal(state.inserts, 1);
  assert.equal(state.confirmations, 1);
  assert.equal(state.notifications.length, 1);
});

test('unsigned and malformed payment webhooks are rejected without database changes', async t => {
  const state = { events: new Map(), inserts: 0, confirmations: 0, failures: 0, notifications: [] };
  const app = createWebhookApp(state);
  const body = Buffer.from(JSON.stringify({
    id: 'evt-invalid',
    paymentId: 'payment-89',
    bookingId: 89,
    status: 'succeeded',
  }));
  const invalidSignature = await postRaw(t, app, body, 'forged');
  const invalidPayload = Buffer.from('{not-json');
  const signedMalformedPayload = await postRaw(t, app, invalidPayload, signatureFor(invalidPayload));

  assert.equal(invalidSignature.status, 401);
  assert.equal(signedMalformedPayload.status, 400);
  assert.equal(state.inserts, 0);
  assert.equal(state.confirmations, 0);
});
