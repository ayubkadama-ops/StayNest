import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  createSecurityAlertService,
  hashClientDeviceId,
  normalizeAlertContext,
  verifyUptimeSignature,
} from '../server/security-alerts.js';

test('security alert context stores only allowlisted event data and safe route templates', () => {
  const alert = normalizeAlertContext({
    type: 'server_error',
    source: 'api',
    routeTemplate: '/api/listings/:id?token=hidden',
    requestId: 'request-id-123',
    message: 'password=secret',
    token: 'secret',
  });

  assert.equal(alert.route, null);
  assert.equal(alert.requestId, 'request-id-123');
  assert.equal(alert.severity, 'high');
  assert.equal('message' in alert, false);
  assert.equal('token' in alert, false);
  assert.throws(() => normalizeAlertContext({ type: 'unknown', source: 'api' }));
});

test('repeated events group together and notifications occur only on a new incident', async () => {
  let storedAlert = null;
  const notifications = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, values) {
      if (sql.startsWith('INSERT IGNORE INTO security_alerts')) {
        if (!storedAlert) {
          storedAlert = { id: 8, status: 'new', incident_count: 1, occurrence_count: 1 };
          return [{ affectedRows: 1 }, []];
        }
        return [{ affectedRows: 0 }, []];
      }
      if (sql.startsWith('SELECT id,status,incident_count')) {
        return [[storedAlert ? { ...storedAlert } : null].filter(Boolean), []];
      }
      if (sql.startsWith('UPDATE security_alerts SET')) {
        storedAlert.occurrence_count += 1;
        if (values[1]) {
          storedAlert.status = 'new';
          storedAlert.incident_count += 1;
        }
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  };
  const pool = { getConnection: async () => connection, execute: connection.execute };
  const service = createSecurityAlertService({
    pool,
    notifyAdmins: async (notification) => notifications.push(notification),
    now: () => 1_800_000_000_000,
  });
  const event = { type: 'server_error', source: 'api', routeTemplate: '/api/listings/:id', requestId: 'request-id-123' };

  const first = await service.record(event);
  const repeated = await service.record({ ...event, requestId: 'request-id-456' });
  assert.equal(first.id, repeated.id);
  assert.equal(storedAlert.occurrence_count, 2);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].channels.includes('email'), true);

  storedAlert.status = 'resolved';
  const reopened = await service.record(event);
  assert.equal(reopened.incidentCount, 2);
  assert.equal(storedAlert.status, 'new');
  assert.equal(notifications.length, 2);
});

test('device identifiers are accepted only in the opaque ID format and stored as hashes', () => {
  const deviceId = 'c24098b2f3e84e2a8d7c6b5a4f3210aa';
  const hash = hashClientDeviceId(deviceId);
  assert.equal(hash.length, 32);
  assert.deepEqual(hash, crypto.createHash('sha256').update(deviceId).digest());
  assert.equal(hashClientDeviceId('password=do-not-store'), null);
});

