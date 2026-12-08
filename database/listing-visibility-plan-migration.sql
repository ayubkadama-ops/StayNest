UPDATE monetization_plans
SET description='Add one active listing, five photos, and five monthly booking requests. Existing published listings remain visible when your plan changes.'
WHERE plan_key='owner-free-v2'
  AND description='One active listing, five photos, five monthly booking requests, and no organizations or agents.';

UPDATE monetization_plans
SET description='Add up to five active listings, with 15 photos per listing, unlimited booking requests, one organization, and three agents. Existing published listings remain visible when your plan changes.'
WHERE plan_key='owner-plus-monthly-v2'
  AND description='Five active listings, 15 photos per listing, unlimited booking requests, one organization, and three agents.';

UPDATE monetization_plans
SET description='Annual Owner Plus plan with a five-active-listing creation limit, priced at ten monthly payments. Existing published listings remain visible when your plan changes.'
WHERE plan_key='owner-plus-yearly-v2'
  AND description='Annual Owner Plus plan, priced at ten monthly payments.';

UPDATE monetization_plans
SET description='Add up to three active listings and view the five most recent leads. Existing published listings remain visible when your plan changes.'
WHERE plan_key='agent-free-v2'
  AND description='Three active listings and visibility of the five most recent leads.';

UPDATE monetization_plans
SET description='Add up to 25 active listings, with two staff accounts, full lead inbox, and bulk upload. Existing published listings remain visible when your plan changes.'
WHERE plan_key='agent-growth-monthly-v2'
  AND description='25 active listings, two staff accounts, full lead inbox, and bulk upload.';

UPDATE monetization_plans
SET description='Annual Agent Growth plan with a 25-active-listing creation limit, priced at ten monthly payments. Existing published listings remain visible when your plan changes.'
WHERE plan_key='agent-growth-yearly-v2'
  AND description='Annual Agent Growth plan, priced at ten monthly payments.';

UPDATE notifications
SET title='Your listing plan limit changed',
    body='Existing published listings remain visible. Your plan limit applies when adding new listings.'
WHERE type='listing_hidden_plan_limit';
