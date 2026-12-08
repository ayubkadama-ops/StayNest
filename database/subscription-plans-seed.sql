USE staynest;

-- Run after Part 2 is deployed; keep old subscriptions but replace purchasable owner/agent plans.
UPDATE monetization_plans
SET is_enabled=FALSE
WHERE plan_key IN ('owner-free','owner-growth','agent-free','agent-growth');

INSERT INTO monetization_plans
  (plan_key,name,audience,description,price_amount,currency,billing_interval,features_json,is_enabled)
VALUES
  ('owner-free-v2','Owner Free','owners','Add one active listing, five photos, and five monthly booking requests. Existing published listings remain visible when your plan changes.',0,'TZS','one_time','{"max_active_listings":1,"max_photos_per_listing":5,"booking_requests_per_month":5,"max_organizations":0,"max_agents_across_organizations":0,"featured_days_per_month":0,"video_upload":false}',TRUE),
  ('owner-plus-monthly-v2','Owner Plus','owners','Add up to five active listings, with 15 photos per listing, unlimited booking requests, one organization, and three agents. Existing published listings remain visible when your plan changes.',10000,'TZS','monthly','{"max_active_listings":5,"max_photos_per_listing":15,"max_organizations":1,"max_agents_across_organizations":3,"featured_days_per_month":0,"video_upload":false}',TRUE),
  ('owner-plus-yearly-v2','Owner Plus','owners','Annual Owner Plus plan with a five-active-listing creation limit, priced at ten monthly payments. Existing published listings remain visible when your plan changes.',100000,'TZS','yearly','{"max_active_listings":5,"max_photos_per_listing":15,"max_organizations":1,"max_agents_across_organizations":3,"featured_days_per_month":0,"video_upload":false}',TRUE),
  ('owner-pro-monthly-v2','Owner Pro','owners','Unlimited active listings and booking requests, 30 photos plus video per listing, five organizations, 20 agents, and seven featured days per month.',25000,'TZS','monthly','{"max_photos_per_listing":30,"max_organizations":5,"max_agents_across_organizations":20,"featured_days_per_month":7,"video_upload":true}',TRUE),
  ('owner-pro-yearly-v2','Owner Pro','owners','Annual Owner Pro plan, priced at ten monthly payments.',250000,'TZS','yearly','{"max_photos_per_listing":30,"max_organizations":5,"max_agents_across_organizations":20,"featured_days_per_month":7,"video_upload":true}',TRUE),
  ('agent-free-v2','Agent Free','agents','Add up to three active listings and view the five most recent leads. Existing published listings remain visible when your plan changes.',0,'TZS','one_time','{"max_active_listings":3,"visible_leads_limit":5,"max_staff_accounts":0,"full_lead_inbox":false,"bulk_upload":false,"boosted_placement":false,"reports":false}',TRUE),
  ('agent-growth-monthly-v2','Agent Growth','agents','Add up to 25 active listings, with two staff accounts, full lead inbox, and bulk upload. Existing published listings remain visible when your plan changes.',30000,'TZS','monthly','{"max_active_listings":25,"max_staff_accounts":2,"full_lead_inbox":true,"bulk_upload":true,"boosted_placement":false,"reports":false}',TRUE),
  ('agent-growth-yearly-v2','Agent Growth','agents','Annual Agent Growth plan with a 25-active-listing creation limit, priced at ten monthly payments. Existing published listings remain visible when your plan changes.',300000,'TZS','yearly','{"max_active_listings":25,"max_staff_accounts":2,"full_lead_inbox":true,"bulk_upload":true,"boosted_placement":false,"reports":false}',TRUE),
  ('agent-premium-monthly-v2','Agent Premium','agents','Unlimited active listings, ten staff accounts, full lead inbox, bulk upload, boosted placement, and reports.',80000,'TZS','monthly','{"max_staff_accounts":10,"full_lead_inbox":true,"bulk_upload":true,"boosted_placement":true,"reports":true}',TRUE),
  ('agent-premium-yearly-v2','Agent Premium','agents','Annual Agent Premium plan, priced at ten monthly payments.',800000,'TZS','yearly','{"max_staff_accounts":10,"full_lead_inbox":true,"bulk_upload":true,"boosted_placement":true,"reports":true}',TRUE)
ON DUPLICATE KEY UPDATE
  name=VALUES(name),
  audience=VALUES(audience),
  description=VALUES(description),
  price_amount=VALUES(price_amount),
  currency=VALUES(currency),
  billing_interval=VALUES(billing_interval),
  features_json=VALUES(features_json),
  is_enabled=VALUES(is_enabled);
