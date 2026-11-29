-- Matchday schema, MySQL 8.4, utf8mb4. All DATETIME columns hold UTC.
-- Statements end with ';' at the end of a line (see splitSql in src/migrate.ts).

CREATE TABLE IF NOT EXISTS stadiums (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  city VARCHAR(80) NOT NULL DEFAULT '',
  capacity INT UNSIGNED NOT NULL DEFAULT 0,
  sky ENUM('night', 'dusk', 'day') NOT NULL DEFAULT 'night',
  seats CHAR(7) NOT NULL,
  accent CHAR(7) NOT NULL,
  grass CHAR(7) NOT NULL,
  image VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS teams (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  short VARCHAR(8) NOT NULL,
  kit_primary CHAR(7) NOT NULL,
  kit_secondary CHAR(7) NOT NULL,
  kit_trim CHAR(7) NOT NULL,
  kit_pattern ENUM('plain', 'stripes', 'hoops', 'sash', 'halves') NOT NULL DEFAULT 'plain',
  badge VARCHAR(255) NULL,
  stadium_id INT UNSIGNED NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_teams_slug (slug),
  KEY ix_teams_stadium (stadium_id),
  CONSTRAINT fk_teams_stadium FOREIGN KEY (stadium_id) REFERENCES stadiums (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS players (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  team_id INT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  shirt_number TINYINT UNSIGNED NOT NULL,
  position ENUM('GK', 'DF', 'MF', 'FW') NOT NULL,
  face JSON NOT NULL,
  photo VARCHAR(255) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_players_team (team_id, sort_order),
  CONSTRAINT fk_players_team FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- venue 'home': every level at the player's club's stadium; 'list': levels go round stadium_ids in order.
CREATE TABLE IF NOT EXISTS seasons (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  venue ENUM('home', 'list') NOT NULL DEFAULT 'home',
  stadium_ids JSON NOT NULL,
  starts_at DATETIME(3) NULL,
  ends_at DATETIME(3) NULL,
  status ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- definition: the LevelDef without its id. version goes up whenever the definition changes.
CREATE TABLE IF NOT EXISTS levels (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  season_id INT UNSIGNED NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  status ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  name VARCHAR(80) NOT NULL,
  definition JSON NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_levels_season (season_id, sort_order),
  CONSTRAINT fk_levels_season FOREIGN KEY (season_id) REFERENCES seasons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Usernames are unique ignoring case (the _ai_ci collation).
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  team_id INT UNSIGNED NOT NULL,
  banned TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  KEY ix_users_team (team_id),
  KEY ix_users_created (created_at),
  CONSTRAINT fk_users_team FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS admins (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  last_login_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admins_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Only the SHA-256 of each token is stored. subject_id is a users.id or admins.id, depending on kind.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind ENUM('user', 'admin') NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY (token_hash),
  KEY ix_sessions_subject (kind, subject_id),
  KEY ix_sessions_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One row per level attempt. level_snapshot and times are what the run is verified and scored against.
CREATE TABLE IF NOT EXISTS runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  level_id INT UNSIGNED NOT NULL,
  season_id INT UNSIGNED NOT NULL,
  team_id INT UNSIGNED NOT NULL,
  seed INT UNSIGNED NOT NULL,
  level_version INT UNSIGNED NOT NULL,
  level_snapshot JSON NOT NULL,
  times JSON NOT NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  status ENUM('started', 'won', 'lost', 'rejected') NOT NULL DEFAULT 'started',
  total INT UNSIGNED NULL,
  stars TINYINT UNSIGNED NULL,
  seconds DECIMAL(10, 3) NULL,
  history JSON NULL,
  PRIMARY KEY (id),
  KEY ix_runs_user (user_id, started_at),
  KEY ix_runs_level_stats (level_id, status, level_version, seconds),
  KEY ix_runs_season (season_id),
  KEY ix_runs_started (started_at),
  CONSTRAINT fk_runs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_runs_level FOREIGN KEY (level_id) REFERENCES levels (id) ON DELETE CASCADE,
  CONSTRAINT fk_runs_season FOREIGN KEY (season_id) REFERENCES seasons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Each player's best verified win on each level.
CREATE TABLE IF NOT EXISTS level_bests (
  user_id INT UNSIGNED NOT NULL,
  level_id INT UNSIGNED NOT NULL,
  best_score INT UNSIGNED NOT NULL,
  stars TINYINT UNSIGNED NOT NULL,
  best_seconds DECIMAL(10, 3) NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, level_id),
  KEY ix_level_bests_level (level_id),
  CONSTRAINT fk_level_bests_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_level_bests_level FOREIGN KEY (level_id) REFERENCES levels (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The season competition: each player's best total on each level, from runs started inside the season's window.
-- team_id is the player's club when the points were scored (the team tables use their current club).
CREATE TABLE IF NOT EXISTS season_points (
  season_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  level_id INT UNSIGNED NOT NULL,
  team_id INT UNSIGNED NOT NULL,
  points INT UNSIGNED NOT NULL,
  run_id BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (season_id, user_id, level_id),
  KEY ix_season_points_user (user_id),
  KEY ix_season_points_level (level_id),
  CONSTRAINT fk_season_points_season FOREIGN KEY (season_id) REFERENCES seasons (id) ON DELETE CASCADE,
  CONSTRAINT fk_season_points_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_season_points_level FOREIGN KEY (level_id) REFERENCES levels (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
