import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import {
  createSelcomHeaders,
  createSelcomOrder,
  getSelcomConfig,
  getSelcomOrderStatus,
  isSelcomConfigured,
  normalizeSelcomPaymentStatus,
  normalizeTanzaniaPhone,
  requestSelcomWalletPayment,
  verifySelcomCallback,
} from '../server/selcom.js';

const config = {
  baseUrl: 'https://sandbox.selcom.example',
  apiKey: 'merchant-key',
  apiSecret: 'merchant-secret',
  vendorId: 'VENDOR001',
  webhookUrl: 'https://api.example.test/api/payments/selcom/webhook',
  redirectUrl: 'https://app.example.test/payments/return',
  cancelUrl: 'https://app.example.test/payments/cancel',
};

function createCallbackHeaders(payload, timestamp = new Date().toISOString()) {
  const signedFields = Object.keys(payload);
  const signingString = [
    `timestamp=${timestamp}`,
    ...signedFields.map((field) => `${field}=${payload[field]}`),
  ].join('&');
  return {
    authorization: `SELCOM ${Buffer.from(config.apiKey, 'ascii').toString('base64')}`,
    'digest-method': 'HS256',
    timestamp,
    'signed-fields': signedFields.join(','),
    digest: crypto.createHmac('sha256', config.apiSecret).update(signingString).digest('base64'),
  };
}

test('Selcom configuration requires complete HTTPS merchant and callback settings', () => {
  assert.equal(isSelcomConfigured({}), false);
  assert.throws(() => getSelcomConfig({
    SELCOM_BASE_URL: 'http://selcom.example',
    SELCOM_API_KEY: config.apiKey,
    SELCOM_API_SECRET: config.apiSecret,
    SELCOM_VENDOR_ID: config.vendorId,
    SELCOM_WEBHOOK_URL: config.webhookUrl,
    SELCOM_REDIRECT_URL: config.redirectUrl,
    SELCOM_CANCEL_URL: config.cancelUrl,
  }), /public HTTPS URL/);

  const result = getSelcomConfig({
    SELCOM_BASE_URL: config.baseUrl,
    SELCOM_API_KEY: config.apiKey,
    SELCOM_API_SECRET: config.apiSecret,
    SELCOM_VENDOR_ID: config.vendorId,
    SELCOM_WEBHOOK_URL: config.webhookUrl,
    SELCOM_REDIRECT_URL: config.redirectUrl,
    SELCOM_CANCEL_URL: config.cancelUrl,
  });
  assert.equal(result.vendorId, config.vendorId);
  assert.equal(isSelcomConfigured({
    SELCOM_BASE_URL: config.baseUrl,
    SELCOM_API_KEY: config.apiKey,
    SELCOM_API_SECRET: config.apiSecret,
    SELCOM_VENDOR_ID: config.vendorId,
    SELCOM_WEBHOOK_URL: config.webhookUrl,
    SELCOM_REDIRECT_URL: config.redirectUrl,
    SELCOM_CANCEL_URL: config.cancelUrl,
  }), true);
});

test('Tanzania phone numbers are normalized for Selcom MSISDN fields', () => {
  assert.equal(normalizeTanzaniaPhone('+255 712 345 678'), '255712345678');
  assert.equal(normalizeTanzaniaPhone('0712345678'), '255712345678');
  assert.equal(normalizeTanzaniaPhone('712345678'), '255712345678');
  assert.equal(normalizeTanzaniaPhone('12345'), '');
});

test('Selcom request headers sign fields in payload order using the documented digest format', () => {
  const payload = { transid: 'T123', order_id: 'SN123', msisdn: '255712345678' };
  const timestamp = '2026-12-06T10:00:00+00:00';
  const headers = createSelcomHeaders(payload, timestamp, config.apiKey, config.apiSecret);
  const signingString = `timestamp=${timestamp}&transid=T123&order_id=SN123&msisdn=255712345678`;

  assert.equal(headers.Authorization, `SELCOM ${Buffer.from(config.apiKey, 'ascii').toString('base64')}`);
  assert.equal(headers['Signed-Fields'], 'transid,order_id,msisdn');
  assert.equal(headers.Digest, crypto.createHmac('sha256', config.apiSecret).update(signingString).digest('base64'));
});

