CREATE TABLE IF NOT EXISTS analytics_funnel_daily (
  event_date DATE NOT NULL,
  event_name ENUM('search', 'listing_view', 'booking_start', 'booking_request') NOT NULL,
  property_category VARCHAR(32) NOT NULL DEFAULT 'all',
  event_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (event_date, event_name, property_category),
  INDEX idx_analytics_funnel_period (event_date, event_name)
) ENGINE=InnoDB;
