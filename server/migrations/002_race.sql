-- Road Atlas (games/race) joins the platform: one account for every game.
-- Accounts made in Road Atlas have no football club until the player picks one in Matchday.
ALTER TABLE users MODIFY team_id INT UNSIGNED NULL;

-- Each player's Road Atlas progress (coins, cars, upgrades, levels), as the game sends it.
-- revision goes up by one with every save, so a device that saved from an older copy is told to merge first.
CREATE TABLE IF NOT EXISTS race_saves (
  user_id INT UNSIGNED NOT NULL,
  progress JSON NOT NULL,
  revision INT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_race_saves_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One row per run. Level and car ids are the game's own ('alps', 'suv'). Unfinished runs are deleted after two days.
CREATE TABLE IF NOT EXISTS race_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  level_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  car_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  status ENUM('started', 'finished', 'rejected') NOT NULL DEFAULT 'started',
  distance INT UNSIGNED NULL,
  coins INT UNSIGNED NULL,
  reason ENUM('fuel', 'wreck', 'flip') NULL,
  PRIMARY KEY (id),
  KEY ix_race_runs_user (user_id, started_at),
  KEY ix_race_runs_level (level_id, status),
  KEY ix_race_runs_status (status, started_at),
  CONSTRAINT fk_race_runs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Each player's best counted distance on each level: the leaderboards.
CREATE TABLE IF NOT EXISTS race_bests (
  user_id INT UNSIGNED NOT NULL,
  level_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  distance INT UNSIGNED NOT NULL,
  car_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_id BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, level_id),
  KEY ix_race_bests_board (level_id, distance DESC, updated_at),
  CONSTRAINT fk_race_bests_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
