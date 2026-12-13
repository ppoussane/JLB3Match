-- Tarkib's coins follow the account (2026-12-13, later the same day as 010): the server keeps each player's balance
-- (tarkib_wallets) and every change to it (tarkib_coin_log): wins it credits itself, coins spent in the game, coins a
-- device had before (the game moves them in once), and admins' gifts. The balances games reported under 010 are
-- dropped, since each device moves its own coins in at its next sync, and gifts still waiting go in now.
DELETE FROM tarkib_wallets;

ALTER TABLE tarkib_wallets
  RENAME COLUMN reported_at TO updated_at,
  ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 0 AFTER coins,
  ADD COLUMN synced_at DATETIME(3) NULL;

CREATE TABLE IF NOT EXISTS tarkib_coin_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  -- The game's own id for a change, so each counts once; NULL for the server's own (wins, gifts).
  op VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  delta INT NOT NULL,
  kind ENUM('win', 'spend', 'import', 'admin_grant') NOT NULL,
  ref VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tarkib_coin_log_op (user_id, op),
  KEY ix_tarkib_coin_log_user (user_id, created_at),
  CONSTRAINT fk_tarkib_coin_log_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- When the player's game showed a Tarkib gift (it says so on screen once). Gifts games picked up under 010 were shown then.
ALTER TABLE coin_grants ADD COLUMN seen_at DATETIME(3) NULL AFTER delivered_at;

UPDATE coin_grants SET seen_at = delivered_at WHERE game = 'tarkib' AND delivered_at IS NOT NULL;

INSERT INTO tarkib_coin_log (user_id, op, delta, kind, ref, created_at)
  SELECT user_id, NULL, coins, 'admin_grant', CONCAT('grant:', id), created_at FROM coin_grants WHERE game = 'tarkib' AND delivered_at IS NULL;

INSERT INTO tarkib_wallets (user_id, coins, revision, updated_at)
  SELECT user_id, LEAST(SUM(coins), 100000000), 1, MAX(created_at) FROM coin_grants WHERE game = 'tarkib' AND delivered_at IS NULL GROUP BY user_id;

UPDATE coin_grants SET delivered_at = created_at WHERE game = 'tarkib' AND delivered_at IS NULL;
