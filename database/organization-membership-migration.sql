ALTER TABLE business_agent_invitations
  MODIFY COLUMN status ENUM('pending','accepted','declined','revoked','suspended') NOT NULL DEFAULT 'pending',
  ADD COLUMN organization_role ENUM('manager','agent') NOT NULL DEFAULT 'agent' AFTER status,
  ADD INDEX idx_business_agent_membership (business_id, status, organization_role);
