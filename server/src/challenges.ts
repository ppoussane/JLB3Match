/**
 * Challenges between Jaddeh players (race_challenges; rules in @race/net/challengeRules). One player dares another to
 * beat their best on a level. Once the other accepts they have a day, and every run of theirs on that level that the
 * server counts goes towards it: the first one past the target wins. If none does in time, the challenger wins.
 * Nothing is paid: a win counts towards the winner's total of challenges won (their badges come from it), a few a day
 * at most.
 *
 * Time is settled when a player's challenges are read (settleChallenges), so no job has to watch the clock.
 */
import { isUserLevelId, userLevelNumber } from '@race/game/userLevels';
import { COUNTED_WINS_PER_DAY } from '@race/net/challengeRules';
import type { RaceBoard, RaceBoardRow, RaceChallenge, RaceChallengeStatus, RaceChallengeWin, RaceLevelInfo } from '@race/net/types';
import type { Db, Queryable } from './db';
import { notify } from './notifications';
import { raceLevel } from './race';
import { findLevel, levelInfo, playerLevels } from './userlevels';

export const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Challenges that ended stay in a player's list this long. */
const KEEP_ENDED_MS = 7 * DAY_MS;

export interface ChallengeRow {
  id: number;
  challenger_id: number;
  challenger_name: string;
  opponent_id: number;
  opponent_name: string;
  level_id: string;
  target: number;
  status: RaceChallengeStatus;
  created_at: Date;
  accepted_at: Date | null;
  ends_at: Date;
  finished_at: Date | null;
  best: number | null;
  winner_id: number | null;
  counted: number;
}

const SELECT = `SELECT c.id, c.challenger_id, a.username AS challenger_name, c.opponent_id, b.username AS opponent_name, c.level_id,
    c.target, c.status, c.created_at, c.accepted_at, c.ends_at, c.finished_at, c.best, c.winner_id, c.counted
  FROM race_challenges c
  JOIN users a ON a.id = c.challenger_id
  JOIN users b ON b.id = c.opponent_id`;

export const findChallenge = (q: Queryable, id: number): Promise<ChallengeRow | undefined> => q.one<ChallengeRow>(`${SELECT} WHERE c.id = ?`, [id]);

/** A player's challenges: those still going, and those that ended in the last week, newest first. */
export const playerChallenges = (q: Queryable, userId: number, now: Date): Promise<ChallengeRow[]> =>
  q.rows<ChallengeRow>(
    `${SELECT}
      WHERE (c.challenger_id = ? OR c.opponent_id = ?) AND (c.status IN ('pending', 'active') OR c.finished_at > ?)
      ORDER BY c.id DESC LIMIT 50`,
    [userId, userId, new Date(now.getTime() - KEEP_ENDED_MS)],
  );

/** All the challenges one player sent or got, or those set on one level, newest first (for the admin panel). */
export const allChallenges = (q: Queryable, by: { userId: number } | { levelId: string }, limit: number): Promise<ChallengeRow[]> =>
  'userId' in by
    ? q.rows<ChallengeRow>(`${SELECT} WHERE c.challenger_id = ? OR c.opponent_id = ? ORDER BY c.id DESC LIMIT ?`, [by.userId, by.userId, limit])
    : q.rows<ChallengeRow>(`${SELECT} WHERE c.level_id = ? ORDER BY c.id DESC LIMIT ?`, [by.levelId, limit]);

/**
 * A level a challenge can be set on: null for one of the game's own, the level as the viewer sees it for a listed
 * player's level, and undefined for anything else (unknown, hidden or removed, or its maker banned).
 */
