-- "Continue with Google": the Google account an account signs in with (the ID token's `sub`, which never
-- changes). Its email address goes in `email`, so a Google account can also find the account its address made.
ALTER TABLE users
  ADD COLUMN google_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER phone,
  ADD UNIQUE KEY uq_users_google (google_id);
