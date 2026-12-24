/**
 * Road Atlas's API (/api/race): cloud saves, runs and leaderboards (see the contract in @race/net/types).
 * Accounts are the platform's (routes/public.ts), so a Matchday account works here too. The coins are the server's: a
 * save brings runs to count and purchases to charge (race-coins.ts).
 */
import { Router } from 'express';
import { isUserLevelId, userLevelNumber } from '@race/game/userLevels';
import { cleanProgress, freshProgress, MAX_DISTANCE } from '@race/net/progress';
import type { RacePerks, RaceRunStarted, RaceSaveResponse, RaceSaveResult } from '@race/net/types';
import type { Deps } from '../app';
import { findAdminSession, userAuth } from '../auth';
import { boardWithWins, inChallenge } from '../challenges';
import type { Queryable } from '../db';
import { HttpError, conflict, invalid, isDuplicateKey } from '../errors';
import { ADMIN_COOKIE, readCookie } from '../gate';
import { parseLimit } from '../leaderboard';
import { json } from '../model';
import { bestPassed } from '../notifications';
import { ADMIN_TEST_COINS, maxRunDistance, raceBoard, raceCar, raceLevel } from '../race';
import {
  chargeSave,
  claimsSoFar,
  countClaims,
  countOldSave,
  creditFor,
  findRun,
  finishedResult,
  finishRun,
  guestHash,
  parseCarried,
  parseClaims,
  REASONS,
  rejectRun,
  runBelongs,
  runSeconds,
  type Counted,
  type FinishedRun,
  type RunFinish,
} from '../race-coins';
import { RateLimiter, rateLimit } from '../ratelimit';
import { canDrive, findLevel } from '../userlevels';
import { int, obj, oneOf, routeId, str } from '../validate';
import { topUp } from '../wallet';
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
/** Guests' runs nobody has brought into an account are deleted after this long. Brought in later, they count as runs played offline. */
export const GUEST_RUN_MS = 90 * 24 * 3600 * 1000;

interface SaveRow {
  progress: unknown;
  revision: number;
  updated_at: Date;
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

  /** The players a new best went past hear about it (those who lost a challenge to it heard already). */
  const tellPassed = async (userId: number, { result, levelId, before, distance, beaten }: FinishedRun, t: Date): Promise<void> => {
    if (!result.newBest) return;
    await bestPassed(db, userId, levelId, before, distance, beaten, t).catch((e: unknown) => log.error('Road Atlas record notifications failed', e));
  };

