import crypto from 'node:crypto';

const REQUIRED_ORDER_FIELDS = [
  'vendor',
  'order_id',
  'buyer_email',
  'buyer_name',
  'buyer_phone',
  'amount',
  'currency',
  'webhook',
  'redirect_url',
  'cancel_url',
  'buyer_remarks',
  'merchant_remarks',
  'no_of_items',
  'expiry',
];

function requiredValue(value, label) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (!result) throw new Error(`${label} is required to use Selcom.`);
  return result;
}

function selcomError(message, definitive = false) {
  const error = new Error(message);
  error.definitive = definitive;
  return error;
}

function configuredHttpsUrl(value, label) {
  let url;
  try {
    url = new URL(requiredValue(value, label));
  } catch {
    throw new Error(`${label} must be a public HTTPS URL.`);
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`${label} must be a public HTTPS URL without credentials, query, or fragment.`);
  }
  return url;
}

export function getSelcomConfig(env = process.env) {
  const baseUrl = configuredHttpsUrl(env.SELCOM_BASE_URL, 'SELCOM_BASE_URL');
  if (baseUrl.pathname !== '/' && baseUrl.pathname !== '') {
    throw new Error('SELCOM_BASE_URL must be an HTTPS origin without a path.');
  }
  return {
    baseUrl: baseUrl.origin,
    apiKey: requiredValue(env.SELCOM_API_KEY, 'SELCOM_API_KEY'),
    apiSecret: requiredValue(env.SELCOM_API_SECRET, 'SELCOM_API_SECRET'),
    vendorId: requiredValue(env.SELCOM_VENDOR_ID, 'SELCOM_VENDOR_ID'),
    webhookUrl: configuredHttpsUrl(env.SELCOM_WEBHOOK_URL, 'SELCOM_WEBHOOK_URL').toString(),
    redirectUrl: configuredHttpsUrl(env.SELCOM_REDIRECT_URL, 'SELCOM_REDIRECT_URL').toString(),
    cancelUrl: configuredHttpsUrl(env.SELCOM_CANCEL_URL, 'SELCOM_CANCEL_URL').toString(),
  };
}

export function isSelcomConfigured(env = process.env) {
  try {
    getSelcomConfig(env);
    return true;
  } catch {
    return false;
  }
}

export function normalizeTanzaniaPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('255') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `255${digits.slice(1)}`;
  if (digits.length === 9) return `255${digits}`;
  return '';
}

function valueForSignature(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  throw new Error('Selcom signed fields must be scalar values.');
}

function signatureText(timestamp, signedFields, payload) {
  return [
    `timestamp=${timestamp}`,
    ...signedFields.map((field) => {
      if (!Object.hasOwn(payload, field)) throw new Error(`Missing Selcom signed field: ${field}`);
      return `${field}=${valueForSignature(payload[field])}`;
    }),
  ].join('&');
}

