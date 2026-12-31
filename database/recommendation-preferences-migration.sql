CREATE TABLE IF NOT EXISTS recommendation_preferences (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_recommendation_preferences_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS recommendation_listing_feedback (
  user_id BIGINT UNSIGNED NOT NULL,
  listing_id BIGINT UNSIGNED NOT NULL,
  feedback ENUM('not_interested') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id,listing_id),
  CONSTRAINT fk_recommendation_feedback_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_recommendation_feedback_listing FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE,
  INDEX idx_recommendation_feedback_listing (listing_id,feedback)
) ENGINE=InnoDB;

CREATE INDEX idx_views_viewer_recency_listing ON listing_views (viewer_user_id,viewed_at,listing_id);
CREATE INDEX idx_bookings_discovery_requests ON bookings (status,created_at,listing_id);
