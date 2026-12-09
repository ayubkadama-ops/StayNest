USE staynest;

ALTER TABLE listing_agent_invitations
  ADD COLUMN request_direction ENUM('owner_invited','agent_requested') NOT NULL DEFAULT 'owner_invited' AFTER status,
  ADD COLUMN permissions_json JSON NULL AFTER request_direction;
