-- The game each account was made in, for the admin panel's players list. Since 2026-12-11 the games say which one
-- they are when a player signs up (servers fall back on the page the request came from). Older accounts get the game
-- they played first: their first Tarkib run against their first Jaddeh run, or the only one they played; with
-- neither, Tarkib for an account with a club (Tarkib's sign-up asks for one) and Jaddeh for one without.
ALTER TABLE users ADD COLUMN signup_game ENUM('tarkib', 'jaddeh') NULL AFTER team_id;

UPDATE users u
   SET u.signup_game = CASE
     WHEN EXISTS (SELECT 1 FROM runs r WHERE r.user_id = u.id) AND EXISTS (SELECT 1 FROM race_runs rr WHERE rr.user_id = u.id)
       THEN IF((SELECT MIN(r.started_at) FROM runs r WHERE r.user_id = u.id) <= (SELECT MIN(rr.started_at) FROM race_runs rr WHERE rr.user_id = u.id), 'tarkib', 'jaddeh')
     WHEN EXISTS (SELECT 1 FROM runs r WHERE r.user_id = u.id) THEN 'tarkib'
     WHEN EXISTS (SELECT 1 FROM race_runs rr WHERE rr.user_id = u.id) OR EXISTS (SELECT 1 FROM race_saves s WHERE s.user_id = u.id) THEN 'jaddeh'
     WHEN u.team_id IS NOT NULL THEN 'tarkib'
     ELSE 'jaddeh'
   END
 WHERE u.signup_game IS NULL;
