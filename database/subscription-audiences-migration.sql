ALTER TABLE monetization_plans
  MODIFY COLUMN audience ENUM('tenants','agents','agencies','developers','owners') NOT NULL;

ALTER TABLE professional_subscriptions
  ADD COLUMN audience ENUM('tenants','agents','agencies','developers','owners') NOT NULL DEFAULT 'owners' AFTER user_id;

ALTER TABLE professional_subscriptions
  ADD COLUMN features_snapshot_json JSON NULL AFTER billing_interval;

UPDATE professional_subscriptions ps
LEFT JOIN monetization_plans mp ON mp.plan_key=ps.plan_key
SET ps.audience=COALESCE(mp.audience,'owners'),
    ps.features_snapshot_json=COALESCE(mp.features_json,JSON_OBJECT());

ALTER TABLE professional_subscriptions
  MODIFY COLUMN features_snapshot_json JSON NOT NULL;

CREATE INDEX idx_professional_subscription_audience
  ON professional_subscriptions (user_id,audience,status,expires_at);

INSERT IGNORE INTO monetization_plans
  (plan_key,name,audience,description,price_amount,currency,billing_interval,features_json,is_enabled)
VALUES
  ('tenant-free','Freemium','tenants','Browse and book homes, save up to 10 properties, and create one search alert.',0,'TZS','one_time','{"saved_properties_limit":10,"search_alerts_limit":1}',TRUE),
  ('tenant-plus','Tenant Plus','tenants','Keep a larger shortlist and create up to 20 saved-search alerts.',5000,'TZS','monthly','{"saved_properties_limit":1000,"search_alerts_limit":20}',TRUE),
  ('owner-free','Freemium Owner','owners','List and manage one active property with the standard owner workspace.',0,'TZS','one_time','{"max_active_listings":1}',TRUE),
  ('owner-growth','Owner Growth','owners','Manage up to 10 active properties with the standard owner workspace.',25000,'TZS','monthly','{"max_active_listings":10}',TRUE);
