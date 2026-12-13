/** Admin API under /api/admin: everything but /login needs an admin Bearer token. */
import express, { Router } from 'express';
import type { Deps } from '../app';
import { MAX_JADDEH_COINS } from '../admin-api';
import type { AdminInfo, AdminPasswordRequest, AdminUser, DashboardResponse, LevelStats, PasswordRequestsResponse, SignupGame, UsersResponse } from '../admin-api';
import { adminAuth, createSession, deleteSession } from '../auth';
import { normalizePhone } from '../contact';
import { HttpError, invalid, isDuplicateKey, notFound } from '../errors';
import { clearAdminCookie, setAdminCookie } from '../gate';
import { parseKind, parseLimit, seasonLeaderboard } from '../leaderboard';
import { iso } from '../model';
import { RateLimiter, clientKey, rateLimit } from '../ratelimit';
import { fakeVerify, hashPassword, hashToken, verifyPassword } from '../security';
import { IMAGE_TYPES, MAX_UPLOAD_BYTES, saveImage, sniffImage } from '../uploads';
import { idOf, obj, parseAdminCreate, parseCoinGift, parseLogin, parseNewPassword, str } from '../validate';
import { changeCoins, readSave } from '../wallet';
import { adminContentRoutes } from './admin-content';
import { adminRaceRoutes } from './admin-race';

export const adminLimits = { login: new RateLimiter(10, 10 * 60 * 1000) };

interface AdminRow {
  id: number;
  username: string;
  password_hash: string;
  created_at: Date;
  last_login_at: Date | null;
}

const adminInfo = (a: Pick<AdminRow, 'id' | 'username' | 'created_at' | 'last_login_at'>): AdminInfo => ({
  id: a.id,
  username: a.username,
  createdAt: iso(a.created_at)!,
  lastLoginAt: iso(a.last_login_at),
});

/** Start of today, UTC. */
const todayUtc = (t: Date): Date => new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));

