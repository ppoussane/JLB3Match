-- Jaddeh: challenges pay no coins any more. A win counts towards the winner's total of challenges won, which their
-- badges come from, a few a day at most: `counted` replaces `prize` (a win that paid a prize counts).
-- race_wallet_log.kind keeps 'challenge_prize' for prizes paid before this.
ALTER TABLE race_challenges ADD COLUMN counted TINYINT(1) NOT NULL DEFAULT 0 AFTER winner_id;
UPDATE race_challenges SET counted = 1 WHERE prize > 0;
ALTER TABLE race_challenges
  DROP INDEX ix_race_challenges_winner,
  DROP COLUMN prize,
  ADD KEY ix_race_challenges_winner (winner_id, counted, finished_at);
