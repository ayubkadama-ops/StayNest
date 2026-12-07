USE staynest;

ALTER TABLE bookings
  MODIFY status ENUM('pending','payment_pending','confirmed','declined','cancelled','completed','disputed','lapsed') NOT NULL DEFAULT 'pending';

ALTER TABLE notifications
  ADD COLUMN event_key VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NULL;

CREATE UNIQUE INDEX uq_notifications_event_key ON notifications (event_key);

ALTER TABLE user_notification_preferences
  ADD COLUMN listing_updates BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE user_notification_preferences
  ADD COLUMN organization_updates BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE user_notification_preferences
  ADD COLUMN subscription_updates BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS notification_delivery_jobs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  notification_id BIGINT UNSIGNED NULL,
  delivery_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  recipient_email VARCHAR(254) NULL,
  type VARCHAR(80) NOT NULL,
  channel ENUM('email','push','sms') NOT NULL,
  status ENUM('queued','processing','sent','failed','skipped') NOT NULL DEFAULT 'queued',
  payload_encrypted MEDIUMBLOB NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_at DATETIME NULL,
  sent_at DATETIME NULL,
  last_error VARCHAR(500) NULL,
  dedupe_key VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_job_notification FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE SET NULL,
  CONSTRAINT fk_notification_job_delivery FOREIGN KEY (delivery_id) REFERENCES notification_deliveries(id) ON DELETE SET NULL,
  CONSTRAINT fk_notification_job_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_notification_job_dedupe (dedupe_key, channel),
  INDEX idx_notification_job_queue (status, available_at, locked_at),
  INDEX idx_notification_job_email_log (channel, user_id, created_at, status)
) ENGINE=InnoDB;
