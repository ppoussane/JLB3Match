-- Each season's pitch colour: the grass under the pieces in its levels.
ALTER TABLE seasons ADD COLUMN pitch CHAR(7) NOT NULL DEFAULT '#2f9f4d' AFTER stadium_ids;

-- Seasons made before this get a different green each (PITCH_COLORS in games/match3/src/content/types.ts).
UPDATE seasons SET pitch = ELT(MOD(id - 1, 6) + 1, '#2f9f4d', '#289562', '#4a9537', '#26783a', '#40a547', '#258367') WHERE id > 0;

-- Built-in content added after a database was first filled, such as a new season: each is added once,
-- by name (see src/seed.ts).
CREATE TABLE IF NOT EXISTS builtin_updates (
  name VARCHAR(64) NOT NULL,
  applied_at DATETIME(3) NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
