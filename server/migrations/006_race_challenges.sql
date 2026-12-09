-- Jaddeh: challenges between players. One player dares another to beat their best on a level; the other has a day
-- from accepting, and their runs on that level count towards it. The game pays the winner a fixed prize.
CREATE TABLE IF NOT EXISTS race_challenges (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  challenger_id INT UNSIGNED NOT NULL,
  opponent_id INT UNSIGNED NOT NULL,
  level_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  -- The challenger's best on the level when they sent it: the distance to beat, in meters.
  target INT UNSIGNED NOT NULL,
  status ENUM('pending', 'active', 'finished', 'declined', 'cancelled', 'expired') NOT NULL DEFAULT 'pending',
  created_at DATETIME(3) NOT NULL,
  accepted_at DATETIME(3) NULL,
  -- pending: when the request lapses; active: when the time to beat the target runs out.
  ends_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  -- The opponent's best counted run on the level since accepting.
  best INT UNSIGNED NULL,
  winner_id INT UNSIGNED NULL,
  -- Coins the game paid the winner (0: none, past the day's limit).
  prize INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY ix_race_challenges_challenger (challenger_id, status),
  KEY ix_race_challenges_opponent (opponent_id, status, level_id),
  KEY ix_race_challenges_winner (winner_id, finished_at),
  CONSTRAINT fk_race_challenges_challenger FOREIGN KEY (challenger_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_race_challenges_opponent FOREIGN KEY (opponent_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Save and quit in the pause menu ends a run with the reason quit.
ALTER TABLE race_runs MODIFY reason ENUM('fuel', 'wreck', 'flip', 'quit') NULL;

-- The prize for winning a challenge.
ALTER TABLE race_wallet_log MODIFY kind ENUM('purchase', 'level_unlock', 'level_earning', 'challenge_prize') NOT NULL;