export function createSelcomHeaders(payload, timestamp, apiKey, apiSecret) {
  const signedFields = Object.keys(payload);
  const digest = crypto
    .createHmac('sha256', apiSecret)
    .update(signatureText(timestamp, signedFields, payload))
    .digest('base64');
  return {
    Authorization: `SELCOM ${Buffer.from(apiKey, 'ascii').toString('base64')}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Digest-Method': 'HS256',
    Digest: digest,
    Timestamp: timestamp,
    'Signed-Fields': signedFields.join(','),
  };
}

export function verifySelcomCallback(headers, payload, apiKey, apiSecret, now = Date.now()) {
  const authorization = headers.authorization || headers.Authorization || '';
  const digestMethod = headers['digest-method'] || headers['Digest-Method'] || '';
  const digest = headers.digest || headers.Digest || '';
  const timestamp = headers.timestamp || headers.Timestamp || '';
  const signedFieldsHeader = headers['signed-fields'] || headers['Signed-Fields'] || '';
  const expectedAuthorization = `SELCOM ${Buffer.from(apiKey, 'ascii').toString('base64')}`;

  if (authorization !== expectedAuthorization || digestMethod !== 'HS256') return false;
  const timestampMs = Date.parse(timestamp);
  if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > 5 * 60 * 1000) return false;

  const signedFields = signedFieldsHeader.split(',').map((field) => field.trim());
  if (!signedFields.length || signedFields.some((field) => !/^[A-Za-z][A-Za-z0-9_.]*$/.test(field))) return false;
  if (new Set(signedFields).size !== signedFields.length) return false;
  if (!signedFields.includes('order_id')) return false;

  let expectedDigest;
  try {
    expectedDigest = crypto
      .createHmac('sha256', apiSecret)
      .update(signatureText(timestamp, signedFields, payload))
      .digest();
  } catch {
    return false;
  }
  const receivedDigest = Buffer.from(digest, 'base64');
  return receivedDigest.length === expectedDigest.length
    && receivedDigest.toString('base64') === digest
    && crypto.timingSafeEqual(receivedDigest, expectedDigest);
}

function decodeGatewayUrl(value) {
  if (typeof value !== 'string' || !value) throw new Error('Selcom did not return a checkout URL.');
  const decoded = Buffer.from(value, 'base64').toString('utf8');
  let url;
  try {
    url = new URL(decoded);
  } catch {
    throw new Error('Selcom returned an invalid checkout URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Selcom returned an unsafe checkout URL.');
  }
  return url.toString();
}

function encodeUrl(value) {
  return Buffer.from(value, 'utf8').toString('base64');
}

function newTimestamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
}

async function requestSelcom(path, method, payload, config, fetchImpl = fetch) {
  const url = new URL(`/v1/checkout/${path}`, config.baseUrl);
  if (method === 'GET' || method === 'DELETE') {
    for (const [key, value] of Object.entries(payload)) url.searchParams.set(key, String(value));
  }
  const timestamp = newTimestamp();
  const headers = createSelcomHeaders(payload, timestamp, config.apiKey, config.apiSecret);
  const response = await fetchImpl(url, {
    method,
    headers,
    body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error('Selcom returned a non-JSON response.');
  }
  if (!response.ok || !body || typeof body !== 'object') {
    throw selcomError(
      `Selcom request failed with HTTP ${response.status}.`,
      response.status >= 400 && response.status < 500 && response.status !== 429,
    );
  }
  return body;
}

function assertOrderCreated(response) {
  if (String(response.resultcode) !== '000' || response.result !== 'SUCCESS') {
    throw selcomError(typeof response.message === 'string' && response.message
      ? `Selcom could not create the payment: ${response.message}`
      : 'Selcom could not create the payment.', true);
  }
  const item = Array.isArray(response.data) ? response.data[0] : null;
  if (!item || typeof item !== 'object') throw new Error('Selcom returned an incomplete order response.');
  return item;
}

export async function createSelcomOrder({
  orderId,
  buyer,
  amount,
  description,
  config = getSelcomConfig(),
  fetchImpl,
}) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Selcom payment amount must be a positive TZS whole number.');
  if (!buyer || !requiredValue(buyer.email, 'Buyer email')
    || !requiredValue(buyer.name, 'Buyer name')
    || !normalizeTanzaniaPhone(buyer.phone)) {
    throw new Error('Valid buyer name, email, and Tanzania phone are required for Selcom.');
  }
  buyer = { ...buyer, phone: normalizeTanzaniaPhone(buyer.phone) };
  const payload = {
    vendor: config.vendorId,
    order_id: orderId,
    buyer_email: buyer.email,
    buyer_name: buyer.name,
    buyer_phone: buyer.phone,
    amount,
    currency: 'TZS',
    webhook: encodeUrl(config.webhookUrl),
    redirect_url: encodeUrl(config.redirectUrl),
    cancel_url: encodeUrl(config.cancelUrl),
    buyer_remarks: String(description).slice(0, 100),
    merchant_remarks: `Makazi Go order ${orderId}`,
    no_of_items: 1,
    expiry: 60,
  };
  for (const field of REQUIRED_ORDER_FIELDS) {
    if (payload[field] === undefined || payload[field] === null || payload[field] === '') {
      throw new Error(`Missing required Selcom order field: ${field}`);
    }
  }
  const response = await requestSelcom('create-order-minimal', 'POST', payload, config, fetchImpl);
  const item = assertOrderCreated(response);
  return {
    orderId,
    reference: typeof response.reference === 'string' ? response.reference : null,
    checkoutUrl: decodeGatewayUrl(item.payment_gateway_url),
    raw: response,
  };
}

export async function requestSelcomWalletPayment({ orderId, phone, config = getSelcomConfig(), fetchImpl }) {
  const msisdn = normalizeTanzaniaPhone(phone);
  if (!msisdn) throw new Error('A valid Tanzania mobile number is required for a Selcom wallet payment.');
  const payload = { transid: orderId, order_id: orderId, msisdn };
  const response = await requestSelcom('wallet-payment', 'POST', payload, config, fetchImpl);
  const resultCode = String(response.resultcode || '');
  if (!['000', '001', '002', '003', '111'].includes(resultCode)) {
    throw selcomError(typeof response.message === 'string' && response.message
      ? `Selcom did not start the wallet payment: ${response.message}`
      : 'Selcom did not start the wallet payment.', true);
  }
  return { resultCode, message: typeof response.message === 'string' ? response.message : null };
}

export async function beginSelcomCheckout({
  orderId,
  buyer,
  amount,
  description,
  method,
  config = getSelcomConfig(),
  fetchImpl,
}) {
  if (method !== 'hosted' && method !== 'wallet_push') {
    throw new Error('Choose a supported Selcom payment method.');
  }
  const normalizedBuyer = { ...buyer, phone: normalizeTanzaniaPhone(buyer?.phone) };
  const order = await createSelcomOrder({
    orderId,
    buyer: normalizedBuyer,
    amount,
    description,
    config,
    fetchImpl,
  });
  if (method === 'hosted') return { ...order, method, resultCode: '000', message: null };
  const wallet = await requestSelcomWalletPayment({
    orderId,
    phone: normalizedBuyer.phone,
    config,
    fetchImpl,
  });
  return { ...order, checkoutUrl: null, method, ...wallet };
}

export async function getSelcomOrderStatus({ orderId, config = getSelcomConfig(), fetchImpl }) {
  const payload = { order_id: orderId };
  const response = await requestSelcom('order-status', 'GET', payload, config, fetchImpl);
  if (String(response.resultcode) !== '000' || response.result !== 'SUCCESS'
    || !Array.isArray(response.data) || !response.data[0]) {
    throw new Error(typeof response.message === 'string' && response.message
      ? `Selcom could not verify the order status: ${response.message}`
      : 'Selcom could not verify the order status.');
  }
  return response.data[0];
}

export function normalizeSelcomPaymentStatus(value) {
  const status = String(value || '').toUpperCase();
  if (status === 'COMPLETED') return 'succeeded';
  if (['CANCELLED', 'USERCANCELLED', 'USERCANCELED', 'REJECTED', 'FAIL', 'FAILED'].includes(status)) {
    return 'failed';
  }
  if (['PENDING', 'INPROGRESS'].includes(status)) return 'pending';
  return null;
}
