USE staynest;

ALTER TABLE user_profiles
  ADD COLUMN owner_profile_enabled BOOLEAN NOT NULL DEFAULT FALSE AFTER bio;
