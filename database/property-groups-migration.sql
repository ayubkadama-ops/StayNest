CREATE TABLE IF NOT EXISTS property_groups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  business_id BIGINT UNSIGNED NULL,
  property_type_id SMALLINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  description TEXT NULL,
  city VARCHAR(100) NULL,
  region VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_property_group_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_property_group_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL,
  CONSTRAINT fk_property_group_type FOREIGN KEY (property_type_id) REFERENCES property_types(id),
  INDEX idx_property_groups_owner (owner_user_id, created_at, id),
  INDEX idx_property_groups_business (business_id, id)
) ENGINE=InnoDB;

ALTER TABLE listings ADD COLUMN property_group_id BIGINT UNSIGNED NULL AFTER business_id;
CREATE INDEX idx_listings_property_group ON listings (property_group_id, status, deleted_at);
ALTER TABLE listings
  ADD CONSTRAINT fk_listing_property_group
  FOREIGN KEY (property_group_id) REFERENCES property_groups(id) ON DELETE SET NULL;
