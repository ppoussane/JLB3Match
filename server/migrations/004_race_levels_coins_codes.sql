-- Signing up and in with an email address or a phone number: a one-time code is sent to it.
-- Stored normalised (email in lower case, phone as +98912...). Accounts made this way have no password ('').
ALTER TABLE users
  ADD COLUMN email VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER password_hash,
  ADD COLUMN phone VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER email,
  ADD UNIQUE KEY uq_users_email (email),
  ADD UNIQUE KEY uq_users_phone (phone);

-- One-time sign-in codes. Only a hash of each code is kept; a code works once, for a few minutes.
CREATE TABLE IF NOT EXISTS auth_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  channel ENUM('email', 'sms') NOT NULL,
  destination VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  -- The code's challenge (hashed), which only the device that asked for the code gets back: see routes/codes.ts.
  challenge_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_auth_codes_challenge (challenge_hash),
  KEY ix_auth_codes_destination (channel, destination, created_at),
  KEY ix_auth_codes_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Road Atlas levels made by players, from settings (see games/race/src/game/userLevels.ts). The game knows
-- them as "u" + id. status: published (listed), hidden (by its creator: still open to whoever bought it),
-- removed (by an admin: gone for everyone).
CREATE TABLE IF NOT EXISTS race_levels (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  creator_id INT UNSIGNED NOT NULL,
  name VARCHAR(40) NOT NULL,
  settings JSON NOT NULL,
  price INT UNSIGNED NOT NULL,
  status ENUM('published', 'hidden', 'removed') NOT NULL DEFAULT 'published',
  plays INT UNSIGNED NOT NULL DEFAULT 0,
  unlocks INT UNSIGNED NOT NULL DEFAULT 0,
  rating_sum INT UNSIGNED NOT NULL DEFAULT 0,
  rating_count INT UNSIGNED NOT NULL DEFAULT 0,
  earned INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_race_levels_creator (creator_id, created_at),
  KEY ix_race_levels_status (status, created_at),
  CONSTRAINT fk_race_levels_creator FOREIGN KEY (creator_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Each player's stars for a level (1 to 5), after driving it.
CREATE TABLE IF NOT EXISTS race_level_ratings (
  level_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  stars TINYINT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (level_id, user_id),
  KEY ix_race_level_ratings_user (user_id),
  CONSTRAINT fk_race_level_ratings_level FOREIGN KEY (level_id) REFERENCES race_levels (id) ON DELETE CASCADE,
  CONSTRAINT fk_race_level_ratings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Who bought which player's level, and for how much.
CREATE TABLE IF NOT EXISTS race_level_unlocks (
  level_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  price INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (level_id, user_id),
  KEY ix_race_level_unlocks_user (user_id),
  CONSTRAINT fk_race_level_unlocks_level FOREIGN KEY (level_id) REFERENCES race_levels (id) ON DELETE CASCADE,
  CONSTRAINT fk_race_level_unlocks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Coins bought in the Android app (Cafe Bazaar, Myket), each checked with the store first. A purchase token is
-- counted once (token_hash is its SHA-256). The record stays when its account is deleted (user_id NULL).
CREATE TABLE IF NOT EXISTS coin_purchases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NULL,
  store ENUM('bazaar', 'myket', 'test') NOT NULL,
  product_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  purchase_token VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  order_id VARCHAR(128) NULL,
  coins INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_coin_purchases_token (store, token_hash),
  KEY ix_coin_purchases_user (user_id, created_at),
  KEY ix_coin_purchases_created (created_at),
  CONSTRAINT fk_coin_purchases_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Every change the server makes to a player's Road Atlas coins (the game itself changes them in the save):
-- coins bought, players' levels bought, and creators' shares.
CREATE TABLE IF NOT EXISTS race_wallet_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  delta INT NOT NULL,
  kind ENUM('purchase', 'level_unlock', 'level_earning') NOT NULL,
  ref VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_race_wallet_log_user (user_id, created_at),
  CONSTRAINT fk_race_wallet_log_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