export function adminRoutes(deps: Deps): Router {
  const { db, config, content, now } = deps;
  const r = Router();

  r.post('/login', rateLimit(adminLimits.login, (req) => `admin-login:${clientKey(req.ip)}`), async (req, res) => {
    const body = parseLogin(req.body);
    const a = await db.one<AdminRow>('SELECT id, username, password_hash, created_at, last_login_at FROM admins WHERE username = ?', [body.username]);
    const ok = a ? await verifyPassword(body.password, a.password_hash) : await fakeVerify(body.password);
    if (!a || !ok) throw new HttpError(401, 'bad_credentials', 'Wrong username or password.');
    const t = now();
    const token = await createSession(db, 'admin', a.id, t);
    await db.run('UPDATE admins SET last_login_at = ? WHERE id = ?', [t, a.id]);
    if (config.adminOnly) setAdminCookie(req, res, token); // opens the games for this browser (gate.ts)
    res.json({ token, admin: adminInfo({ ...a, last_login_at: t }) });
  });

  r.use(adminAuth(db, now));
  // Any successful write may change what the game shows.
  r.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', () => res.statusCode < 400 && content.invalidate());
    next();
  });

  r.get('/me', async (req, res) => {
    const a = await db.one<AdminRow>('SELECT id, username, password_hash, created_at, last_login_at FROM admins WHERE id = ?', [req.admin!.id]);
    if (!a) throw new HttpError(401, 'unauthorized', 'Sign in again.');
    // An admin who signed in before admin-only mode was turned on gets the games cookie too.
    if (config.adminOnly) setAdminCookie(req, res, req.admin!.token);
    res.json({ admin: adminInfo(a) });
  });

  r.post('/logout', async (req, res) => {
    await deleteSession(db, 'admin', req.admin!.token);
    clearAdminCookie(req, res);
    res.json({ ok: true });
  });

  r.put('/password', async (req, res) => {
    const b = obj(req.body);
    const current = str(b.currentPassword, 'Current password', { min: 1, max: 200, trim: false });
    const next = str(b.newPassword, 'New password', { min: 8, max: 200, trim: false });
    const a = await db.one<AdminRow>('SELECT id, username, password_hash, created_at, last_login_at FROM admins WHERE id = ?', [req.admin!.id]);
    if (!a || !(await verifyPassword(current, a.password_hash))) throw new HttpError(403, 'bad_credentials', 'The current password is wrong.');
    await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', [await hashPassword(next), a.id]);
    // Sign out everywhere else.
    await db.run("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = ? AND token_hash <> ?", [a.id, hashToken(req.admin!.token)]);
    res.json({ ok: true });
  });

  r.get('/admins', async (_req, res) => {
    const rows = await db.rows<AdminRow>('SELECT id, username, created_at, last_login_at FROM admins ORDER BY id');
    res.json({ admins: rows.map(adminInfo) });
  });

  r.post('/admins', async (req, res) => {
    const body = parseAdminCreate(req.body);
    const t = now();
    try {
      const { insertId } = await db.run('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)', [body.username, await hashPassword(body.password), t]);
      res.status(201).json({ admin: adminInfo({ id: insertId, username: body.username, created_at: t, last_login_at: null }) });
    } catch (e) {
      if (isDuplicateKey(e)) throw new HttpError(409, 'username_taken', 'There is already an admin with that username.');
      throw e;
    }
  });

  r.delete('/admins/:id', async (req, res) => {
    const id = idOf(req.params, 'Admin');
    if (id === req.admin!.id) throw invalid("You can't remove your own account.");
    const { affectedRows } = await db.run('DELETE FROM admins WHERE id = ?', [id]);
    if (!affectedRows) throw notFound('Admin');
    await db.run("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = ?", [id]);
    res.json({ ok: true });
  });

  r.get('/dashboard', async (_req, res) => {
    const t = now();
    const [users, recent, today, levels] = await Promise.all([
      db.one<{ n: number }>('SELECT COUNT(*) AS n FROM users'),
      db.one<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', [new Date(t.getTime() - 7 * 864e5)]),
      db.one<{ runs: number; wins: number }>("SELECT COUNT(*) AS runs, COALESCE(SUM(status = 'won'), 0) AS wins FROM runs WHERE started_at >= ?", [todayUtc(t)]),
      db.rows<{ id: number; season_id: number; name: string; status: 'draft' | 'published'; plays: number; wins: number }>(
        `SELECT l.id, l.season_id, l.name, l.status, COUNT(r.id) AS plays, COALESCE(SUM(r.status = 'won'), 0) AS wins
           FROM levels l
           JOIN seasons s ON s.id = l.season_id
           LEFT JOIN runs r ON r.level_id = l.id AND r.status <> 'rejected'
          GROUP BY l.id, l.season_id, l.name, l.status, l.sort_order, s.id, s.sort_order
          ORDER BY s.sort_order, s.id, l.sort_order, l.id`,
      ),
    ]);
    const out: DashboardResponse = {
      users: Number(users?.n ?? 0),
      newUsers7d: Number(recent?.n ?? 0),
      runsToday: Number(today?.runs ?? 0),
      winsToday: Number(today?.wins ?? 0),
      levels: levels.map(
        (l): LevelStats => ({
          levelId: l.id,
          seasonId: l.season_id,
          name: l.name,
          status: l.status,
          plays: Number(l.plays),
          wins: Number(l.wins),
          winRate: Number(l.plays) > 0 ? Number(l.wins) / Number(l.plays) : null,
        }),
      ),
    };
    res.json(out);
  });

  r.get('/users', async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 40) : '';
    const limit = parseLimit(req.query.limit);
    const offset = typeof req.query.offset === 'string' && /^\d{1,7}$/.test(req.query.offset) ? Number(req.query.offset) : 0;
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (search) {
      // Usernames, and the email addresses and phone numbers players sign in with.
      const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      let found = 'u.username LIKE ? OR u.email LIKE ? OR u.phone LIKE ?';
      params.push(like, like, like);
      // Phones are kept as +98912...: find 0912... (and Persian digits) too.
      const phone = normalizePhone(search);
      if (phone) {
        found += ' OR u.phone = ?';
        params.push(phone);
      }
      if (/^\d{1,10}$/.test(search)) {
        found += ' OR u.id = ?';
        params.push(Number(search));
      }
      conditions.push(`(${found})`);
    }
    // The players who signed up in one game.
    if (req.query.game === 'tarkib' || req.query.game === 'jaddeh') {
      conditions.push('u.signup_game = ?');
      params.push(req.query.game);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows, total] = await Promise.all([
      db.rows<UserRow>(`${USER_SELECT} ${where} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]),
      db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM users u ${where}`, params),
    ]);
    const out: UsersResponse = { users: rows.map(adminUser), total: Number(total?.n ?? 0) };
    res.json(out);
  });

  const loadUser = async (id: number): Promise<AdminUser> => {
    const u = await db.one<UserRow>(`${USER_SELECT} WHERE u.id = ?`, [id]);
    if (!u) throw notFound('Player');
    return adminUser(u);
  };

  r.post('/users/:id/ban', async (req, res) => {
    const id = idOf(req.params, 'Player');
    await loadUser(id);
    await db.run('UPDATE users SET banned = 1 WHERE id = ?', [id]);
    await db.run("DELETE FROM sessions WHERE kind = 'user' AND subject_id = ?", [id]);
    res.json({ user: await loadUser(id) });
  });

  r.post('/users/:id/unban', async (req, res) => {
    const id = idOf(req.params, 'Player');
    await loadUser(id);
    await db.run('UPDATE users SET banned = 0 WHERE id = ?', [id]);
    res.json({ user: await loadUser(id) });
  });

  /**
   * Sets a player's password, for one who has forgotten theirs: the admin then sends it to them (to the number in their
   * request), and the game asks them to pick their own. Signs them out everywhere and closes their open requests.
   */
  r.put('/users/:id/password', async (req, res) => {
    const id = idOf(req.params, 'Player');
    const password = parseNewPassword(obj(req.body).password);
    await loadUser(id);
    const t = now();
    await db.run('UPDATE users SET password_hash = ?, password_reset_at = ? WHERE id = ?', [await hashPassword(password), t, id]);
    await db.run("DELETE FROM sessions WHERE kind = 'user' AND subject_id = ?", [id]);
    await db.run("UPDATE password_requests SET closed_at = ?, closed_by = ?, outcome = 'reset' WHERE user_id = ? AND closed_at IS NULL", [t, req.admin!.id, id]);
    res.json({ user: await loadUser(id) });
  });

  /**
   * Gives a player coins in one game. Jaddeh's go into their save at once (their devices take them in at their next
   * sync); Tarkib keeps its coins on the player's device, so a gift there waits until the game asks for it (POST
   * /api/wallet in routes/public.ts). Every gift is kept in coin_grants, with the admin who gave it.
   */
  r.post('/users/:id/coins', async (req, res) => {
    const id = idOf(req.params, 'Player');
    const gift = parseCoinGift(req.body);
    await loadUser(id);
    const t = now();
    await db.tx(async (q) => {
      if (gift.game === 'jaddeh') {
        const bank = (await readSave(q, id)).progress?.bank ?? 0;
        const room = MAX_JADDEH_COINS - bank;
        const n = (x: number) => x.toLocaleString('en');
        if (room <= 0) throw invalid(`They already have the most coins Jaddeh holds (${n(MAX_JADDEH_COINS)}).`);
        if (gift.coins > room) throw invalid(`They have ${n(bank)} coins in Jaddeh, which holds at most ${n(MAX_JADDEH_COINS)}: give at most ${n(room)}.`);
      }
      const { insertId } = await q.run('INSERT INTO coin_grants (user_id, game, coins, admin_id, note, created_at, delivered_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        id,
        gift.game,
        gift.coins,
        req.admin!.id,
        gift.note,
        t,
        gift.game === 'jaddeh' ? t : null,
      ]);
      if (gift.game === 'jaddeh') await changeCoins(q, id, gift.coins, 'admin_grant', `grant:${insertId}`, t);
    });
    res.json({ user: await loadUser(id) });
  });

  /** Players who have forgotten their password and asked for a new one (still open), newest first. */
  r.get('/password-requests', async (_req, res) => {
    const rows = await db.rows<PasswordRequestRow>(
      `SELECT p.id, p.user_id, p.phone, p.created_at, u.username, u.phone AS account_phone, u.banned
         FROM password_requests p JOIN users u ON u.id = p.user_id
        WHERE p.closed_at IS NULL
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT 200`,
    );
    const out: PasswordRequestsResponse = { requests: rows.map(passwordRequest) };
    res.json(out);
  });

  /** Closes a request without a new password (one the player didn't send, say). */
  r.post('/password-requests/:id/dismiss', async (req, res) => {
    const id = idOf(req.params, 'Request');
    const { affectedRows } = await db.run("UPDATE password_requests SET closed_at = ?, closed_by = ?, outcome = 'dismissed' WHERE id = ? AND closed_at IS NULL", [
      now(),
      req.admin!.id,
      id,
    ]);
    if (!affectedRows) throw notFound('Request');
    res.json({ ok: true });
  });

  r.delete('/users/:id', async (req, res) => {
    const id = idOf(req.params, 'Player');
    const { affectedRows } = await db.run('DELETE FROM users WHERE id = ?', [id]);
    if (!affectedRows) throw notFound('Player');
    await db.run("DELETE FROM sessions WHERE kind = 'user' AND subject_id = ?", [id]);
    res.json({ ok: true });
  });

  r.get('/seasons/:id/leaderboard', async (req, res) => {
    const seasonId = idOf(req.params, 'Season');
    if (!(await db.one('SELECT id FROM seasons WHERE id = ?', [seasonId]))) throw notFound('Season');
    const kind = parseKind(req.query.kind);
    if (!kind) throw invalid("kind must be 'players' or 'teams'.");
    res.json(await seasonLeaderboard(db, seasonId, kind, parseLimit(req.query.limit), null));
  });

  r.post('/uploads', express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), async (req, res) => {
    const type = String(req.headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const declared = IMAGE_TYPES[type];
    if (!declared) throw new HttpError(415, 'unsupported_type', 'Upload a PNG, JPEG or WebP image.');
    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0) throw invalid('The upload is empty.');
    if (sniffImage(data) !== declared) throw new HttpError(415, 'unsupported_type', "That file isn't a valid PNG, JPEG or WebP image.");
    res.status(201).json({ url: await saveImage(config.uploadDir, data, declared) });
  });

  r.use('/race', adminRaceRoutes(deps));
  r.use(adminContentRoutes(deps));
  return r;
}

