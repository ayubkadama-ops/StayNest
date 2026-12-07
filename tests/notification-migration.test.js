import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SCHEMA_MIGRATIONS } from '../server/schema-migrations.js';

test('notification queue migration is registered and preserves email delivery audit data', async () => {
  assert.ok(SCHEMA_MIGRATIONS.includes('notification-email-queue-migration.sql'));
  const migration = await readFile(new URL('../database/notification-email-queue-migration.sql', import.meta.url), 'utf8');

  assert.match(migration, /CREATE TABLE IF NOT EXISTS notification_delivery_jobs/);
  assert.match(migration, /recipient_email VARCHAR\(254\) NULL/);
  assert.match(migration, /payload_encrypted MEDIUMBLOB NOT NULL/);
  assert.match(migration, /attempts TINYINT UNSIGNED NOT NULL DEFAULT 0/);
  assert.match(migration, /INDEX idx_notification_job_email_log \(channel, user_id, created_at, status\)/);
  assert.match(migration, /status ENUM\([^;]*'lapsed'/);
});
