INSERT IGNORE INTO monetization_plans
  (plan_key,name,audience,description,price_amount,currency,billing_interval,features_json,is_enabled)
VALUES
  ('owner-free-v2','Owner Free','owners','Add one active listing, five photos, and five monthly booking requests. Existing published listings remain visible when your plan changes.',0,'TZS','one_time','{"max_active_listings":1,"max_photos_per_listing":5,"booking_requests_per_month":5,"max_organizations":0,"max_agents_across_organizations":0,"featured_days_per_month":0,"video_upload":false}',TRUE),
  ('agent-free-v2','Agent Free','agents','Add up to three active listings and view the five most recent leads. Existing published listings remain visible when your plan changes.',0,'TZS','one_time','{"max_active_listings":3,"visible_leads_limit":5,"max_staff_accounts":0,"full_lead_inbox":false,"bulk_upload":false,"boosted_placement":false,"reports":false}',TRUE);
