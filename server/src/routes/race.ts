/**
 * Road Atlas's API (/api/race): cloud saves, runs and leaderboards (see the contract in @race/net/types).
 * Accounts are the platform's (routes/public.ts), so a Matchday account works here too.
 */
import { Router } from 'express';
import { isUserLevelId, userLevelNumber } from '@race/game/userLevels';
import { cleanProgress, MAX_DISTANCE } from '@race/net/progress';
import type { RaceEndReason, RacePerks, RaceRunResult, RaceRunStarted, RaceSaveResponse } from '@race/net/types';
import type { Deps } from '../app';
import { findAdminSession, userAuth } from '../auth';
import { boardWithWins, challengeRun, challengeWins, inChallenge } from '../challenges';
import type { Queryable } from '../db';
import { HttpError, conflict, invalid, isDuplicateKey } from '../errors';
import { ADMIN_COOKIE, readCookie } from '../gate';
import { parseLimit } from '../leaderboard';
import { json } from '../model';
import { bestPassed } from '../notifications';
import { ADMIN_TEST_COINS, maxRunDistance, raceBoard, raceCar, raceLevel, raceRank } from '../race';
import { RateLimiter, rateLimit } from '../ratelimit';
import { canDrive, findLevel } from '../userlevels';
import { int, obj, routeId, str } from '../validate';
import { raceChallengeRoutes } from './race-challenges';
import { raceCreatorRoutes, raceLevelRoutes } from './race-levels';
import { raceNotificationRoutes } from './race-notifications';
import { racePushRoutes } from './race-push';
import { raceReportRoutes } from './race-reports';
import { raceStoreRoutes } from './race-store';

export const raceLimits = {
  saves: new RateLimiter(60, 60 * 1000),
  runs: new RateLimiter(120, 60 * 1000),
};

/** Runs nobody finished are deleted after this long (see index.ts). */
export const STALE_RUN_MS = 2 * 24 * 3600 * 1000;

/** quit: Save and quit in the pause menu (the run counts as far as it got). */
const REASONS: readonly RaceEndReason[] = ['fuel', 'wreck', 'flip', 'quit'];

interface SaveRow {
  progress: unknown;
  revision: number;
  updated_at: Date;
}

interface RunRow {
  id: number;
  user_id: number;
  level_id: string;
  car_id: string;
  started_at: Date;
  status: 'started' | 'finished' | 'rejected';
}

const saveResponse = (row: SaveRow | undefined): RaceSaveResponse =>
  row
    ? { progress: cleanProgress(json(row.progress)), revision: Number(row.revision), updatedAt: new Date(row.updated_at).toISOString() }
    : { progress: null, revision: 0, updatedAt: null };

const readSave = (q: Queryable, userId: number, lock = false): Promise<SaveRow | undefined> =>
  q.one<SaveRow>(`SELECT progress, revision, updated_at FROM race_saves WHERE user_id = ?${lock ? ' FOR UPDATE' : ''}`, [userId]);

/** Thrown inside the save transaction when another device saved first. */
class SaveConflict extends Error {}

