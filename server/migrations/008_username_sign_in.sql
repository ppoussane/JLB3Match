-- Since 2026-12-10 players sign up with a username and a password. They may add a mobile number, when signing up or
-- later in a game's account settings, to get back into their account once the server can send texts. Nothing checks
-- those numbers yet and two accounts may have the same one: only usernames are unique.
-- password_reset_at: when an admin last set the account's password (after a forgotten-password request), until the
-- player picks their own.
-- phone_verified_at: when a texted code proved the number. Every number before this came from one.
ALTER TABLE users
  ADD COLUMN password_reset_at DATETIME(3) NULL AFTER password_hash,
  ADD COLUMN phone_verified_at DATETIME(3) NULL AFTER phone,
  DROP INDEX uq_users_phone,
  ADD KEY ix_users_phone (phone);

UPDATE users SET phone_verified_at = created_at WHERE phone IS NOT NULL;

-- A proved number belongs to one account, so a texted code (SMS_SIGN_IN) still signs in to just that one.
ALTER TABLE users
  ADD COLUMN verified_phone VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin
    GENERATED ALWAYS AS (IF(phone_verified_at IS NULL, NULL, phone)) STORED AFTER phone_verified_at,
  ADD UNIQUE KEY uq_users_verified_phone (verified_phone);

-- Forgotten passwords: a player asks in a game, with a mobile number to send the new password to. An admin sets one
-- in the admin panel and sends it to that number by hand (until the server can text), which closes the request.
CREATE TABLE IF NOT EXISTS password_requests (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  phone VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL,
  -- Closed when an admin sets a new password ('reset') or closes it without one ('dismissed').
  closed_at DATETIME(3) NULL,
  closed_by INT UNSIGNED NULL,
  outcome ENUM('reset', 'dismissed') NULL,
  PRIMARY KEY (id),
  KEY ix_password_requests_open (closed_at, created_at),
  KEY ix_password_requests_user (user_id, closed_at),
  CONSTRAINT fk_password_requests_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