  // Testing extras: an admin signed in to the admin panel (its HttpOnly cookie, gate.ts) gets plenty of coins, on the
  // account they play with if they're signed in to the game too.
  r.get('/perks', maybeSignedIn, async (req, res) => {
    const token = readCookie(req.headers.cookie, ADMIN_COOKIE);
    const admin = token ? await findAdminSession(db, token, now()) : undefined;
    const out: RacePerks = { testCoins: admin ? ADMIN_TEST_COINS : 0 };
    const user = req.user;
    if (admin && user) out.save = await db.tx((q) => topUp(q, user.id, ADMIN_TEST_COINS, `admin:${admin.id}`, now()));
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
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

  // The save's own coin number is ignored: the server counts the runs it brings, and charges what it bought.
  r.put('/save', signedIn, rateLimit(raceLimits.saves, byUser('save')), async (req, res) => {
    const u = req.user!;
    const body = obj(req.body);
    const revision = int(body.revision, 'revision', 0, 2 ** 31 - 1);
    obj(body.progress, 'progress');
    const incoming = cleanProgress(body.progress);
    // (Games from before this say nothing about their runs.)
    const sendsRuns = body.runs !== undefined;
    const runs = parseClaims(body.runs);
    const carried = parseCarried(body.carried);
    const t = now();
    try {
      const { saved, finished } = await db.tx(async (q): Promise<{ saved: RaceSaveResult; finished: FinishedRun[] }> => {
        const row = await readSave(q, u.id, true);
        const current = row ? Number(row.revision) : 0;
        if (current !== revision) throw new SaveConflict();
        const stored = row ? cleanProgress(json(row.progress)) : freshProgress();
        const counted: Counted = sendsRuns
          ? await countClaims(q, u.id, stored.bank, runs, carried, t)
          : { bank: await countOldSave(q, u.id, stored, incoming, current + 1, t), settled: [], waiting: [], finished: [] };
        const { progress, refused } = await chargeSave(q, u.id, stored, incoming, counted.bank, t);
        if (row) {
          await q.run('UPDATE race_saves SET progress = ?, revision = ?, updated_at = ? WHERE user_id = ?', [JSON.stringify(progress), current + 1, t, u.id]);
        } else {
          await q.run('INSERT INTO race_saves (user_id, progress, revision, updated_at) VALUES (?, ?, ?, ?)', [u.id, JSON.stringify(progress), 1, t]);
        }
        const { settled, waiting, finished } = counted;
        return { saved: { progress, revision: current + 1, updatedAt: t.toISOString(), settled, waiting, refused }, finished };
      });
      for (const run of finished) await tellPassed(u.id, run, t);
      res.json(saved);
    } catch (e) {
      // Two first saves at once: the second insert finds the row the first one made.
      if (!(e instanceof SaveConflict) && !isDuplicateKey(e)) throw e;
      const theirs = saveResponse(await readSave(db, u.id));
      const counted = await claimsSoFar(
        db,
        u.id,
        [...runs, ...carried].map((c) => c.key),
      );
      throw conflict('save_conflict', 'Your progress was saved from another device first.', { progress: theirs.progress, revision: theirs.revision, ...counted });
    }
  });

  // A guest's run is opened with the guest's id (RaceRunStart.guestKey), so its coins can join an account later.
  r.post('/runs', maybeSignedIn, rateLimit(raceLimits.runs, byUser('runs')), async (req, res) => {
    const u = req.user;
    const body = obj(req.body);
    if (!u && body.guestKey === undefined) throw new HttpError(401, 'unauthorized', 'Sign in first.');
    const guest = u ? null : guestHash(body.guestKey);
    const levelId = str(body.levelId, 'levelId', { min: 1, max: 40 });
    const carId = str(body.carId, 'carId', { min: 1, max: 40 });
    const car = raceCar(carId);
    if (isUserLevelId(levelId)) {
      // A player's level: its creator and the players who bought it may drive it, and whoever is taking on a challenge there.
      const level = u ? await findLevel(db, userLevelNumber(levelId)!, u.id) : undefined;
      const open = !!level && level.status !== 'removed' && !level.creator_banned;
      if (!u || !open || !(canDrive(level, u.id) || (await inChallenge(db, u.id, levelId, now())))) throw new HttpError(404, 'level_not_found', "That level isn't available.");
      if (car) await db.run('UPDATE race_levels SET plays = plays + 1 WHERE id = ?', [level.id]);
    } else if (!raceLevel(levelId)) {
      throw new HttpError(404, 'level_not_found', "That level isn't available.");
    }
    if (!car) throw invalid('Pick one of the cars in the game.');
    const { insertId } = await db.run("INSERT INTO race_runs (user_id, guest_hash, level_id, car_id, started_at, status) VALUES (?, ?, ?, ?, ?, 'started')", [
      u?.id ?? null,
      guest,
      levelId,
      car.cls.id,
      now(),
    ]);
    const out: RaceRunStarted = { runId: insertId };
    res.status(201).json(out);
  });

  // Records the run, and the player's best and challenges. Its coins count when a save brings the run (race-coins.ts), so
  // this can be sent again, and a save may finish the run first.
  r.post('/runs/:id/finish', maybeSignedIn, rateLimit(raceLimits.runs, byUser('runs')), async (req, res) => {
    const userId = req.user?.id ?? null;
    const runId = routeId(req.params.id);
    if (!runId) throw new HttpError(404, 'run_not_found', 'Run not found.');
    const body = obj(req.body);
    if (userId === null && body.guestKey === undefined) throw new HttpError(401, 'unauthorized', 'Sign in first.');
    const guest = body.guestKey === undefined ? null : guestHash(body.guestKey);
    // Games that send no claims with their saves (countOldSave) send the coins picked up and the bonuses together.
    const old = body.bonus === undefined;
    const f: RunFinish = {
      distance: int(body.distance, 'distance', 0, MAX_DISTANCE),
      coins: int(body.coins, 'coins', 0, 10_000_000),
      bonus: old ? 0 : int(body.bonus, 'bonus', 0, 10_000_000),
      reason: oneOf(body.reason, 'reason', REASONS),
    };

    const run = await findRun(db, runId);
    if (!run || !runBelongs(run, userId, guest)) throw new HttpError(404, 'run_not_found', 'Run not found.');
    if (run.status === 'finished' && Number(run.distance) === f.distance) return void res.json(await finishedResult(db, run));
    if (run.status !== 'started') throw new HttpError(409, 'run_finished', 'This run has already been sent.');

    const t = now();
    const seconds = runSeconds(run, t);
    if (f.distance > maxRunDistance(run.car_id, seconds)) {
      await rejectRun(db, run, f, t);
      throw new HttpError(422, 'implausible_run', "That distance isn't possible in the time the run took, so it can't be counted.");
    }
    const credit = old && run.user_id !== null ? await creditFor(db, run, f, seconds) : null;
    const done = await db.tx((q) => finishRun(q, run, f, t, credit));
    if (run.user_id !== null) await tellPassed(run.user_id, done, t);
    res.json(done.result);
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
