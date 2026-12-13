/** The game's API: content, accounts, verified runs and season tables (see the contract in @game/content/types). */
import { Router } from 'express';
import type {
  AuthResponse,
  LevelProgress,
  MeResponse,
  RunFinishResponse,
  RunStartResponse,
  WalletResponse,
} from '@game/content/types';
import type { LevelDef, SpeedTimes } from '@game/core/types';
import type { Deps } from '../app';
import { createSession, deleteSession, userAuth, userInfo } from '../auth';
import { normalizeEmail } from '../contact';
import { HttpError, invalid, isDuplicateKey } from '../errors';
import { parseKind, parseLimit, playerStanding, seasonLeaderboard } from '../leaderboard';
import { json, toLevel } from '../model';
import { RateLimiter, clientKey, rateLimit } from '../ratelimit';
import { inWindow, mergeBest, verifyRun } from '../runs';
import { bearerToken, fakeVerify, hashPassword, newSeed, verifyPassword } from '../security';
import { int, obj, parseFinish, parseRegister, parseSignIn, parseWalletReport, routeId, signupGame } from '../validate';

export const limits = {
  register: new RateLimiter(10, 60 * 60 * 1000),
  login: new RateLimiter(20, 10 * 60 * 1000),
  runs: new RateLimiter(120, 60 * 1000),
  wallet: new RateLimiter(30, 60 * 1000),
};

const usernameTaken = () => new HttpError(409, 'username_taken', 'That username is taken. Try another one.');

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  /** Set while the password is one an admin set (after a forgotten-password request). */
  password_reset_at: Date | null;
  team_id: number | null;
  banned: number;
  created_at: Date;
}

interface RunRow {
  id: number;
  user_id: number;
  level_id: number;
  season_id: number;
  team_id: number;
  seed: number;
  level_snapshot: unknown;
  times: unknown;
  started_at: Date;
  status: 'started' | 'won' | 'lost' | 'rejected';
}