export function raceRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const onSeenError = (e: unknown) => log.error('last_seen_at update failed', e);
  const signedIn = userAuth(db, true, now, onSeenError);
  const maybeSignedIn = userAuth(db, false, now, onSeenError);
  const byUser = (prefix: string) => (req: { user?: { id: number }; ip?: string }) => `race-${prefix}:${req.user?.id ?? req.ip}`;

  // Testing extras: an admin signed in to the admin panel (its HttpOnly cookie, gate.ts) gets plenty of coins.
  r.get('/perks', async (req, res) => {
    const token = readCookie(req.headers.cookie, ADMIN_COOKIE);
    const admin = token ? await findAdminSession(db, token, now()) : undefined;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ testCoins: admin ? ADMIN_TEST_COINS : 0 } satisfies RacePerks);
  });

  r.use('/levels', raceLevelRoutes(deps));
  r.use('/creators', raceCreatorRoutes(deps));
  r.use('/challenges', raceChallengeRoutes(deps));
  r.use('/notifications', raceNotificationRoutes(deps));
  r.use('/push', racePushRoutes(deps));
  r.use('/reports', raceReportRoutes(deps));
  r.use(raceStoreRoutes(deps));

  r.get('/save', signedIn, async (req, res) => {
    res.json(saveResponse(await readSave(db, req.user!.id)));
  });

  r.put('/save', signedIn, rateLimit(raceLimits.saves, byUser('save')), async (req, res) => {
    const u = req.user!;
    const body = obj(req.body);
    const revision = int(body.revision, 'revision', 0, 2 ** 31 - 1);
    obj(body.progress, 'progress');
    const progress = cleanProgress(body.progress);
    const t = now();
    try {
      const saved = await db.tx(async (q) => {
        const row = await readSave(q, u.id, true);
        const current = row ? Number(row.revision) : 0;
        if (current !== revision) throw new SaveConflict();
        if (row) {
          await q.run('UPDATE race_saves SET progress = ?, revision = ?, updated_at = ? WHERE user_id = ?', [JSON.stringify(progress), current + 1, t, u.id]);
        } else {
          await q.run('INSERT INTO race_saves (user_id, progress, revision, updated_at) VALUES (?, ?, ?, ?)', [u.id, JSON.stringify(progress), 1, t]);
        }
        return { progress, revision: current + 1, updatedAt: t.toISOString() } satisfies RaceSaveResponse;
      });
      res.json(saved);
    } catch (e) {
      // Two first saves at once: the second insert finds the row the first one made.
      if (!(e instanceof SaveConflict) && !isDuplicateKey(e)) throw e;
      const theirs = saveResponse(await readSave(db, u.id));
      throw conflict('save_conflict', 'Your progress was saved from another device first.', { progress: theirs.progress, revision: theirs.revision });
    }
  });

  r.post('/runs', signedIn, rateLimit(raceLimits.runs, byUser('runs')), async (req, res) => {
    const u = req.user!;
    const body = obj(req.body);
    const levelId = str(body.levelId, 'levelId', { min: 1, max: 40 });
    const carId = str(body.carId, 'carId', { min: 1, max: 40 });
    const car = raceCar(carId);
    if (isUserLevelId(levelId)) {
      // A player's level: its creator and the players who bought it may drive it, and whoever is taking on a challenge there.
      const level = await findLevel(db, userLevelNumber(levelId)!, u.id);
      const open = !!level && level.status !== 'removed' && !level.creator_banned;
      if (!open || !(canDrive(level, u.id) || (await inChallenge(db, u.id, levelId, now())))) throw new HttpError(404, 'level_not_found', "That level isn't available.");
      if (car) await db.run('UPDATE race_levels SET plays = plays + 1 WHERE id = ?', [level.id]);
    } else if (!raceLevel(levelId)) {
      throw new HttpError(404, 'level_not_found', "That level isn't available.");
    }
    if (!car) throw invalid('Pick one of the cars in the game.');
    const { insertId } = await db.run("INSERT INTO race_runs (user_id, level_id, car_id, started_at, status) VALUES (?, ?, ?, ?, 'started')", [
      u.id,
      levelId,
      car.cls.id,
      now(),
    ]);
    const out: RaceRunStarted = { runId: insertId };
    res.status(201).json(out);
  });

  r.post('/runs/:id/finish', signedIn, rateLimit(raceLimits.runs, byUser('runs')), async (req, res) => {
    const u = req.user!;
    const runId = routeId(req.params.id);
    if (!runId) throw new HttpError(404, 'run_not_found', 'Run not found.');
    const body = obj(req.body);
    const distance = int(body.distance, 'distance', 0, MAX_DISTANCE);
    const coins = int(body.coins, 'coins', 0, 10_000_000);
    const reason = body.reason as RaceEndReason;
    if (!REASONS.includes(reason)) throw invalid(`reason must be one of: ${REASONS.join(', ')}.`);

    const run = await db.one<RunRow>('SELECT id, user_id, level_id, car_id, started_at, status FROM race_runs WHERE id = ?', [runId]);
    if (!run || run.user_id !== u.id) throw new HttpError(404, 'run_not_found', 'Run not found.');
    if (run.status !== 'started') throw new HttpError(409, 'run_finished', 'This run has already been sent.');

    const t = now();
    const seconds = (t.getTime() - new Date(run.started_at).getTime()) / 1000;
    if (distance > maxRunDistance(run.car_id, seconds)) {
      await db.run("UPDATE race_runs SET status = 'rejected', finished_at = ?, distance = ?, coins = ?, reason = ? WHERE id = ? AND status = 'started'", [
        t,
        distance,
        coins,
        reason,
        runId,
      ]);
      throw new HttpError(422, 'implausible_run', "That distance isn't possible in the time the run took, so it can't be counted.");
    }

    const { result, before, beaten } = await db.tx(async (q): Promise<{ result: RaceRunResult; before: number; beaten: number[] }> => {
      const done = await q.run("UPDATE race_runs SET status = 'finished', finished_at = ?, distance = ?, coins = ?, reason = ? WHERE id = ? AND status = 'started'", [
        t,
        distance,
        coins,
        reason,
        runId,
      ]);
      if (done.affectedRows !== 1) throw new HttpError(409, 'run_finished', 'This run has already been sent.');
      const prev = await q.one<{ distance: number }>('SELECT distance FROM race_bests WHERE user_id = ? AND level_id = ? FOR UPDATE', [u.id, run.level_id]);
      const before = prev ? Number(prev.distance) : 0;
      const newBest = distance > before;
      if (newBest && prev) {
        await q.run('UPDATE race_bests SET distance = ?, car_id = ?, run_id = ?, updated_at = ? WHERE user_id = ? AND level_id = ?', [
          distance,
          run.car_id,
          runId,
          t,
          u.id,
          run.level_id,
        ]);
      } else if (newBest) {
        await q.run('INSERT INTO race_bests (user_id, level_id, distance, car_id, run_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
          u.id,
          run.level_id,
          distance,
          run.car_id,
          runId,
          t,
        ]);
      }
      const best = Math.max(before, distance);
      const rank = best > 0 ? await raceRank(q, run.level_id, best) : null;
      // Challenges the player is taking on here: this run may beat one.
      const won = await challengeRun(q, u.id, run.level_id, distance, new Date(run.started_at), t);
      const result: RaceRunResult = { best, newBest, rank, ...(won.wins.length > 0 ? { challenges: won.wins, wins: await challengeWins(q, u.id) } : {}) };
      return { result, before, beaten: won.beaten };
    });
    // The players a new best went past hear about it (those who lost a challenge to it heard already).
    if (result.newBest) {
      await bestPassed(db, u.id, run.level_id, before, distance, beaten, t).catch((e: unknown) => log.error('Road Atlas record notifications failed', e));
    }
    res.json(result);
  });

  r.get('/leaderboard/:levelId', maybeSignedIn, async (req, res) => {
    const levelId = String(req.params.levelId);
    if (isUserLevelId(levelId)) {
      const level = await findLevel(db, userLevelNumber(levelId)!, null);
      if (!level || level.status === 'removed' || level.creator_banned) throw new HttpError(404, 'level_not_found', 'Level not found.');
    } else if (!raceLevel(levelId)) {
      throw new HttpError(404, 'level_not_found', 'Level not found.');
    }
    res.json(await boardWithWins(db, await raceBoard(db, levelId, parseLimit(req.query.limit), req.user?.id ?? null)));
  });

  return r;
}
