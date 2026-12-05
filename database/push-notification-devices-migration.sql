CREATE TABLE IF NOT EXISTS notification_devices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  expo_push_token VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  platform ENUM('ios','android') NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_device_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_notification_device_token (expo_push_token),
  INDEX idx_notification_devices_user (user_id, enabled)
) ENGINE=InnoDB;
