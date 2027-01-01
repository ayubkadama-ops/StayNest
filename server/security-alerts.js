import crypto from 'node:crypto';

const definitions = Object.freeze({
  server_error: {
    severity: 'high',
    title: 'Server error',
    summary: 'An API request failed with a server error.',
  },
  client_crash: {
    severity: 'high',
    title: 'Application error',
    summary: 'A web or mobile client reported an unhandled application error.',
  },
  repeated_failed_login: {
    severity: 'medium',
    title: 'Repeated sign-in failures',
    summary: 'The service recorded repeated unsuccessful sign-in attempts.',
  },
  suspicious_rate: {
    severity: 'medium',
    title: 'Request rate limit reached',
    summary: 'A request rate limit was reached.',
  },
  unauthorized_access: {
    severity: 'medium',
    title: 'Unauthorized access attempt',
    summary: 'A protected API request was denied.',
  },
  new_device_login: {
    severity: 'medium',
    title: 'Sign-in from a new device',
    summary: 'A user signed in from a device not previously associated with the account.',
  },
  password_changed: {
    severity: 'low',
    title: 'Password changed',
    summary: 'A user changed or reset their password.',
  },
  service_down: {
    severity: 'critical',
    title: 'Service unavailable',
    summary: 'An external monitor reported that a Makazi Go service is unavailable.',
  },
});
export const SUPPORTED_SECURITY_ALERT_TYPES = Object.freeze(Object.keys(definitions));

const sources = new Set(['api', 'auth', 'client_web', 'client_mobile', 'monitor', 'test']);
const safeRoutePattern = /^[A-Za-z0-9_./:{}-]{1,190}$/;
const safeRequestIdPattern = /^[A-Za-z0-9._-]{8,100}$/;

export function normalizeAlertContext({ type, source, routeTemplate, requestId }) {
  const definition = definitions[type];
  if (!definition) throw new Error('Unsupported security alert type');
  if (!sources.has(source)) throw new Error('Unsupported security alert source');
  const route = typeof routeTemplate === 'string' && safeRoutePattern.test(routeTemplate)
    ? routeTemplate
    : null;
  const safeRequestId = typeof requestId === 'string' && safeRequestIdPattern.test(requestId)
    ? requestId
    : null;
  const fingerprint = crypto.createHash('sha256')
    .update(`${type}\0${source}\0${route || ''}`)
    .digest('hex');
  return {
    type,
    source,
    route,
    requestId: safeRequestId,
    fingerprint,
    ...definition,
  };
}

export function hashClientDeviceId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{16,128}$/.test(value)) return null;
  return crypto.createHash('sha256').update(value).digest();
}

export function verifyUptimeSignature({ secret, timestamp, signature, rawBody, now = Date.now() }) {
  if (typeof secret !== 'string' || secret.length < 32
    || typeof timestamp !== 'string' || !/^\d{13}$/.test(timestamp)
    || typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/.test(signature)
    || !Buffer.isBuffer(rawBody)) return false;
  const timestampMs = Number(timestamp);
  if (!Number.isSafeInteger(timestampMs) || Math.abs(now - timestampMs) > 5 * 60 * 1000) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(timestamp)
    .update('.')
    .update(rawBody)
    .digest();
  const supplied = Buffer.from(signature.slice('sha256='.length), 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(expected, supplied);
}

export function createSecurityAlertService({ pool, notifyAdmins, now = () => Date.now() }) {
  if (!pool || typeof pool.getConnection !== 'function' || typeof pool.execute !== 'function') {
    throw new Error('A database pool is required');
  }

  async function record(input) {
    const alert = normalizeAlertContext(input);
    const connection = await pool.getConnection();
    let transactionStarted = false;
    let alertId;
    let incidentCount;
    let isNewIncident = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [insertResult] = await connection.execute(
        `INSERT IGNORE INTO security_alerts
           (fingerprint,alert_type,severity,source,route_template,request_id,summary)
         VALUES (?,?,?,?,?,?,?)`,
        [
          alert.fingerprint,
          alert.type,
          alert.severity,
          alert.source,
          alert.route,
          alert.requestId,
          alert.summary,
        ],
      );
      const [[existing]] = await connection.execute(
        'SELECT id,status,incident_count FROM security_alerts WHERE fingerprint=? LIMIT 1 FOR UPDATE',
        [alert.fingerprint],
      );
      if (!existing) throw new Error('The security alert group could not be loaded after insert.');
      alertId = Number(existing.id);
      incidentCount = Number(existing.incident_count || 1);
      isNewIncident = insertResult.affectedRows === 1;
      if (!isNewIncident) {
        const reopened = existing.status === 'resolved';
        await connection.execute(
          `UPDATE security_alerts SET
             severity=?,
             occurrence_count=occurrence_count+1,
             first_seen_at=IF(?=TRUE,UTC_TIMESTAMP(),first_seen_at),
             last_seen_at=UTC_TIMESTAMP(),
             request_id=COALESCE(?,request_id),
             acknowledged_by=IF(?=TRUE,NULL,acknowledged_by),
             acknowledged_at=IF(?=TRUE,NULL,acknowledged_at),
             resolved_by=IF(?=TRUE,NULL,resolved_by),
             resolved_at=IF(?=TRUE,NULL,resolved_at),
             incident_count=incident_count+?,
             status=IF(?=TRUE,'new',status)
           WHERE id=?`,
          [
            alert.severity,
            reopened,
            alert.requestId,
            reopened,
            reopened,
            reopened,
            reopened,
            Number(reopened),
            reopened,
            alertId,
          ],
        );
        if (reopened) {
          incidentCount += 1;
          isNewIncident = true;
        }
      }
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

    if (isNewIncident && typeof notifyAdmins === 'function') {
      const currentTime = Number(now());
      const urgent = ['high', 'critical'].includes(alert.severity);
      await notifyAdmins({
        type: 'security_alert',
        title: `${alert.severity.toUpperCase()}: ${alert.title}`,
        body: `${alert.summary}${alert.route ? ` Source: ${alert.route}.` : ''}`,
        data: { alertId, severity: alert.severity },
        channels: urgent ? ['in_app', 'push', 'email'] : ['in_app'],
        dedupeKey: `security-alert:${alert.fingerprint}:${incidentCount}:${Math.floor(currentTime / 900000)}`,
      });
    }
    return { id: alertId, fingerprint: alert.fingerprint, incidentCount };
  }

  async function resolveMonitor(monitor) {
    if (!['api-health', 'api-ready'].includes(monitor)) {
      throw new Error('Unsupported uptime monitor');
    }
    const fingerprint = normalizeAlertContext({
      type: 'service_down',
      source: 'monitor',
      routeTemplate: monitor,
    }).fingerprint;
    const [result] = await pool.execute(
      `UPDATE security_alerts
       SET status='resolved',resolved_by=NULL,resolved_at=UTC_TIMESTAMP()
       WHERE fingerprint=? AND status<>'resolved'`,
      [fingerprint],
    );
    return result.affectedRows > 0;
  }

  return Object.freeze({ record, resolveMonitor });
}