test('Google OAuth transports device IDs outside URLs and hashes them server-side', async () => {
  const [server, mobileApi, webApp, webAuth] = await Promise.all([
    readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app.js', import.meta.url), 'utf8'),
    readFile(new URL('../django_admin/marketplace/static/marketplace/auth-wizard.js', import.meta.url), 'utf8'),
  ]);
  const googleStart = server.slice(
    server.indexOf("app.get('/api/auth/google'"),
    server.indexOf("app.get('/api/auth/google/callback'"),
  );
  const mobileExchange = server.slice(
    server.indexOf("app.post('/api/auth/google/mobile/exchange'"),
    server.indexOf("app.post('/api/auth/google/mobile/register'"),
  );
  const exchangeClient = mobileApi.slice(
    mobileApi.indexOf('export async function exchangeGoogleAuth'),
    mobileApi.indexOf('async function submitRegistration'),
  );

  assert.match(googleStart, /cookieValue\(req,\s*'makazigo_device_id'\)/);
  assert.doesNotMatch(googleStart, /req\.query\.deviceId/);
  assert.match(mobileExchange, /hashClientDeviceId\(req\.body\.deviceId\)/);
  assert.match(exchangeClient, /deviceId,/);
  assert.doesNotMatch(mobileApi, /searchParams\.set\('deviceId'/);
  assert.match(webApp, /document\.cookie=`makazigo_device_id=/);
  assert.match(webAuth, /document\.cookie=`makazigo_device_id=/);
});

test('uptime recovery resolves only the matching monitor alert', async () => {
  let alertStatus = null;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.startsWith('INSERT IGNORE INTO security_alerts')) {
        alertStatus = 'new';
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith('SELECT id,status,incident_count')) {
        return [[alertStatus ? { id: 21, status: alertStatus, incident_count: 1 } : null].filter(Boolean), []];
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  };
  const pool = {
    getConnection: async () => connection,
    async execute(sql) {
      if (sql.startsWith('UPDATE security_alerts')) {
        const affectedRows = alertStatus === 'new' ? 1 : 0;
        if (affectedRows) alertStatus = 'resolved';
        return [{ affectedRows }, []];
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  };
  const service = createSecurityAlertService({ pool });

  await service.record({ type: 'service_down', source: 'monitor', routeTemplate: 'api-ready' });
  assert.equal(await service.resolveMonitor('api-ready'), true);
  assert.equal(alertStatus, 'resolved');
  assert.equal(await service.resolveMonitor('api-ready'), false);
  await assert.rejects(service.resolveMonitor('unknown-monitor'), /Unsupported uptime monitor/);
});

test('uptime webhook verifies a recent HMAC signature over the exact request body', () => {
  const secret = 'a'.repeat(48);
  const timestamp = String(Date.now());
  const rawBody = Buffer.from('{"monitor":"api-ready","status":"down"}');
  const signature = `sha256=${crypto.createHmac('sha256', secret).update(timestamp).update('.').update(rawBody).digest('hex')}`;

  assert.equal(verifyUptimeSignature({ secret, timestamp, signature, rawBody }), true);
  assert.equal(verifyUptimeSignature({ secret, timestamp, signature, rawBody: Buffer.from('{}') }), false);
  assert.equal(verifyUptimeSignature({ secret, timestamp: String(Date.now() - 600_000), signature, rawBody }), false);
  assert.equal(verifyUptimeSignature({ secret: 'short', timestamp, signature, rawBody }), false);
});

test('security alert migration is additive and registered at API startup', async () => {
  const [migration, migrationRunner] = await Promise.all([
    readFile(new URL('../database/security-alerts-migration.sql', import.meta.url), 'utf8'),
    readFile(new URL('../server/schema-migrations.js', import.meta.url), 'utf8'),
  ]);
  assert.match(migrationRunner, /security-alerts-migration\.sql/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS security_alerts/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS security_devices/i);
  assert.doesNotMatch(migration, /\b(?:DROP\s+TABLE|DELETE\s+FROM|TRUNCATE\s+TABLE)\b/i);
});

test('server exposes permission-gated alert controls and safe client-error reporting', async () => {
  const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const alertsApi = server.slice(
    server.indexOf("app.get('/api/admin/security-alerts'"),
    server.indexOf("app.get('/api/admin/audit-logs'", server.indexOf("app.get('/api/admin/security-alerts'")),
  );
  const errorHandler = server.slice(server.indexOf('app.use((error, req, res, _next) =>'));

  assert.match(alertsApi, /requireAuth,\s*requireAdminAccess\('audit'\)/);
  assert.match(alertsApi, /SUPPORTED_SECURITY_ALERT_TYPES\.includes\(type\)/);
  assert.match(alertsApi, /SECURITY_ALERT_TESTS_ENABLED/);
  assert.match(server, /app\.post\('\/api\/monitoring\/uptime-events', uptimeEventLimiter/);
  assert.match(server, /verifyUptimeSignature\(/);
  assert.match(server, /app\.post\('\/api\/telemetry\/client-error', clientCrashLimiter/);
  assert.match(server, /recordSecurityAlertSafely\('server_error', 'api', req\)/);
  assert.doesNotMatch(errorHandler, /error:\s*error\.message/);
  assert.doesNotMatch(errorHandler, /password|token|payment/i);
});
