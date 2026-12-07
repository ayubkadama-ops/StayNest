import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sourceUrl = new URL('../server/index.js', import.meta.url);
const subscriptionsUrl = new URL('../server/subscriptions.js', import.meta.url);
const agentRouterUrl = new URL('../server/agent-ecosystem-router.js', import.meta.url);
const webhookUrl = new URL('../server/payment-webhook.js', import.meta.url);

test('manual subscription API routes require administrator monetization access', async () => {
  const source = await readFile(sourceUrl, 'utf8');
  const routes = [
    "app.get('/api/admin/subscription-users'",
    "app.get('/api/admin/subscription-users/:userId'",
    "app.post('/api/admin/subscription-users/:userId/actions'",
    "app.post('/api/admin/subscriptions/:id/status'",
  ];

  for (const route of routes) {
    const position = source.indexOf(route);
    assert.notEqual(position, -1, `Missing ${route}`);
    const declaration = source.slice(position, source.indexOf('\n', position));
    assert.match(declaration, /requireAuth/);
    assert.match(declaration, /requireAdminAccess\('monetization'\)/);
  }

  const actionStart = source.indexOf("app.post('/api/admin/subscription-users/:userId/actions'");
  const actionEnd = source.indexOf("app.get('/api/admin/subscriptions'", actionStart);
  const action = source.slice(actionStart, actionEnd);
  assert.match(action, /if \(!userId \|\| !audience \|\| !action \|\| !reason\)/);
  assert.match(action, /activateSubscription\(connection/);
  assert.match(action, /before: result\.before/);
  assert.match(action, /after: result\.after/);
});

test('legacy admin activation refuses unverified paid subscriptions', async () => {
  const source = await readFile(sourceUrl, 'utf8');
  const actionStart = source.indexOf("app.post('/api/admin/subscriptions/:id/status'");
  const actionEnd = source.indexOf("\napp.", actionStart + 1);
  const action = source.slice(actionStart, actionEnd);

  assert.notEqual(actionStart, -1);
  assert.match(action, /requireAdminAccess\('monetization'\)/);
  assert.match(action, /A paid subscription can only be activated after a verified successful payment/);
  assert.match(action, /FROM payments WHERE subscription_id=\? AND status='succeeded'/);
});

test('paid subscriptions activate only through verified reconciliation or a protected admin action', async () => {
  const [server, subscriptions, agentRouter, genericWebhook] = await Promise.all([
    readFile(sourceUrl, 'utf8'),
    readFile(subscriptionsUrl, 'utf8'),
    readFile(agentRouterUrl, 'utf8'),
    readFile(webhookUrl, 'utf8'),
  ]);
  const checkout = subscriptions.slice(
    subscriptions.indexOf('export async function createSubscriptionCheckout'),
  );
  const selcomWebhook = server.slice(
    server.indexOf("app.post('/api/payments/selcom/webhook'"),
    server.indexOf("app.post(\n  '/api/payments/webhook'"),
  );
  const reconcile = server.slice(
    server.indexOf('async function reconcileSelcomPayment'),
    server.indexOf("app.post('/api/payments/selcom/webhook'"),
  );
  const userCheckout = server.slice(
    server.indexOf("app.post('/api/account/monetization-plans/:planKey/checkout'"),
    server.indexOf("app.get('/api/host/listings'"),
  );
  const professionalCheckout = agentRouter.slice(
    agentRouter.indexOf("router.post('/agent/monetization-plans/:planKey/checkout'"),
  );

  assert.match(checkout, /'pending_payment', 'pending', 'payment'/);
  assert.match(checkout, /payment_reference/);
  assert.match(userCheckout, /requireAuth, requireRole\('tenant'\)/);
  assert.match(professionalCheckout, /requireAuth, requireAgentAccess\('profile\.manage'\)/);
  assert.match(selcomWebhook, /verifySelcomCallback/);
  assert.match(selcomWebhook, /reconcileSelcomPayment\(payload\.order_id\)/);
  assert.match(reconcile, /getSelcomOrderStatus/);
  assert.match(reconcile, /Math\.round\(confirmedAmount \* 100\).*Math\.round\(Number\(payment\.amount\) \* 100\)/s);
  assert.match(reconcile, /UPDATE professional_subscriptions[\s\S]*source='payment'/);
  assert.match(reconcile, /WHERE id=\? AND status="pending_payment"/);
  assert.doesNotMatch(genericWebhook, /professional_subscriptions/);
});
