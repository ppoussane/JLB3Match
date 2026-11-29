// The Road Atlas part of the game server's API, shared by the game and the server (server/src/routes/race.ts).
// Accounts belong to the whole platform: POST /api/auth/register, /api/auth/login and /api/auth/logout
// (see games/match3/src/content/types.ts), so one account works in every game.
//
// GET  /api/race/save                           -> RaceSaveResponse
// PUT  /api/race/save            RaceSavePut     -> RaceSaveResponse   (409 save_conflict: RaceSaveConflict)
// POST /api/race/runs            RaceRunStart    -> RaceRunStarted
// POST /api/race/runs/:id/finish RaceRunFinish   -> RaceRunResult      (422 implausible_run)
// GET  /api/race/leaderboard/:levelId?limit=50   -> RaceBoard
//
// Signed-in requests send `Authorization: Bearer <token>`. Errors are JSON { error, message }.

import type { UpgradeId } from '../game/car/upgrades';

/** A player's progress as the server keeps it: the device save without device settings (sound). */
export interface RaceProgress {
  /** Coins kept between runs. */
  bank: number;
  /** The car class id being driven. */
  selected: string;
  owned: string[];
  /** Upgrade levels per car class id. */
  upgrades: Record<string, Partial<Record<UpgradeId, number>>>;
  /** The level being played. */
  level: string;
  /** Unlocked level ids. */
  levels: string[];
  /** Best distance per level id, in meters. */
  levelBest: Record<string, number>;
}

export interface RaceSaveResponse {
  /** null: nothing saved yet. */
  progress: RaceProgress | null;
  /** Goes up by one with every save; 0 while nothing is saved. */
  revision: number;
  updatedAt: string | null;
}

export interface RaceSavePut {
  progress: RaceProgress;
  /** The revision this progress was based on (0: none). If the server has another one, a different device saved first. */
  revision: number;
}

/** The 409 save_conflict body: the server's copy, to merge with and send again. */
export interface RaceSaveConflict {
  error: 'save_conflict';
  message: string;
  progress: RaceProgress | null;
  revision: number;
}

export type RaceEndReason = 'fuel' | 'wreck' | 'flip';

export interface RaceRunStart {
  levelId: string;
  carId: string;
}

export interface RaceRunStarted {
  runId: number;
}

export interface RaceRunFinish {
  /** Meters from the start line. */
  distance: number;
  coins: number;
  reason: RaceEndReason;
}

export interface RaceRunResult {
  /** The player's best on this level after this run, in meters. */
  best: number;
  newBest: boolean;
  /** Place on the level's leaderboard (players with the same distance share it); null without a distance yet. */
  rank: number | null;
}

export interface RaceBoardRow {
  rank: number;
  userId: number;
  username: string;
  distance: number;
  carId: string;
}

export interface RaceBoard {
  levelId: string;
  rows: RaceBoardRow[];
  /** The signed-in player's row, also when it is below the listed rows; null before their first counted run. */
  me: RaceBoardRow | null;
}
