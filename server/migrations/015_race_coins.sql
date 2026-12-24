-- The server keeps every player's Jaddeh coins now (server/src/race-coins.ts). The coin number in a save is ignored:
-- the server counts the runs a save brings, once each, and charges what the save bought.

-- Guests' runs are opened too, with a random id their device keeps (only its SHA-256 is here), so their coins can join
-- an account later. coins: the coins picked up; bonus: the stunt coins (flips, air time). credit: a run finished by a
-- game that doesn't send its runs with a save (from before this): what of it the player's saves can still count.
ALTER TABLE race_runs
  MODIFY user_id INT UNSIGNED NULL,
  ADD COLUMN guest_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER user_id,
  ADD COLUMN bonus INT UNSIGNED NULL AFTER coins,
  ADD COLUMN credit INT UNSIGNED NULL AFTER bonus;

-- The runs a save brought (claims, by the key the device made for each), so that each counts once. run_id: the run the
-- server opened for it, if it did. value: what it can count for (its coins, capped by its road and its time). counted:
-- what has been added so far, less than value while it waits for the offline allowance.
CREATE TABLE IF NOT EXISTS race_claims (
  user_id INT UNSIGNED NOT NULL,
  claim_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_id BIGINT UNSIGNED NULL,
  value INT UNSIGNED NOT NULL,
  counted INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, claim_key),
  UNIQUE KEY uq_race_claims_run (run_id),
  CONSTRAINT fk_race_claims_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Every change to a player's coins is logged now, the ones a save brings too: runs (run; offline_run for those the
-- server didn't see), coins from before this that came without their runs (carried), things bought in the game (shop),
-- runs carried on for coins (continue) and an admin's coins for trying the game out (test_coins).
ALTER TABLE race_wallet_log
  MODIFY kind ENUM('purchase', 'level_unlock', 'level_earning', 'admin_grant', 'run', 'offline_run', 'carried', 'shop', 'continue', 'test_coins') NOT NULL,
  ADD KEY ix_race_wallet_log_kind (user_id, kind, created_at);