export function publicRoutes(deps: Deps): Router {
  const { db, content, log, now } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e) => log.error('last_seen_at update failed', e));
  const maybeSignedIn = userAuth(db, false, now, (e) => log.error('last_seen_at update failed', e));
  const byIp = (prefix: string) => (req: { ip?: string }) => `${prefix}:${clientKey(req.ip)}`;
  const byUser = (req: { user?: { id: number }; ip?: string }) => `runs:${req.user?.id ?? req.ip}`;

  /** A club players can pick: one the game shows (enough players). */
  const checkTeam = async (teamId: number): Promise<void> => {
    const { content: c } = await content.get();
    if (!c.teams.some((t) => t.id === teamId)) throw invalid('Pick one of the clubs in the game.');
  };

  r.get('/health', async (_req, res) => {
    try {
      await db.one('SELECT 1 AS ok');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false, error: 'db_unavailable', message: 'The database is not reachable.' });
    }
  });

  r.get('/content', async (_req, res) => {
    const { content: c } = await content.get();
    // Clients revalidate with the ETag Express adds, and get a 304 while nothing changed.
    res.setHeader('Cache-Control', 'no-cache');
    res.json(c);
  });

  /**
   * A new account with a username and a password, and a mobile number if the player gives one (for getting back in
   * once the server can send texts; nothing checks it yet, and another account may have it too).
   */
  r.post('/auth/register', rateLimit(limits.register, byIp('register')), async (req, res) => {
    const body = parseRegister(req.body);
    if (body.teamId !== null) await checkTeam(body.teamId);
    if (await db.one('SELECT id, username, password_hash, team_id, banned, created_at FROM users WHERE username = ?', [body.username])) throw usernameTaken();
    const hash = await hashPassword(body.password);
    const t = now();
    let id: number;
    try {
      ({ insertId: id } = await db.run('INSERT INTO users (username, password_hash, phone, team_id, signup_game, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        body.username,
        hash,
        body.phone,
        body.teamId,
        signupGame(obj(req.body), req.get('referer')),
        t,
        t,
      ]));
    } catch (e) {
      // Someone took the name a moment ago.
      if (isDuplicateKey(e)) throw usernameTaken();
      if ((e as { errno?: number }).errno === 1452) throw invalid('Pick one of the clubs in the game.');
      throw e;
    }
    const token = await createSession(db, 'user', id, t);
    const out: AuthResponse = { token, user: { id, username: body.username, teamId: body.teamId, createdAt: t.toISOString() } };
    res.status(201).json(out);
  });

  /**
   * Signing in with a username and a password. An account made with an email address (on 2026-12-09 and 10) may use
   * that instead of its username: usernames have no @.
   */
  r.post('/auth/login', rateLimit(limits.login, byIp('login')), async (req, res) => {
    const body = parseSignIn(req.body);
    let user: UserRow | undefined;
    if (body.login.includes('@')) {
      const email = normalizeEmail(body.login);
      if (email) user = await db.one<UserRow>('SELECT id, username, password_hash, password_reset_at, team_id, banned, created_at FROM users WHERE email = ?', [email]);
    } else {
      user = await db.one<UserRow>('SELECT id, username, password_hash, password_reset_at, team_id, banned, created_at FROM users WHERE username = ?', [body.login]);
    }
    // Accounts made with a texted code or Google have no password, until an admin sets one.
    const ok = user?.password_hash ? await verifyPassword(body.password, user.password_hash) : await fakeVerify(body.password);
    if (!user || !ok) throw new HttpError(401, 'bad_credentials', 'Wrong username or password.');
    if (user.banned) throw new HttpError(403, 'banned', 'This account has been suspended.');
    const t = now();
    const token = await createSession(db, 'user', user.id, t);
    await db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [t, user.id]);
    // A password an admin set: the games ask the player to pick their own.
    const out: AuthResponse = { token, user: userInfo(user), ...(user.password_reset_at ? { passwordReset: true } : {}) };
    res.json(out);
  });

  r.post('/auth/logout', async (req, res) => {
    const token = bearerToken(req.headers.authorization);
    if (token) await deleteSession(db, 'user', token);
    res.json({ ok: true });
  });

  r.get('/me', signedIn, async (req, res) => {
    const u = req.user!;
    const rows = await db.rows<{ level_id: number; best_score: number; stars: number; best_seconds: number | null }>(
      'SELECT level_id, best_score, stars, best_seconds FROM level_bests WHERE user_id = ? ORDER BY level_id',
      [u.id],
    );
    const progress: LevelProgress[] = rows.map((p) => ({
      levelId: p.level_id,
      bestScore: Number(p.best_score),
      stars: Number(p.stars),
      bestSeconds: p.best_seconds === null ? null : Number(p.best_seconds),
    }));
    const out: MeResponse = { user: { id: u.id, username: u.username, teamId: u.teamId, createdAt: new Date(u.createdAt).toISOString() }, progress };
    res.json(out);
  });

  r.put('/me', signedIn, async (req, res) => {
    const u = req.user!;
    const teamId = int(obj(req.body).teamId, 'Team', 1, 2 ** 31 - 1);
    await checkTeam(teamId);
    await db.run('UPDATE users SET team_id = ? WHERE id = ?', [teamId, u.id]);
    res.json({ user: { id: u.id, username: u.username, teamId, createdAt: new Date(u.createdAt).toISOString() } });
  });

  /**
   * Tarkib's coins, which the game keeps on the device: it says how many it has (for the admin panel) and which gifts
   * from the admins it has added since it last asked, and gets the gifts still waiting for it (see WalletReport).
   */
  r.post('/wallet', signedIn, rateLimit(limits.wallet, (req) => `wallet:${req.user?.id ?? req.ip}`), async (req, res) => {
    const userId = req.user!.id;
    const report = parseWalletReport(req.body);
    const t = now();
    const gifts = await db.tx(async (q) => {
      if (report.taken.length) {
        await q.run(`UPDATE coin_grants SET delivered_at = ? WHERE user_id = ? AND game = 'tarkib' AND delivered_at IS NULL AND id IN (${report.taken.map(() => '?').join(', ')})`, [
          t,
          userId,
          ...report.taken,
        ]);
      }
      await q.run('INSERT INTO tarkib_wallets (user_id, coins, reported_at) VALUES (?, ?, ?) AS w ON DUPLICATE KEY UPDATE coins = w.coins, reported_at = w.reported_at', [
        userId,
        report.coins,
        t,
      ]);
      return q.rows<{ id: number; coins: number }>("SELECT id, coins FROM coin_grants WHERE user_id = ? AND game = 'tarkib' AND delivered_at IS NULL ORDER BY id LIMIT 100", [userId]);
    });
    const out: WalletResponse = { gifts: gifts.map((g) => ({ id: Number(g.id), coins: Number(g.coins) })) };
    res.json(out);
  });

  r.post('/runs', signedIn, rateLimit(limits.runs, byUser), async (req, res) => {
    const u = req.user!;
    const levelId = int(obj(req.body).levelId, 'levelId', 1, 2 ** 32 - 1);
    // Season points count for the player's club, so Matchday needs one (Road Atlas accounts start without).
    if (u.teamId === null) throw new HttpError(409, 'team_required', 'Pick your club first.');
    const row = await db.one<{ id: number; season_id: number; status: string; definition: unknown; version: number; season_status: string }>(
      `SELECT l.id, l.season_id, l.status, l.definition, l.version, s.status AS season_status
         FROM levels l JOIN seasons s ON s.id = l.season_id
        WHERE l.id = ?`,
      [levelId],
    );
    if (!row || row.status !== 'published' || row.season_status !== 'published') throw new HttpError(404, 'level_not_found', "That level isn't available.");
    const level = toLevel(row);
    const info = (await content.get()).levels.get(levelId);
    // The live times for this version, or the level's own estimate.
    const times: SpeedTimes = info && info.version === row.version ? info.times : level.times;
    const seed = newSeed();
    const { insertId } = await db.run(
      `INSERT INTO runs (user_id, level_id, season_id, team_id, seed, level_version, level_snapshot, times, started_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'started')`,
      [u.id, levelId, row.season_id, u.teamId, seed, row.version, JSON.stringify(level), JSON.stringify(times), now()],
    );
    const out: RunStartResponse = { runId: insertId, seed, times };
    res.status(201).json(out);
  });

  r.post('/runs/:id/finish', signedIn, rateLimit(limits.runs, byUser), async (req, res) => {
    const u = req.user!;
    const runId = routeId(req.params.id);
    if (!runId) throw new HttpError(404, 'run_not_found', 'Run not found.');
    const body = parseFinish(req.body);
    const run = await db.one<RunRow>(
      'SELECT id, user_id, level_id, season_id, team_id, seed, level_snapshot, times, started_at, status FROM runs WHERE id = ?',
      [runId],
    );
    if (!run || run.user_id !== u.id) throw new HttpError(404, 'run_not_found', 'Run not found.');
    if (run.status !== 'started') throw new HttpError(409, 'run_finished', 'This run has already been sent.');

    const t = now();
    const startedAt = new Date(run.started_at);
    const verdict = verifyRun({
      level: json<LevelDef>(run.level_snapshot),
      seed: Number(run.seed),
      history: body.history,
      claimedSeconds: body.seconds,
      wallSeconds: (t.getTime() - startedAt.getTime()) / 1000,
    });
    const history = JSON.stringify(body.history);
    if (!verdict.ok) {
      await db.run("UPDATE runs SET status = 'rejected', finished_at = ?, history = ? WHERE id = ? AND status = 'started'", [t, history, runId]);
      throw new HttpError(422, 'replay_mismatch', "These moves don't match this run's board, so the result can't be counted.");
    }

    const { won, score, seconds } = verdict;
    const season = await db.one<{ starts_at: Date | null; ends_at: Date | null }>('SELECT starts_at, ends_at FROM seasons WHERE id = ?', [run.season_id]);
    const competing = !!season && inWindow(startedAt, season.starts_at, season.ends_at);

    const result = await db.tx(async (q) => {
      const done = await q.run(
        "UPDATE runs SET status = ?, finished_at = ?, total = ?, stars = ?, seconds = ?, history = ? WHERE id = ? AND status = 'started'",
        [won ? 'won' : 'lost', t, score.total, score.stars, seconds, history, runId],
      );
      if (done.affectedRows !== 1) throw new HttpError(409, 'run_finished', 'This run has already been sent.');

      const prev = await q.one<{ best_score: number; stars: number; best_seconds: number | null }>(
        'SELECT best_score, stars, best_seconds FROM level_bests WHERE user_id = ? AND level_id = ? FOR UPDATE',
        [u.id, run.level_id],
      );
      let newBest = false;
      let bestScore = prev ? Number(prev.best_score) : 0;
      if (won) {
        const merged = mergeBest(
          prev ? { bestScore: Number(prev.best_score), stars: Number(prev.stars), bestSeconds: prev.best_seconds === null ? null : Number(prev.best_seconds) } : null,
          { total: score.total, stars: score.stars, seconds },
        );
        newBest = merged.newBest;
        bestScore = merged.best.bestScore;
        if (prev) {
          await q.run('UPDATE level_bests SET best_score = ?, stars = ?, best_seconds = ?, updated_at = ? WHERE user_id = ? AND level_id = ?', [
            merged.best.bestScore,
            merged.best.stars,
            merged.best.bestSeconds,
            t,
            u.id,
            run.level_id,
          ]);
        } else {
          await q.run('INSERT INTO level_bests (user_id, level_id, best_score, stars, best_seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
            u.id,
            run.level_id,
            merged.best.bestScore,
            merged.best.stars,
            merged.best.bestSeconds,
            t,
          ]);
        }
        if (competing) {
          const sp = await q.one<{ points: number }>('SELECT points FROM season_points WHERE season_id = ? AND user_id = ? AND level_id = ? FOR UPDATE', [
            run.season_id,
            u.id,
            run.level_id,
          ]);
          if (!sp) {
            await q.run('INSERT INTO season_points (season_id, user_id, level_id, team_id, points, run_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
              run.season_id,
              u.id,
              run.level_id,
              run.team_id,
              score.total,
              runId,
              t,
            ]);
          } else if (score.total > Number(sp.points)) {
            await q.run('UPDATE season_points SET points = ?, team_id = ?, run_id = ?, updated_at = ? WHERE season_id = ? AND user_id = ? AND level_id = ?', [
              score.total,
              run.team_id,
              runId,
              t,
              run.season_id,
              u.id,
              run.level_id,
            ]);
          }
        }
      }
      const standing = competing ? await playerStanding(q, run.season_id, u.id) : null;
      return { newBest, bestScore, standing };
    });

    const out: RunFinishResponse = {
      won,
      total: score.total,
      stars: score.stars,
      newBest: result.newBest,
      bestScore: result.bestScore,
      season: result.standing ? { id: run.season_id, points: result.standing.points, rank: result.standing.rank } : null,
    };
    res.json(out);
  });

  r.get('/seasons/:id/leaderboard', maybeSignedIn, async (req, res) => {
    const seasonId = routeId(req.params.id);
    const season = seasonId ? await db.one("SELECT id FROM seasons WHERE id = ? AND status = 'published'", [seasonId]) : undefined;
    if (!seasonId || !season) throw new HttpError(404, 'season_not_found', 'Season not found.');
    const kind = parseKind(req.query.kind);
    if (!kind) throw invalid("kind must be 'players' or 'teams'.");
    const viewer = req.user ? { userId: req.user.id, teamId: req.user.teamId } : null;
    res.json(await seasonLeaderboard(db, seasonId, kind, parseLimit(req.query.limit), viewer));
  });

  return r;
}
