/**
 * Run verification: the server replays the player's actions from the run's seed on the level as it was
 * when the run started, and scores it itself. Pure functions; the routes do the database work.
 */
import { type RunScore, replay, scoreRun } from '@game/core/replay';
import type { HistoryEntry, LevelDef, SpeedTimes } from '@game/core/types';

/** Fastest believable thinking time per swap. */
export const MIN_SECONDS_PER_SWAP = 0.2;
/** Clock slack allowed over the wall-clock time since the run started. */
export const CLOCK_SLACK_SECONDS = 10;

export const countSwaps = (history: readonly HistoryEntry[]): number => history.filter((h) => h.type === 'swap' || h.type === 'force').length;

/**
 * The player's clock, if it is believable: at least MIN_SECONDS_PER_SWAP per swap and no more than the
 * wall-clock time since the run started (plus some slack). Otherwise the wall-clock time is used.
 */
export function plausibleSeconds(claimed: number, swaps: number, wallSeconds: number): number {
  const wall = Math.max(0, wallSeconds);
  const ok = Number.isFinite(claimed) && claimed >= MIN_SECONDS_PER_SWAP * swaps && claimed <= wall + CLOCK_SLACK_SECONDS;
  return roundMs(ok ? claimed : wall);
}

export const roundMs = (s: number): number => Math.round(s * 1000) / 1000;

export type Verdict =
  | { ok: true; won: boolean; score: RunScore; seconds: number }
  | { ok: false; reason: 'replay_mismatch' };

/** Replays and scores a finished run. */
export function verifyRun(args: {
  level: LevelDef;
  seed: number;
  history: readonly HistoryEntry[];
  claimedSeconds: number;
  wallSeconds: number;
  times: SpeedTimes;
}): Verdict {
  const { game, ok } = replay(args.level, args.seed, args.history);
  if (!ok) return { ok: false, reason: 'replay_mismatch' };
  const seconds = plausibleSeconds(args.claimedSeconds, countSwaps(args.history), args.wallSeconds);
  const score = scoreRun(game, seconds, args.times);
  return { ok: true, won: score.won, score, seconds };
}

export interface Best {
  bestScore: number;
  stars: number;
  bestSeconds: number | null;
}

/** A player's best on a level after a win. `newBest` when the total beats the old best (or it is the first win). */
export function mergeBest(prev: Best | null, win: { total: number; stars: number; seconds: number }): { best: Best; newBest: boolean } {
  if (!prev) return { best: { bestScore: win.total, stars: win.stars, bestSeconds: win.seconds }, newBest: true };
  return {
    best: {
      bestScore: Math.max(prev.bestScore, win.total),
      stars: Math.max(prev.stars, win.stars),
      bestSeconds: prev.bestSeconds === null ? win.seconds : Math.min(prev.bestSeconds, win.seconds),
    },
    newBest: win.total > prev.bestScore,
  };
}

/** Is `at` inside a competition window? A missing start or end means no limit on that side; the end is exclusive. */
export function inWindow(at: Date, start: Date | null, end: Date | null): boolean {
  const t = at.getTime();
  return (!start || t >= start.getTime()) && (!end || t < end.getTime());
}
