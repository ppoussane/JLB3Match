import { Match3, type SpeedReward, UNUSED_MOVE_POINTS, speedRewards, starsFor } from './match3';
import type { HistoryEntry, LevelDef, SpeedTimes } from './types';

/**
 * Plays a run again from its seed and the player's actions. The game server uses this to check a score:
 * the same seed and actions always give the same board and points.
 * `ok` is false when an action could not be played (the history doesn't belong to this board).
 */
export function replay(level: LevelDef, seed: number, history: readonly HistoryEntry[]): { game: Match3; ok: boolean } {
  const game = new Match3(level, seed);
  for (const h of history) {
    if (game.isComplete()) return { game, ok: false }; // nothing can happen after the final whistle
    let valid = true;
    switch (h.type) {
      case 'swap':
        valid = game.trySwap(h.a, h.b).valid;
        break;
      case 'force':
        valid = game.forceSwap(h.a, h.b).valid;
        break;
      case 'smash':
        valid = game.smash(h.a).valid;
        break;
      case 'extraMoves':
        if (!Number.isInteger(h.count) || h.count < 1 || h.count > 50) return { game, ok: false };
        game.addMoves(h.count);
        break;
      default:
        return { game, ok: false };
    }
    if (!valid) return { game, ok: false };
  }
  return { game, ok: true };
}

export interface RunScore {
  won: boolean;
  /** Points from matches, blasts, footballs and obstacles. */
  points: number;
  /** The level's own moves left unused, and the points they earn. */
  movesLeft: number;
  movesBonus: number;
  /** Speed rewards earned, in order. A slower win earns none. */
  speed: SpeedReward[];
  /** Everything added up; 0 for a lost level. */
  total: number;
  /** 1 to 3 for a win, 0 for a loss. */
  stars: number;
}

/** The final score of a finished run, as the results screen and the server both count it. */
export function scoreRun(game: Match3, seconds: number, times: SpeedTimes): RunScore {
  if (!game.isComplete()) return { won: false, points: game.score, movesLeft: 0, movesBonus: 0, speed: [], total: 0, stars: 0 };
  const movesLeft = game.unusedMoves();
  const movesBonus = movesLeft * UNUSED_MOVE_POINTS;
  const earned = game.score + movesBonus;
  const speed = speedRewards(earned, seconds, times);
  const total = earned + speed.reduce((sum, s) => sum + s.bonus, 0);
  return { won: true, points: game.score, movesLeft, movesBonus, speed, total, stars: starsFor(game.level, total) };
}
