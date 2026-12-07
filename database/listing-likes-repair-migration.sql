CREATE TABLE IF NOT EXISTS listing_likes (
  user_id BIGINT UNSIGNED NOT NULL,
  listing_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, listing_id),
  CONSTRAINT fk_like_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_like_listing FOREIGN KEY (listing_id) REFERENCES listings(id)
) ENGINE=InnoDB;
