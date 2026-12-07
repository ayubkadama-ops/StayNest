ALTER TABLE businesses
  ADD COLUMN public_profile_enabled BOOLEAN NOT NULL DEFAULT FALSE AFTER direct_publish_enabled,
  ADD COLUMN public_description VARCHAR(500) NULL AFTER public_profile_enabled;

ALTER TABLE listings
  ADD COLUMN business_id BIGINT UNSIGNED NULL AFTER owner_user_id,
  ADD INDEX idx_listings_business (business_id, status, deleted_at),
  ADD CONSTRAINT fk_listing_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL;

UPDATE listings l
JOIN businesses b
  ON b.owner_user_id=l.owner_user_id AND b.business_type='owner'
LEFT JOIN businesses newer
  ON newer.owner_user_id=b.owner_user_id AND newer.business_type='owner'
  AND (newer.updated_at>b.updated_at OR (newer.updated_at=b.updated_at AND newer.id>b.id))
SET l.business_id=b.id
WHERE l.business_id IS NULL AND newer.id IS NULL;

CREATE TABLE IF NOT EXISTS business_agent_invitations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  business_id BIGINT UNSIGNED NOT NULL,
  agent_user_id BIGINT UNSIGNED NOT NULL,
  invited_by_user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending','accepted','declined','revoked') NOT NULL DEFAULT 'pending',
  can_manage_organization BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage_properties BOOLEAN NOT NULL DEFAULT FALSE,
  invited_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at DATETIME NULL,
  CONSTRAINT fk_business_agent_invitation_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  CONSTRAINT fk_business_agent_invitation_agent FOREIGN KEY (agent_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_business_agent_invitation_owner FOREIGN KEY (invited_by_user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_business_agent (business_id, agent_user_id),
  INDEX idx_business_agent_invitations_agent (agent_user_id, status, invited_at)
) ENGINE=InnoDB;

UPDATE monetization_plans
SET description='Manage one organization and one active property with the standard owner workspace.',
    features_json=JSON_SET(COALESCE(features_json, JSON_OBJECT()), '$.max_organizations', 1)
WHERE plan_key='owner-free' AND audience='owners'
  AND COALESCE(JSON_CONTAINS_PATH(features_json, 'one', '$.max_organizations'), 0)=0;

UPDATE monetization_plans
SET description='Manage up to three organizations and 10 active properties with the standard owner workspace.',
    features_json=JSON_SET(COALESCE(features_json, JSON_OBJECT()), '$.max_organizations', 3)
WHERE plan_key='owner-growth' AND audience='owners'
  AND COALESCE(JSON_CONTAINS_PATH(features_json, 'one', '$.max_organizations'), 0)=0;

UPDATE professional_subscriptions ps
JOIN monetization_plans mp ON mp.plan_key=ps.plan_key AND mp.audience=ps.audience
SET ps.features_snapshot_json=JSON_SET(
  COALESCE(ps.features_snapshot_json, JSON_OBJECT()),
  '$.max_organizations',
  COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(mp.features_json, '$.max_organizations')) AS UNSIGNED), 1)
)
WHERE ps.audience='owners'
  AND (ps.features_snapshot_json IS NULL
    OR COALESCE(JSON_CONTAINS_PATH(ps.features_snapshot_json, 'one', '$.max_organizations'), 0)=0);
