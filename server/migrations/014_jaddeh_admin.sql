-- Jaddeh's own pages in the admin panel (2026-12-23): players an admin has stopped from making levels, players' levels
-- an admin renamed or unpublished (their makers can't undo either), and the bugs players report, with the admin's
-- answer, which reaches the player as a notification (report_answered).
ALTER TABLE users ADD COLUMN levels_banned_at DATETIME(3) NULL AFTER banned;

ALTER TABLE race_levels
  ADD COLUMN admin_named_at DATETIME(3) NULL AFTER name,
  ADD COLUMN admin_hidden_at DATETIME(3) NULL AFTER status;

CREATE TABLE IF NOT EXISTS race_reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  -- What it's about, if anything: one of the game's levels or a player's ("u12"), and a vehicle.
  level_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  car_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  message VARCHAR(1000) NOT NULL,
  -- The language the player's game was in: the one to answer in.
  lang ENUM('en', 'fa') NOT NULL,
  -- The browser or app it came from (its User-Agent).
  device VARCHAR(300) NOT NULL DEFAULT '',
  -- closed: put away without an answer.
  status ENUM('open', 'answered', 'closed') NOT NULL DEFAULT 'open',
  answer VARCHAR(1000) NULL,
  answered_at DATETIME(3) NULL,
  answered_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_race_reports_status (status, id),
  KEY ix_race_reports_user (user_id, id),
  KEY ix_race_reports_level (level_id, id),
  CONSTRAINT fk_race_reports_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_race_reports_admin FOREIGN KEY (answered_by) REFERENCES admins (id) ON DELETE SET NULL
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
    'report_answered'
  ) NOT NULL,
  ADD COLUMN report_id INT UNSIGNED NULL AFTER challenge_id,
  ADD CONSTRAINT fk_notifications_report FOREIGN KEY (report_id) REFERENCES race_reports (id) ON DELETE CASCADE;
