-- Coins an admin gives a player from the admin panel's players list, in either game. Jaddeh's go straight into the
-- player's save (race_saves, logged in race_wallet_log as 'admin_grant'), so they arrive at once. Tarkib keeps its coins
-- on the player's device: its game picks up the coins waiting for the account (POST /api/wallet) and adds each gift once.
ALTER TABLE race_wallet_log MODIFY kind ENUM('purchase', 'level_unlock', 'level_earning', 'admin_grant') NOT NULL;

CREATE TABLE IF NOT EXISTS coin_grants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  game ENUM('tarkib', 'jaddeh') NOT NULL,
  coins INT UNSIGNED NOT NULL,
  admin_id INT UNSIGNED NULL,
  note VARCHAR(200) NULL,
  created_at DATETIME(3) NOT NULL,
  -- When the coins reached the player: at once in Jaddeh, when Tarkib's game picked them up there.
  delivered_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_coin_grants_waiting (user_id, game, delivered_at),
  CONSTRAINT fk_coin_grants_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_coin_grants_admin FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Tarkib's coins as the player's device last reported them (the game keeps them there), for the admin panel.
CREATE TABLE IF NOT EXISTS tarkib_wallets (
  user_id INT UNSIGNED NOT NULL,
  coins INT UNSIGNED NOT NULL,
  reported_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_tarkib_wallets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
