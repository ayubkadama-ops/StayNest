ALTER TABLE professional_subscriptions
  ADD COLUMN grace_ends_at DATETIME NULL
  AFTER expires_at;

CREATE INDEX idx_listings_owner_active_plan
  ON listings (owner_user_id, deleted_at, status, created_at, id);

CREATE INDEX idx_listings_agent_active_plan
  ON listings (agent_user_id, deleted_at, status, created_at, id);

CREATE TABLE IF NOT EXISTS listing_featured_promotions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  listing_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  audience ENUM('owners','agents') NOT NULL,
  days SMALLINT UNSIGNED NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_featured_promotion_listing FOREIGN KEY (listing_id) REFERENCES listings(id),
  CONSTRAINT fk_featured_promotion_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT chk_featured_promotion_days CHECK (days > 0),
  INDEX idx_featured_promotion_user_month (user_id, created_at),
  INDEX idx_featured_promotion_listing_active (listing_id, starts_at, ends_at)
) ENGINE=InnoDB;
