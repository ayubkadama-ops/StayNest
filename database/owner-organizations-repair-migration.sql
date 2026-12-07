ALTER TABLE businesses
  ADD COLUMN direct_publish_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE businesses
  ADD COLUMN public_profile_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE businesses
  ADD COLUMN public_description VARCHAR(500) NULL;
