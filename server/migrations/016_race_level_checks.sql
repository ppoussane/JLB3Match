-- Players' levels are checked before other players see them, and players can report one with something inappropriate
-- about it (2026-12-24: Cafe Bazaar and Myket ask for both). A new level waits (pending) until an admin approves it
-- (approved_at), or refuses it (hidden, with admin_hidden_at and without approved_at). Those there already stay as they are.
ALTER TABLE race_levels
  MODIFY status ENUM('published', 'hidden', 'removed', 'pending') NOT NULL DEFAULT 'pending',
  ADD COLUMN approved_at DATETIME(3) NULL AFTER status;

UPDATE race_levels SET approved_at = created_at;

CREATE TABLE IF NOT EXISTS race_level_reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  level_id INT UNSIGNED NOT NULL,
  -- Who reported it (NULL: a guest, or an account deleted since).
  user_id INT UNSIGNED NULL,
  -- What's inappropriate: the level's name, its maker's name, or what the message says.
  reason ENUM('name', 'maker', 'other') NOT NULL,
  message VARCHAR(300) NOT NULL DEFAULT '',
  -- The language the player's game was in.
  lang ENUM('en', 'fa') NOT NULL,
  created_at DATETIME(3) NOT NULL,
  -- When an admin dealt with it: kept the level as it is, renamed it, unpublished it or removed it.
  closed_at DATETIME(3) NULL,
  closed_by INT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY ix_race_level_reports_open (closed_at, id),
  KEY ix_race_level_reports_level (level_id, id),
  CONSTRAINT fk_race_level_reports_level FOREIGN KEY (level_id) REFERENCES race_levels (id) ON DELETE CASCADE,
  CONSTRAINT fk_race_level_reports_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_race_level_reports_admin FOREIGN KEY (closed_by) REFERENCES admins (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE notifications
  MODIFY kind ENUM(
    'challenge_received',
    'challenge_accepted',
    'challenge_declined',
    'challenge_expired',
    'challenge_beaten',
    'challenge_held',
    'challenge_missed',
    'record_beaten',
    'report_answered',
    'level_approved',
    'level_refused'
  ) NOT NULL;
