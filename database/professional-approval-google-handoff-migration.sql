ALTER TABLE agent_profiles
  ADD COLUMN approval_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved' AFTER business_id;

INSERT IGNORE INTO agent_profiles (user_id, approval_status)
SELECT ur.user_id, IF(u.status='pending', 'pending', 'approved')
FROM user_roles ur
JOIN roles r ON r.id=ur.role_id
JOIN users u ON u.id=ur.user_id
WHERE r.name='property_owner';

UPDATE agent_profiles ap
JOIN users u ON u.id=ap.user_id
JOIN user_roles ur ON ur.user_id=u.id
JOIN roles r ON r.id=ur.role_id
LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id
SET ap.approval_status=IF(u.status='pending', 'pending', 'approved')
WHERE r.name IN ('agent','property_owner') AND sa.id IS NULL;

UPDATE users u
JOIN user_roles ur ON ur.user_id=u.id
JOIN roles r ON r.id=ur.role_id
JOIN agent_profiles ap ON ap.user_id=u.id
LEFT JOIN agent_subaccounts sa ON sa.subagent_user_id=u.id
SET u.status='active'
WHERE u.status='pending' AND r.name IN ('agent','property_owner')
  AND ap.approval_status='pending' AND sa.id IS NULL;

CREATE TABLE IF NOT EXISTS google_auth_handoffs (
  token_hash BINARY(32) PRIMARY KEY,
  google_id VARCHAR(255) NOT NULL,
  email VARCHAR(254) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  avatar_url VARCHAR(2048) NULL,
  user_id BIGINT UNSIGNED NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_google_auth_handoffs_expiry (expires_at),
  CONSTRAINT fk_google_auth_handoffs_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
