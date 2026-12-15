/**
 * Challenges between Jaddeh players (/api/race/challenges; the rules are in challenges.ts): a player's list, the levels
 * they can set one on, sending one, and answering it. Everything here is for signed-in players.
 */
import { Router, type Request, type Response } from 'express';
import { CHALLENGE_HOURS, CHALLENGE_REQUEST_DAYS, MAX_OPEN_CHALLENGES, PLAYER_SEARCH_MIN, PLAYER_SUGGESTIONS } from '@race/net/challengeRules';
import type { RaceChallenge, RaceChallengeLevels, RaceChallengeList, RaceChallengePlayers } from '@race/net/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { challengeInfo, challengeLevel, challengeWins, findChallenge, HOUR_MS, playerChallenges, settleChallenges } from '../challenges';
import { HttpError, invalid } from '../errors';
import { notify } from '../notifications';
import { RateLimiter, rateLimit } from '../ratelimit';
import { int, obj, routeId, str } from '../validate';

export const challengeLimits = {
  sends: new RateLimiter(30, 3600 * 1000),
  // Suggestions come as the player types, a letter at a time.
  searches: new RateLimiter(120, 60 * 1000),
};

const notHere = () => new HttpError(404, 'challenge_not_found', "That challenge isn't here.");

export function raceChallengeRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e: unknown) => log.error('last_seen_at update failed', e));

  const one = async (id: number, viewerId: number): Promise<RaceChallenge> => {
    const row = await findChallenge(db, id);
    if (!row) throw notHere();
    return (await challengeInfo(db, [row], viewerId))[0];
  };

  r.get('/', signedIn, async (req, res) => {
    const u = req.user!;
    const t = now();
    await settleChallenges(db, u.id, t);
    const out: RaceChallengeList = {
      challenges: await challengeInfo(db, await playerChallenges(db, u.id, t), u.id),
      wins: await challengeWins(db, u.id),
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  });

  // The levels a challenge can be set on: those with a counted best (the distance to beat), most recently driven first.
  r.get('/levels', signedIn, async (req, res) => {
    const u = req.user!;
    const bests = await db.rows<{ level_id: string; distance: number }>('SELECT level_id, distance FROM race_bests WHERE user_id = ? ORDER BY updated_at DESC', [u.id]);
    const out: RaceChallengeLevels = { levels: [] };
    for (const b of bests) {
      if (Number(b.distance) <= 0) continue;
      const level = await challengeLevel(db, b.level_id, u.id);
      if (level !== undefined) out.levels.push({ levelId: b.level_id, best: Number(b.distance), level });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  });

  // Players to suggest as the player types a rival's name: not themselves, nor banned accounts.
  r.get('/players', signedIn, rateLimit(challengeLimits.searches, (req) => `race-challenge-search:${req.user!.id}`), async (req, res) => {
    const u = req.user!;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().replace(/^@/, '') : '';
    const out: RaceChallengePlayers = { players: [] };
    // Usernames are 3 to 20 English letters, digits or underscores: anything else finds nobody.
    if (q.length >= PLAYER_SEARCH_MIN && /^[A-Za-z0-9_]{1,20}$/.test(q)) {
      const like = q.replace(/[\\%_]/g, '\\$&');
      const rows = await db.rows<{ id: number; username: string }>(
        `SELECT id, username FROM users WHERE username LIKE ? AND id <> ? AND banned = 0
          ORDER BY username = ? DESC, username LIKE ? DESC, last_seen_at DESC, username LIMIT ${PLAYER_SUGGESTIONS}`,
        [`%${like}%`, u.id, q, `${like}%`],
      );
      out.players = rows.map((p) => ({ id: p.id, username: p.username }));
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  });

  r.post('/', signedIn, rateLimit(challengeLimits.sends, (req) => `race-challenge:${req.user!.id}`), async (req, res) => {
    const u = req.user!;
    const body = obj(req.body);
    const levelId = str(body.levelId, 'levelId', { min: 1, max: 40 });
    const them =
      body.opponentId !== undefined
        ? await db.one<{ id: number; username: string; banned: number }>('SELECT id, username, banned, created_at FROM users WHERE id = ?', [
            int(body.opponentId, 'opponentId', 1, 2 ** 32 - 1),
          ])
        : await db.one<{ id: number; username: string; banned: number }>('SELECT id, username, password_hash, team_id, banned, created_at FROM users WHERE username = ?', [
            str(body.username, 'username', { min: 1, max: 40 }).replace(/^@/, ''),
          ]);
    if (!them || Number(them.banned)) throw new HttpError(404, 'player_not_found', "There's no player with that name.");
    if (them.id === u.id) throw invalid("You can't challenge yourself.");
    const level = await challengeLevel(db, levelId, u.id);
    if (level === undefined) throw new HttpError(404, 'level_not_found', "That level isn't available.");
    const best = await db.one<{ distance: number }>('SELECT distance FROM race_bests WHERE user_id = ? AND level_id = ?', [u.id, levelId]);
    const target = Number(best?.distance ?? 0);
    if (target <= 0) throw new HttpError(409, 'no_best', 'Drive this level while signed in first: your best there is the distance to beat.');

    const t = now();
    await settleChallenges(db, u.id, t);
    const between = await db.one<{ id: number }>(
      "SELECT id FROM race_challenges WHERE status IN ('pending', 'active') AND ((challenger_id = ? AND opponent_id = ?) OR (challenger_id = ? AND opponent_id = ?)) LIMIT 1",
      [u.id, them.id, them.id, u.id],
    );
    if (between) throw new HttpError(409, 'challenge_open', 'You two already have a challenge going. Finish that one first.');
    const open = await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM race_challenges WHERE challenger_id = ? AND status IN ('pending', 'active')", [u.id]);
    if (Number(open?.n ?? 0) >= MAX_OPEN_CHALLENGES) throw new HttpError(409, 'too_many_challenges', 'You have too many challenges going. Wait for some to finish.');

    const insertId = await db.tx(async (q) => {
      const made = await q.run(
        "INSERT INTO race_challenges (challenger_id, opponent_id, level_id, target, status, created_at, ends_at) VALUES (?, ?, ?, ?, 'pending', ?, ?)",
        [u.id, them.id, levelId, target, t, new Date(t.getTime() + CHALLENGE_REQUEST_DAYS * 24 * HOUR_MS)],
      );
      await notify(q, { userId: them.id, kind: 'challenge_received', actorId: u.id, levelId, challengeId: made.insertId, theirs: target, at: t });
      return made.insertId;
    });
    log.info(`Road Atlas challenge ${insertId}: ${u.username} dares ${them.username} to beat ${target} m on ${levelId}`);
    res.status(201).json(await one(insertId, u.id));
  });

  /**
   * Accept or decline (the challenged player), or cancel (the challenger): only while it waits for an answer. The
   * challenger hears the answer; a request taken back leaves the challenged player's notification only if they read it.
   */
  const answer = (action: 'accept' | 'decline' | 'cancel') => async (req: Request, res: Response) => {
    const u = req.user!;
    const id = routeId(req.params.id);
    if (!id) throw notHere();
    const t = now();
    await settleChallenges(db, u.id, t);
    const row = await findChallenge(db, id);
    if (!row || (action === 'cancel' ? row.challenger_id : row.opponent_id) !== u.id) throw notHere();
    await db.tx(async (q) => {
      const done =
        action === 'accept'
          ? await q.run("UPDATE race_challenges SET status = 'active', accepted_at = ?, ends_at = ? WHERE id = ? AND status = 'pending' AND opponent_id = ?", [
              t,
              new Date(t.getTime() + CHALLENGE_HOURS * HOUR_MS),
              id,
              u.id,
            ])
          : await q.run(
              `UPDATE race_challenges SET status = ?, finished_at = ? WHERE id = ? AND status = 'pending' AND ${action === 'cancel' ? 'challenger_id' : 'opponent_id'} = ?`,
              [action === 'cancel' ? 'cancelled' : 'declined', t, id, u.id],
            );
      if (done.affectedRows !== 1) throw new HttpError(409, 'challenge_closed', "This challenge isn't open anymore.");
      if (action === 'cancel') {
        await q.run("DELETE FROM notifications WHERE user_id = ? AND kind = 'challenge_received' AND challenge_id = ? AND read_at IS NULL", [row.opponent_id, id]);
      } else {
        const kind = action === 'accept' ? 'challenge_accepted' : 'challenge_declined';
        await notify(q, { userId: row.challenger_id, kind, actorId: u.id, levelId: row.level_id, challengeId: id, mine: row.target, at: t });
      }
    });
    res.json(await one(id, u.id));
  };

  r.post('/:id/accept', signedIn, answer('accept'));
  r.post('/:id/decline', signedIn, answer('decline'));
  r.post('/:id/cancel', signedIn, answer('cancel'));

  return r;
}