/**
 * A player as the admin panel lists them: the account, the game they signed up in, and what they have done in each
 * game (Tarkib's runs and wins; Jaddeh's finished runs, the levels they made, and whether they have a save there),
 * with their coins in each (Jaddeh's from their save; Tarkib's as their game last reported them, and gifts waiting).
 */
const USER_SELECT = `SELECT u.id, u.username, u.email, u.phone, u.phone_verified_at, u.password_hash <> '' AS has_password, u.password_reset_at,
       u.team_id, u.signup_game, u.banned, u.created_at, u.last_seen_at,
       (SELECT COUNT(*) FROM runs r WHERE r.user_id = u.id) AS runs,
       (SELECT COUNT(*) FROM runs r WHERE r.user_id = u.id AND r.status = 'won') AS wins,
       (SELECT COUNT(*) FROM race_runs rr WHERE rr.user_id = u.id AND rr.status = 'finished') AS race_runs,
       (SELECT COUNT(*) FROM race_levels rl WHERE rl.creator_id = u.id AND rl.status <> 'removed') AS race_levels,
       EXISTS (SELECT 1 FROM race_saves s WHERE s.user_id = u.id) AS race_save,
       (SELECT s.progress->>'$.bank' FROM race_saves s WHERE s.user_id = u.id) AS race_coins,
       (SELECT w.coins FROM tarkib_wallets w WHERE w.user_id = u.id) AS tarkib_coins,
       (SELECT w.reported_at FROM tarkib_wallets w WHERE w.user_id = u.id) AS tarkib_coins_at,
       (SELECT COALESCE(SUM(g.coins), 0) FROM coin_grants g WHERE g.user_id = u.id AND g.game = 'tarkib' AND g.delivered_at IS NULL) AS tarkib_waiting
  FROM users u`;

