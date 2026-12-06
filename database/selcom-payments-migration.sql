CREATE TABLE IF NOT EXISTS professional_subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_key VARCHAR(60) NOT NULL,
  plan_name VARCHAR(100) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'TZS',
  billing_interval ENUM('monthly','yearly','one_time') NOT NULL,
  status ENUM('pending_payment','active','expired','cancelled','failed') NOT NULL DEFAULT 'pending_payment',
  starts_at DATETIME NULL,
  expires_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_professional_subscription_user FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_professional_subscription_user (user_id, status, expires_at)
) ENGINE=InnoDB;

ALTER TABLE payments MODIFY COLUMN booking_id BIGINT UNSIGNED NULL;
ALTER TABLE payments ADD COLUMN purpose ENUM('booking','subscription') NOT NULL DEFAULT 'booking' AFTER booking_id;
ALTER TABLE payments ADD COLUMN subscription_id BIGINT UNSIGNED NULL AFTER purpose;
ALTER TABLE payments ADD COLUMN payment_method ENUM('hosted','wallet_push') NULL AFTER provider;
ALTER TABLE payments ADD COLUMN provider_reference VARCHAR(190) NULL AFTER provider_payment_id;
ALTER TABLE payments ADD COLUMN checkout_url TEXT NULL AFTER provider_reference;
ALTER TABLE payments ADD CONSTRAINT fk_payment_subscription FOREIGN KEY (subscription_id) REFERENCES professional_subscriptions(id);
ALTER TABLE payments ADD INDEX idx_payment_booking_status (booking_id, status, created_at);
ALTER TABLE payments ADD INDEX idx_payment_subscription (subscription_id, status);
