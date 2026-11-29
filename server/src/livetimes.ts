/**
 * Speed times from real players. Once a level has enough verified wins on its current version, the game
 * measures everyone against those instead of the level's own estimate.
 */
import type { SpeedTimes } from '@game/core/types';
import type { Queryable } from './db';

/** Verified wins on the current version before live times replace the estimate. */
export const MIN_WINS = 20;

export interface LiveStat {
  levelId: number;
  /** Verified wins on the level's current version. */
  wins: number;
  mean: number;
  fastest: number;
  /** The 10th percentile winning time. */
  p10: number;
}

/** Index of the p-th percentile in a sorted list of n (same rule as the simulator's percentile()). */
export const percentileIndex = (n: number, p: number): number => Math.min(n - 1, Math.floor(n * p));

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** average = mean, top10 = 10th percentile, record = fastest; kept in that order. */
export function liveTimes(s: Pick<LiveStat, 'mean' | 'fastest' | 'p10'>): SpeedTimes {
  const average = round1(s.mean);
  const top10 = Math.min(round1(s.p10), average);
  const record = Math.min(s.fastest, top10);
  return { average, top10, record };
}

/** The same numbers from raw winning times (what the SQL in loadLiveStats computes). */
export function statFromSeconds(levelId: number, seconds: readonly number[]): LiveStat | null {
  if (seconds.length === 0) return null;
  const sorted = [...seconds].sort((a, b) => a - b);
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return { levelId, wins: sorted.length, mean, fastest: sorted[0], p10: sorted[percentileIndex(sorted.length, 0.1)] };
}

/** The times a level is played against now: live once it has MIN_WINS wins, otherwise its own estimate. */
export function currentTimes(own: SpeedTimes, stat: LiveStat | undefined, minWins = MIN_WINS): SpeedTimes {
  return stat && stat.wins >= minWins ? liveTimes(stat) : own;
}

/**
 * Win statistics on each level's current version (all levels, or one). Window functions give the mean,
 * the fastest and the 10th percentile row in one pass over the wins.
 */
export async function loadLiveStats(q: Queryable, levelId?: number): Promise<Map<number, LiveStat>> {
  const rows = await q.rows<{ level_id: number; n: number; mean: number; fastest: number; p10: number }>(
    `SELECT t.level_id, t.n, t.mean, t.fastest, t.seconds AS p10
       FROM (
         SELECT r.level_id, r.seconds,
                ROW_NUMBER() OVER (PARTITION BY r.level_id ORDER BY r.seconds, r.id) AS rn,
                COUNT(*) OVER (PARTITION BY r.level_id) AS n,
                AVG(r.seconds) OVER (PARTITION BY r.level_id) AS mean,
                MIN(r.seconds) OVER (PARTITION BY r.level_id) AS fastest
           FROM runs r
           JOIN levels l ON l.id = r.level_id AND l.version = r.level_version
          WHERE r.status = 'won' AND r.seconds IS NOT NULL ${levelId ? 'AND r.level_id = ?' : ''}
       ) t
      WHERE t.rn = FLOOR(t.n * 0.1) + 1`,
    levelId ? [levelId] : [],
  );
  const out = new Map<number, LiveStat>();
  for (const r of rows) {
    out.set(Number(r.level_id), { levelId: Number(r.level_id), wins: Number(r.n), mean: Number(r.mean), fastest: Number(r.fastest), p10: Number(r.p10) });
  }
  return out;
}
