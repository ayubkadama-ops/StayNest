CREATE TABLE IF NOT EXISTS security_alerts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fingerprint CHAR(64) NOT NULL,
  alert_type VARCHAR(40) NOT NULL,
  severity ENUM('low','medium','high','critical') NOT NULL,
  source VARCHAR(24) NOT NULL,
  route_template VARCHAR(190) NULL,
  request_id VARCHAR(100) NULL,
  summary VARCHAR(500) NOT NULL,
  status ENUM('new','acknowledged','resolved') NOT NULL DEFAULT 'new',
  occurrence_count BIGINT UNSIGNED NOT NULL DEFAULT 1,
  incident_count BIGINT UNSIGNED NOT NULL DEFAULT 1,
  first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  acknowledged_by BIGINT UNSIGNED NULL,
  acknowledged_at DATETIME NULL,
  resolved_by BIGINT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_security_alert_fingerprint UNIQUE (fingerprint),
  CONSTRAINT fk_security_alert_acknowledger FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_security_alert_resolver FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_security_alert_status_time (status,last_seen_at),
  INDEX idx_security_alert_severity_time (severity,last_seen_at),
  INDEX idx_security_alert_type_time (alert_type,last_seen_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS security_devices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  device_hash BINARY(32) NOT NULL,
  first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_security_device_user_hash UNIQUE (user_id,device_hash),
  CONSTRAINT fk_security_device_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_security_device_last_seen (user_id,last_seen_at)
) ENGINE=InnoDB;