interface UserRow {
  id: number;
  username: string;
  email: string | null;
  phone: string | null;
  phone_verified_at: Date | null;
  has_password: number;
  password_reset_at: Date | null;
  team_id: number | null;
  signup_game: SignupGame | null;
  banned: number;
  created_at: Date;
  last_seen_at: Date | null;
  runs: number;
  wins: number;
  race_runs: number;
  race_levels: number;
  race_save: number;
  /** The bank in their Jaddeh save, as text (null: no save). */
  race_coins: string | number | null;
  tarkib_coins: number | null;
  tarkib_coins_at: Date | null;
  tarkib_waiting: number | string;
}

function adminUser(u: UserRow): AdminUser {
  const raceRuns = Number(u.race_runs);
  return {
    id: u.id,
    username: u.username,
    email: u.email ?? null,
    phone: u.phone ?? null,
    phoneVerified: !!u.phone && !!u.phone_verified_at,
    hasPassword: !!Number(u.has_password),
    passwordReset: !!u.password_reset_at,
    teamId: u.team_id,
    signupGame: u.signup_game ?? null,
    banned: !!Number(u.banned),
    createdAt: iso(u.created_at)!,
    lastSeenAt: iso(u.last_seen_at),
    runs: Number(u.runs),
    wins: Number(u.wins),
    tarkibCoins: { coins: u.tarkib_coins == null ? null : Number(u.tarkib_coins), reportedAt: iso(u.tarkib_coins_at), waiting: Number(u.tarkib_waiting ?? 0) },
    jaddeh: { played: raceRuns > 0 || !!Number(u.race_save), runs: raceRuns, levels: Number(u.race_levels), coins: Math.max(0, Number(u.race_coins ?? 0) || 0) },
  };
}

interface PasswordRequestRow {
  id: number;
  user_id: number;
  phone: string;
  created_at: Date;
  username: string;
  account_phone: string | null;
  banned: number;
}

const passwordRequest = (p: PasswordRequestRow): AdminPasswordRequest => ({
  id: p.id,
  userId: p.user_id,
  username: p.username,
  phone: p.phone,
  accountPhone: p.account_phone ?? null,
  banned: !!Number(p.banned),
  createdAt: iso(p.created_at)!,
});
