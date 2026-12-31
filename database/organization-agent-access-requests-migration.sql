ALTER TABLE business_agent_invitations
  ADD COLUMN access_request_status ENUM('pending','approved','declined') NULL DEFAULT NULL AFTER can_manage_properties;

ALTER TABLE business_agent_invitations
  ADD COLUMN requested_organization_role ENUM('manager','agent') NULL AFTER access_request_status;

ALTER TABLE business_agent_invitations
  ADD COLUMN requested_can_manage_properties BOOLEAN NULL AFTER requested_organization_role;

ALTER TABLE business_agent_invitations
  ADD COLUMN access_requested_at DATETIME NULL AFTER requested_can_manage_properties;

ALTER TABLE business_agent_invitations
  ADD COLUMN access_resolved_at DATETIME NULL AFTER access_requested_at;

ALTER TABLE business_agent_invitations
  ADD COLUMN access_resolved_by_user_id BIGINT UNSIGNED NULL AFTER access_resolved_at;

ALTER TABLE business_agent_invitations
  ADD INDEX idx_business_agent_access_requests (business_id, access_request_status, access_requested_at);
