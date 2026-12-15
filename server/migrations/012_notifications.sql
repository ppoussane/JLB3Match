-- Notifications (2026-12-15): what happened that a player should hear about, for the bell in Jaddeh. Challenges sent to
-- them and how the ones they sent or took on went, and players who went past their best on a level (see
-- RaceNotificationKind in games/race/src/net/types.ts). Kept for 30 days (index.ts).
CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  game ENUM('tarkib', 'jaddeh') NOT NULL,
  kind ENUM(
    'challenge_received',
    'challenge_accepted',
    'challenge_declined',
    'challenge_expired',
    'challenge_beaten',
    'challenge_held',
    'challenge_missed',
    'record_beaten'
  ) NOT NULL,
  -- The other player.
  actor_id INT UNSIGNED NULL,
  level_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  challenge_id INT UNSIGNED NULL,
  -- Meters: the player's own distance and the other player's, as each kind uses them.
  mine INT UNSIGNED NULL,
  theirs INT UNSIGNED NULL,
  -- challenge_held: the win counts; record_beaten: it was the level's record.
  flag TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  read_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_notifications_user (user_id, game, read_at),
  KEY ix_notifications_created (created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
