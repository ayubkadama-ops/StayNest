CREATE TABLE IF NOT EXISTS recommendation_search_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  intent_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  search_area VARCHAR(120) NULL,
  property_type VARCHAR(50) NULL,
  transaction_type VARCHAR(20) NULL,
  search_day DATE NOT NULL,
  search_count SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  last_searched_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_recommendation_search_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_recommendation_search_intent (user_id,intent_key,search_day),
  INDEX idx_recommendation_search_user_time (user_id,last_searched_at),
  INDEX idx_recommendation_search_area_time (search_area,last_searched_at),
  INDEX idx_recommendation_search_type_time (property_type,transaction_type,last_searched_at)
) ENGINE=InnoDB;

CREATE INDEX idx_views_recency_listing ON listing_views (viewed_at,listing_id);
CREATE INDEX idx_likes_recency_listing ON listing_likes (created_at,listing_id);
CREATE INDEX idx_bookings_confirmed_discovery ON bookings (status,confirmed_at,listing_id);
