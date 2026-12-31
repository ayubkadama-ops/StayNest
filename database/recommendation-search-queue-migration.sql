CREATE TABLE IF NOT EXISTS recommendation_search_event_queue (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  intent_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  search_area VARCHAR(120) NULL,
  property_type VARCHAR(50) NULL,
  transaction_type VARCHAR(20) NULL,
  search_day DATE NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_recommendation_search_queue_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_recommendation_search_queue_created (created_at,id),
  INDEX idx_recommendation_search_queue_user (user_id,id)
) ENGINE=InnoDB;