test('Selcom callbacks require a fresh authenticated digest over the signed fields', () => {
  const payload = {
    transid: 'T123',
    order_id: 'SN123',
    reference: 'SEL123',
    result: 'SUCCESS',
    resultcode: '000',
    payment_status: 'COMPLETED',
  };
  const timestamp = new Date().toISOString();
  const headers = createCallbackHeaders(payload, timestamp);

  assert.equal(verifySelcomCallback(headers, payload, config.apiKey, config.apiSecret), true);
  assert.equal(verifySelcomCallback(headers, { ...payload, order_id: 'SN999' }, config.apiKey, config.apiSecret), false);
  assert.equal(verifySelcomCallback({ ...headers, authorization: 'SELCOM forged' }, payload, config.apiKey, config.apiSecret), false);

  const expiredTimestamp = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  assert.equal(verifySelcomCallback(
    createCallbackHeaders(payload, expiredTimestamp),
    payload,
    config.apiKey,
    config.apiSecret,
  ), false);
});

test('hosted order response decodes Selcom redirect and binds the order to TZS', async () => {
  let request;
  const checkoutUrl = 'https://pay.selcom.example/checkout/123';
  const result = await createSelcomOrder({
    orderId: 'SNTEST123',
    buyer: { email: 'guest@example.test', name: 'Makazi Guest', phone: '255712345678' },
    amount: 125000,
    description: 'Stay booking SNBOOK123',
    config,
    fetchImpl: async (url, options) => {
      request = { url: String(url), options, payload: JSON.parse(options.body) };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: 'SUCCESS',
          resultcode: '000',
          reference: 'SELREF123',
          data: [{ payment_gateway_url: Buffer.from(checkoutUrl).toString('base64') }],
        }),
      };
    },
  });

  assert.equal(request.url, 'https://sandbox.selcom.example/v1/checkout/create-order-minimal');
  assert.equal(request.payload.order_id, 'SNTEST123');
  assert.equal(request.payload.amount, 125000);
  assert.equal(request.payload.currency, 'TZS');
  assert.equal(Buffer.from(request.payload.webhook, 'base64').toString('utf8'), config.webhookUrl);
  assert.equal(result.checkoutUrl, checkoutUrl);
  assert.equal(result.reference, 'SELREF123');
});

test('wallet push and order status requests use their documented endpoint and parameters', async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url: new URL(url), options });
    return {
      ok: true,
      status: 200,
      json: async () => requests.length === 1
        ? { result: 'PENDING', resultcode: '111', message: 'Request in progress' }
        : {
          result: 'SUCCESS',
          resultcode: '000',
          data: [{ order_id: 'SNTEST123', payment_status: 'COMPLETED', amount: '125000' }],
        },
    };
  };

  const pushResult = await requestSelcomWalletPayment({
    orderId: 'SNTEST123',
    phone: '255712345678',
    config,
    fetchImpl,
  });
  const orderStatus = await getSelcomOrderStatus({ orderId: 'SNTEST123', config, fetchImpl });

  assert.equal(pushResult.resultCode, '111');
  assert.equal(requests[0].url.pathname, '/v1/checkout/wallet-payment');
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    transid: 'SNTEST123',
    order_id: 'SNTEST123',
    msisdn: '255712345678',
  });
  assert.equal(requests[1].url.pathname, '/v1/checkout/order-status');
  assert.equal(requests[1].url.searchParams.get('order_id'), 'SNTEST123');
  assert.equal(requests[1].options.body, undefined);
  assert.equal(orderStatus.payment_status, 'COMPLETED');
});

test('Selcom order statuses distinguish success, terminal failure, and pending', () => {
  assert.equal(normalizeSelcomPaymentStatus('COMPLETED'), 'succeeded');
  assert.equal(normalizeSelcomPaymentStatus('USERCANCELLED'), 'failed');
  assert.equal(normalizeSelcomPaymentStatus('PENDING'), 'pending');
  assert.equal(normalizeSelcomPaymentStatus('INPROGRESS'), 'pending');
  assert.equal(normalizeSelcomPaymentStatus('UNKNOWN'), null);
});