export async function challengeLevel(q: Queryable, levelId: string, viewerId: number): Promise<RaceLevelInfo | null | undefined> {
  if (!isUserLevelId(levelId)) return raceLevel(levelId) ? null : undefined;
  const row = await findLevel(q, userLevelNumber(levelId)!, viewerId);
  return row && row.status === 'published' && !row.creator_banned ? levelInfo(row, viewerId) : undefined;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

/** Challenges as the game sees them. Players' levels come with what it takes to drive them (null once removed). */
export async function challengeInfo(q: Queryable, rows: ChallengeRow[], viewerId: number): Promise<RaceChallenge[]> {
  const levels = await playerLevels(
    q,
    rows.map((r) => r.level_id),
    viewerId,
  );
  return rows.map((r) => ({
    id: r.id,
    levelId: r.level_id,
    level: levels.get(r.level_id) ?? null,
    challenger: { id: r.challenger_id, username: r.challenger_name },
    opponent: { id: r.opponent_id, username: r.opponent_name },
    target: Number(r.target),
    status: r.status,
    createdAt: iso(r.created_at)!,
    acceptedAt: iso(r.accepted_at),
    endsAt: iso(r.ends_at)!,
    finishedAt: iso(r.finished_at),
    best: r.best === null ? null : Number(r.best),
    winnerId: r.winner_id,
    counted: Number(r.counted) === 1,
  }));
}

/**
 * Counts a win towards the winner's total, unless they already have the day's counted wins (the last 24 hours), or
 * one against this rival. Returns whether it counted. Call it in the transaction that ended the challenge.
 */
async function countWin(q: Queryable, id: number, winnerId: number, loserId: number, now: Date): Promise<boolean> {
  const won = await q.one<{ n: number; pair: number | null }>(
    'SELECT COUNT(*) AS n, SUM(challenger_id = ? OR opponent_id = ?) AS pair FROM race_challenges WHERE winner_id = ? AND counted = 1 AND finished_at > ?',
    [loserId, loserId, winnerId, new Date(now.getTime() - DAY_MS)],
  );
  if (Number(won?.n ?? 0) >= COUNTED_WINS_PER_DAY || Number(won?.pair ?? 0) > 0) return false;
  await q.run('UPDATE race_challenges SET counted = 1 WHERE id = ?', [id]);
  return true;
}

/** A player's counted challenge wins, all time: their badges come from it (see challengeRules.ts). */
export async function challengeWins(q: Queryable, userId: number): Promise<number> {
  const r = await q.one<{ n: number }>('SELECT COUNT(*) AS n FROM race_challenges WHERE winner_id = ? AND counted = 1', [userId]);
  return Number(r?.n ?? 0);
}

/** A leaderboard with each player's counted challenge wins, for the badges next to their names. */
export async function boardWithWins(q: Queryable, board: RaceBoard): Promise<RaceBoard> {
  const ids = [...new Set([...board.rows.map((r) => r.userId), ...(board.me ? [board.me.userId] : [])])];
  const wins = new Map<number, number>();
  if (ids.length > 0) {
    const rows = await q.rows<{ winner_id: number; n: number }>(
      `SELECT winner_id, COUNT(*) AS n FROM race_challenges WHERE counted = 1 AND winner_id IN (${ids.map(() => '?').join(', ')}) GROUP BY winner_id`,
      ids,
    );
    for (const r of rows) wins.set(Number(r.winner_id), Number(r.n));
  }
  const withWins = (r: RaceBoardRow): RaceBoardRow => ({ ...r, wins: wins.get(r.userId) ?? 0 });
  return { ...board, rows: board.rows.map(withWins), me: board.me ? withWins(board.me) : null };
}

/**
 * Ends what time has ended in a player's challenges: requests nobody answered lapse, and challenges whose day ran
 * out go to the challenger, whose distance stood (counted, if the day's limit allows). The players are told (at the
 * time it ended).
 */
export async function settleChallenges(db: Db, userId: number, now: Date): Promise<void> {
  const due = await db.rows<{
    id: number;
    challenger_id: number;
    opponent_id: number;
    level_id: string;
    target: number;
    status: 'pending' | 'active';
    ends_at: Date;
    best: number | null;
  }>(
    "SELECT id, challenger_id, opponent_id, level_id, target, status, ends_at, best FROM race_challenges WHERE status IN ('pending', 'active') AND ends_at <= ? AND (challenger_id = ? OR opponent_id = ?)",
    [now, userId, userId],
  );
  for (const c of due) {
    const about = { levelId: c.level_id, challengeId: c.id, at: new Date(c.ends_at) };
    await db.tx(async (q) => {
      if (c.status === 'pending') {
        const done = await q.run("UPDATE race_challenges SET status = 'expired', finished_at = ends_at WHERE id = ? AND status = 'pending'", [c.id]);
        if (done.affectedRows === 1) await notify(q, { ...about, userId: c.challenger_id, kind: 'challenge_expired', actorId: c.opponent_id, mine: c.target });
        return;
      }
      const done = await q.run("UPDATE race_challenges SET status = 'finished', winner_id = challenger_id, finished_at = ends_at WHERE id = ? AND status = 'active'", [c.id]);
      if (done.affectedRows !== 1) return;
      const counted = await countWin(q, c.id, c.challenger_id, c.opponent_id, now);
      await notify(q, { ...about, userId: c.challenger_id, kind: 'challenge_held', actorId: c.opponent_id, mine: c.target, theirs: c.best, flag: counted });
      await notify(q, { ...about, userId: c.opponent_id, kind: 'challenge_missed', actorId: c.challenger_id, mine: c.best, theirs: c.target });
    });
  }
}

/**
 * Ends what time has ended in everyone's challenges (index.ts, once a minute), so the players hear about it when it
 * happens, by alert too (push.ts), not only when one of them next opens the game. Returns how many players' it ended.
 */
export async function settleDueChallenges(db: Db, now: Date): Promise<number> {
  const players = await db.rows<{ id: number }>("SELECT DISTINCT challenger_id AS id FROM race_challenges WHERE status IN ('pending', 'active') AND ends_at <= ? LIMIT 100", [now]);
  for (const p of players) await settleChallenges(db, p.id, now);
  return players.length;
}

/** Whether a player is taking on a challenge on this level now (then they may drive it without owning it). */
export async function inChallenge(q: Queryable, userId: number, levelId: string, now: Date): Promise<boolean> {
  const row = await q.one<{ id: number }>("SELECT id FROM race_challenges WHERE opponent_id = ? AND level_id = ? AND status = 'active' AND ends_at > ? LIMIT 1", [
    userId,
    levelId,
    now,
  ]);
  return row !== undefined;
}

/**
 * A run the server just counted: it raises the player's best in the challenges they are taking on on its level, and
 * wins those it beats (counted at once, if the day's limit allows), telling the challengers (`beaten`). Only runs that
 * started after accepting and before the time ran out count. Call it in the run's transaction.
 */
export async function challengeRun(
  q: Queryable,
  userId: number,
  levelId: string,
  distance: number,
  startedAt: Date,
  now: Date,
): Promise<{ wins: RaceChallengeWin[]; beaten: number[] }> {
  const open = await q.rows<{ id: number; challenger_id: number; challenger_name: string; target: number; best: number | null }>(
    `SELECT c.id, c.challenger_id, a.username AS challenger_name, c.target, c.best
       FROM race_challenges c JOIN users a ON a.id = c.challenger_id
      WHERE c.opponent_id = ? AND c.level_id = ? AND c.status = 'active' AND c.accepted_at <= ? AND c.ends_at > ?`,
    [userId, levelId, startedAt, startedAt],
  );
  const wins: RaceChallengeWin[] = [];
  const beaten: number[] = [];
  for (const c of open) {
    const best = c.best === null ? distance : Math.max(Number(c.best), distance);
    if (distance > Number(c.target)) {
      const done = await q.run("UPDATE race_challenges SET status = 'finished', winner_id = opponent_id, finished_at = ?, best = ? WHERE id = ? AND status = 'active'", [
        now,
        best,
        c.id,
      ]);
      if (done.affectedRows !== 1) continue;
      wins.push({ id: c.id, rival: c.challenger_name, counted: await countWin(q, c.id, userId, c.challenger_id, now) });
      beaten.push(c.challenger_id);
      await notify(q, { userId: c.challenger_id, kind: 'challenge_beaten', actorId: userId, levelId, challengeId: c.id, mine: c.target, theirs: distance, at: now });
    } else if (c.best === null || distance > Number(c.best)) {
      await q.run('UPDATE race_challenges SET best = ? WHERE id = ?', [best, c.id]);
    }
  }
  return { wins, beaten };
}
