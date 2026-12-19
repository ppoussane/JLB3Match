-- Jaddeh's alerts by web push (push.ts): the browsers where players turned them on, and which notifications have
-- been considered for sending. Notifications made before this count as considered, so none of them arrives late.
-- Challenges are now ended by the server once a minute too, so the due index.
ALTER TABLE notifications
  ADD COLUMN pushed_at DATETIME(3) NULL,
  ADD KEY ix_notifications_push (pushed_at);

UPDATE notifications SET pushed_at = created_at WHERE pushed_at IS NULL;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  game ENUM('tarkib', 'jaddeh') NOT NULL,
  -- The browser's address at its push service (Google's, Mozilla's, Apple's or Microsoft's), and its keys.
  endpoint VARCHAR(1000) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  p256dh VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  auth VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lang ENUM('en', 'fa') NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY ux_push_subscriptions_endpoint (endpoint),
  KEY ix_push_subscriptions_user (user_id, game),
  CONSTRAINT fk_push_subscriptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE race_challenges ADD KEY ix_race_challenges_due (status, ends_at);
