import { FakeDb } from './fakedb';

/**
 * A FakeDb with in-memory tables behind the queries that accounts and Road Atlas make, so tests can go
 * through whole flows (sign up, save, run, leaderboard) instead of scripting each answer.
 */
export interface MemUser {
  id: number;
  username: string;
  password_hash: string;
  /** When an admin set the password, until the player picks their own. */
  password_reset_at?: Date | null;
  email?: string | null;
  phone?: string | null;
  /** When a texted code proved `phone` (users.verified_phone is the number then). */
  phone_verified_at?: Date | null;
  google_id?: string | null;
  team_id: number | null;
  /** The game the account was made in. */
  signup_game?: 'tarkib' | 'jaddeh' | null;
  banned: number;
  /** When an admin stopped them from making levels in Jaddeh. */
  levels_banned_at?: Date | null;
  created_at: Date;
  last_seen_at: Date | null;
}

export interface MemPasswordRequest {
  id: number;
  user_id: number;
  phone: string;
  created_at: Date;
  closed_at: Date | null;
  closed_by: number | null;
  outcome: 'reset' | 'dismissed' | null;
}

export interface MemCode {
  id: number;
  channel: string;
  destination: string;
  code_hash: string;
  challenge_hash: string;
  attempts: number;
  created_at: Date;
  expires_at: Date;
  used_at: Date | null;
}

export interface MemLevel {
  id: number;
  creator_id: number;
  name: string;
  admin_named_at: Date | null;
  settings: string;
  price: number;
  status: 'pending' | 'published' | 'hidden' | 'removed';
  approved_at: Date | null;
  admin_hidden_at: Date | null;
  plays: number;
  unlocks: number;
  rating_sum: number;
  rating_count: number;
  earned: number;
  created_at: Date;
  updated_at: Date;
}

export interface MemPurchase {
  id: number;
  /** null: the account was deleted (ON DELETE SET NULL). */
  user_id: number | null;
  store: string;
  product_id: string;
  token_hash: string;
  purchase_token: string;
  order_id: string | null;
  coins: number;
  created_at: Date;
}

export interface MemCoinGrant {
  id: number;
  user_id: number;
  game: 'tarkib' | 'jaddeh';
  coins: number;
  admin_id: number | null;
  note: string | null;
  created_at: Date;
  delivered_at: Date | null;
  seen_at?: Date | null;
}

export interface MemTarkibCoinLog {
  id: number;
  user_id: number;
  op: string | null;
  delta: number;
  kind: 'win' | 'spend' | 'import' | 'admin_grant';
  ref: string | null;
  created_at: Date;
}

interface MemSession {
  token_hash: string;
  kind: string;
  subject_id: number;
  expires_at: Date;
}

export interface MemAdmin {
  id: number;
  username: string;
  password_hash: string;
  created_at: Date;
  last_login_at: Date | null;
}

interface MemRun {
  id: number;
  /** null: a guest's run (guest_hash). */
  user_id: number | null;
  guest_hash: string | null;
  level_id: string;
  car_id: string;
  started_at: Date;
  finished_at: Date | null;
  status: 'started' | 'finished' | 'rejected';
  distance: number | null;
  coins: number | null;
  bonus: number | null;
  credit: number | null;
  reason: string | null;
}

export interface MemClaim {
  user_id: number;
  claim_key: string;
  run_id: number | null;
  value: number;
  counted: number;
  created_at: Date;
  updated_at: Date;
}

interface MemBest {
  user_id: number;
  level_id: string;
  distance: number;
  car_id: string;
  run_id: number | null;
  updated_at: Date;
}

export interface MemChallenge {
  id: number;
  challenger_id: number;
  opponent_id: number;
  level_id: string;
  target: number;
  status: 'pending' | 'active' | 'finished' | 'declined' | 'cancelled' | 'expired';
  created_at: Date;
  accepted_at: Date | null;
  ends_at: Date;
  finished_at: Date | null;
  best: number | null;
  winner_id: number | null;
  counted: number;
}

export interface MemNotification {
  id: number;
  user_id: number;
  game: 'tarkib' | 'jaddeh';
  kind: string;
  actor_id: number | null;
  level_id: string | null;
  challenge_id: number | null;
  report_id: number | null;
  mine: number | null;
  theirs: number | null;
  flag: number;
  created_at: Date;
  read_at: Date | null;
  pushed_at: Date | null;
}

export interface MemReport {
  id: number;
  user_id: number;
  level_id: string | null;
  car_id: string | null;
  message: string;
  lang: 'en' | 'fa';
  device: string;
  status: 'open' | 'answered' | 'closed';
  answer: string | null;
  answered_at: Date | null;
  answered_by: number | null;
  created_at: Date;
}

export interface MemLevelReport {
  id: number;
  level_id: number;
  /** null: a guest, or an account deleted since. */
  user_id: number | null;
  reason: 'name' | 'maker' | 'other';
  message: string;
  lang: 'en' | 'fa';
  created_at: Date;
  closed_at: Date | null;
  closed_by: number | null;
}

export interface MemPushSubscription {
  id: number;
  user_id: number;
  game: 'tarkib' | 'jaddeh';
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: 'en' | 'fa';
  created_at: Date;
  updated_at: Date;
}

/** The kinds of notification that games from before bug reports don't get (LATER_KINDS in notifications.ts). */
const LATER_KINDS = ['report_answered', 'level_approved', 'level_refused'];

const duplicate = (): Error => Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
const p = (params: unknown[], i: number) => params[i];

export function memoryDb() {
  const db = new FakeDb();
  const users: MemUser[] = [];
  const sessions: MemSession[] = [];
  const admins: MemAdmin[] = [];
  const saves = new Map<number, { progress: string; revision: number; updated_at: Date }>();
  const runs: MemRun[] = [];
  const bests: MemBest[] = [];
  const codes: MemCode[] = [];
  const levels: MemLevel[] = [];
  const ratings: { level_id: number; user_id: number; stars: number; updated_at: Date }[] = [];
  const unlocks: { level_id: number; user_id: number; price: number; created_at: Date }[] = [];
  const purchases: MemPurchase[] = [];
  const wallet: { user_id: number; delta: number; kind: string; ref: string; created_at: Date }[] = [];
  const claims: MemClaim[] = [];
  const challenges: MemChallenge[] = [];
  const notifications: MemNotification[] = [];
  // AUTO_INCREMENT: ids aren't used again after a delete.
  let lastNotification = 0;
  const pushSubscriptions: MemPushSubscription[] = [];
  let lastPushSubscription = 0;
  const reports: MemReport[] = [];
  const levelReports: MemLevelReport[] = [];
  const passwordRequests: MemPasswordRequest[] = [];
  const coinGrants: MemCoinGrant[] = [];
  /** Tarkib's coins in each account, and every change to them. */
  const tarkibWallets = new Map<number, { coins: number; revision: number; updated_at: Date; synced_at: Date | null }>();
  const tarkibCoinLog: MemTarkibCoinLog[] = [];
  const time = (d: unknown) => (d as Date).getTime();
  const challengeById = (id: unknown) => challenges.find((c) => c.id === id);
  /** A challenge with its players' names, as challenges.ts selects it. */
  const challengeRow = (c: MemChallenge) => ({ ...c, challenger_name: userById(c.challenger_id)!.username, opponent_name: userById(c.opponent_id)!.username });
  const involves = (c: MemChallenge, userId: unknown) => c.challenger_id === userId || c.opponent_id === userId;
  const open = (c: MemChallenge) => c.status === 'pending' || c.status === 'active';
  const levelById = (id: unknown) => levels.find((l) => l.id === id);
  /** A race_levels row joined with its creator and the viewer's purchase and stars, as userlevels.ts selects it. */
  const levelRow = (l: MemLevel, viewer: number) => {
    const u = userById(l.creator_id)!;
    return {
      ...l,
      username: u.username,
      creator_banned: u.banned,
      unlocked: unlocks.some((k) => k.level_id === l.id && k.user_id === viewer) ? 1 : 0,
      my_stars: ratings.find((r) => r.level_id === l.id && r.user_id === viewer)?.stars ?? null,
    };
  };
  /** The levels a list query asks for (WHERE and ORDER BY from userlevels.ts), for the viewer in params[0]. */
  const levelList = (sql: string, params: unknown[]) => {
    const viewer = p(params, 0) as number;
    let rows = levels.map((l) => levelRow(l, viewer));
    if (sql.includes('l.creator_id = ?')) {
      rows = rows.filter((l) => l.creator_id === p(params, 2) && l.status !== 'removed');
      // A creator's profile: their listed levels only.
      if (sql.includes("l.status = 'published'")) rows = rows.filter((l) => l.status === 'published' && !l.creator_banned);
    }
    else if (sql.includes('k.user_id IS NOT NULL AND')) rows = rows.filter((l) => l.unlocked && l.status !== 'removed' && !l.creator_banned);
    else rows = rows.filter((l) => l.status === 'published' && !l.creator_banned);
    const score = (l: MemLevel) => (l.rating_sum + 9) / (l.rating_count + 3);
    if (sql.includes('ORDER BY (l.rating_sum')) rows.sort((a, b) => score(b) - score(a) || b.rating_count - a.rating_count || b.plays - a.plays || b.id - a.id);
    else if (sql.includes('ORDER BY l.approved_at DESC')) rows.sort((a, b) => time(b.approved_at) - time(a.approved_at) || b.id - a.id);
    else rows.sort((a, b) => b.id - a.id);
    return rows;
  };
  /** A race_levels row with its maker, as race-stats.ts selects it. */
  const adminLevelRow = (l: MemLevel) => {
    const u = userById(l.creator_id)!;
    return { ...l, username: u.username, creator_banned: u.banned, levels_banned_at: u.levels_banned_at ?? null };
  };
  /** The runs that count as plays: finished, and not a guest's. */
  const finished = () => runs.filter((r): r is MemRun & { user_id: number } => r.status === 'finished' && r.user_id !== null);
  const sum = (list: readonly (number | null)[]): number => list.reduce<number>((n, x) => n + (x ?? 0), 0);
  const latest = (list: readonly (Date | null)[]): Date | null => list.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);
  /** The saves' lists of the game's own levels (levels) or vehicles (owned), flat, as JSON_TABLE makes them; and one value of each save. */
  const progressOf = (x: { progress: string }) => JSON.parse(x.progress) as { bank?: number; selected?: string; owned?: string[]; levels?: string[] };
  const counted = (ids: readonly string[]) => [...new Set(ids)].map((id) => ({ id, n: ids.filter((x) => x === id).length }));
  /** A user as race-stats.ts selects Jaddeh's players, and what its WHERE looks at. */
  const jaddehRow = (u: MemUser) => {
    const mine = finished().filter((r) => r.user_id === u.id);
    const bought = purchases.filter((x) => x.user_id === u.id && x.store !== 'test');
    const challenged = challenges.filter((c) => c.challenger_id === u.id).length;
    const received = challenges.filter((c) => c.opponent_id === u.id).length;
    const made = levels.filter((l) => l.creator_id === u.id).length;
    return {
      row: {
        ...u,
        email: u.email ?? null,
        phone: u.phone ?? null,
        phone_verified_at: u.phone_verified_at ?? null,
        signup_game: u.signup_game ?? null,
        levels_banned_at: u.levels_banned_at ?? null,
        plays: mine.length,
        distance: sum(mine.map((r) => r.distance)),
        last_played_at: latest(mine.map((r) => r.finished_at)),
        levels: made,
        coins: saves.has(u.id) ? (progressOf(saves.get(u.id)!).bank ?? 0) : 0,
        coins_bought: sum(bought.map((x) => x.coins)),
        challenges_sent: challenged,
        challenges_received: received,
        challenges: challenged + received,
        challenges_won: challenges.filter((c) => c.winner_id === u.id).length,
      },
      player: u.signup_game === 'jaddeh' || saves.has(u.id) || mine.length > 0 || made > 0,
      bought: bought.length > 0,
    };
  };
  /** The players a list query asks for (its filter, then a search's params), in its order. */
  const jaddehPlayers = (sql: string, params: unknown[]) => {
    let list = users.map(jaddehRow).filter((x) => x.player);
    if (sql.includes('AND l.creator_id IS NOT NULL')) list = list.filter((x) => x.row.levels > 0);
    if (sql.includes('AND p.user_id IS NOT NULL')) list = list.filter((x) => x.bought);
    if (sql.includes('AND (cs.challenger_id IS NOT NULL')) list = list.filter((x) => x.row.challenges > 0);
    if (sql.includes('AND u.levels_banned_at IS NOT NULL')) list = list.filter((x) => x.row.levels_banned_at !== null);
    if (sql.includes('AND u.banned = 1')) list = list.filter((x) => x.row.banned === 1);
    if (sql.includes('AND u.created_at >= ?')) list = list.filter((x) => time(x.row.created_at) >= time(p(params, 0)));
    if (sql.includes('LIKE ?')) {
      const found = new Set(adminUsers(sql.replace(/u\.signup_game = 'jaddeh'/, ''), params).map((u) => u.id));
      list = list.filter((x) => found.has(x.row.id));
    }
    const rows = list.map((x) => x.row);
    const order = / ORDER BY (.*) LIMIT/.exec(sql)?.[1].split(', ') ?? [];
    const value = (r: (typeof rows)[number], key: string): number => {
      const v = (r as unknown as Record<string, unknown>)[key];
      return v instanceof Date ? v.getTime() : v === null ? -Infinity : (v as number);
    };
    return rows.sort((a, b) => {
      for (const part of order) {
        const [, key, way] = /^(?:u\.)?(\w+) (ASC|DESC)$/.exec(part)!;
        const d = value(a, key) === value(b, key) ? 0 : value(a, key) - value(b, key);
        if (d) return way === 'DESC' ? -d : d;
      }
      return 0;
    });
  };
  /** A bug report with its player's and admin's names, as reports.ts selects it. */
  const reportRow = (x: MemReport) => {
    const u = userById(x.user_id)!;
    return { ...x, username: u.username, banned: u.banned, admin_name: admins.find((a) => a.id === x.answered_by)?.username ?? null };
  };
  /** The reports about levels nobody has dealt with, but for a banned player's levels (level-checks.ts). */
  const openLevelReports = () => levelReports.filter((x) => !x.closed_at && !userById(levelById(x.level_id)!.creator_id)!.banned);
  /** An answer to a report, for the notification about it. */
  const answered = (id: number | null) => {
    const r = reports.find((x) => x.id === id);
    return { report_car: r?.car_id ?? null, report_message: r?.message ?? null, report_answer: r?.answer ?? null };
  };
  const purchaseRow = (x: MemPurchase) => ({ ...x, username: x.user_id === null ? null : (userById(x.user_id)?.username ?? null) });
  const changed = (n: number) => ({ insertId: 0, affectedRows: n });
  const userById = (id: unknown) => users.find((u) => u.id === id);
  /** A players' row as the admin panel selects it (routes/admin.ts; `runs` here are Jaddeh's, Tarkib's aren't kept). */
  const adminUserRow = (u: MemUser) => ({
    ...u,
    email: u.email ?? null,
    phone: u.phone ?? null,
    phone_verified_at: u.phone_verified_at ?? null,
    has_password: u.password_hash ? 1 : 0,
    password_reset_at: u.password_reset_at ?? null,
    signup_game: u.signup_game ?? null,
    runs: 0,
    wins: 0,
    race_runs: runs.filter((r) => r.user_id === u.id && r.status === 'finished').length,
    race_levels: levels.filter((l) => l.creator_id === u.id).length,
    race_save: saves.has(u.id) ? 1 : 0,
    race_coins: saves.has(u.id) ? ((JSON.parse(saves.get(u.id)!.progress) as { bank?: number }).bank ?? null) : null,
    tarkib_coins: tarkibWallets.get(u.id)?.coins ?? null,
    tarkib_synced_at: tarkibWallets.get(u.id)?.synced_at ?? null,
  });
  /**
   * The players an admin list asks for (`sql`, the query being answered): a search's params (three LIKEs, then maybe a
   * phone and an id), then maybe the game they signed up in.
   */
  const adminUsers = (sql: string, params: unknown[]) => {
    let list = users;
    let search = params;
    if (sql.includes('u.signup_game = ?')) {
      const game = search[search.length - 1];
      search = search.slice(0, -1);
      list = list.filter((u) => u.signup_game === game);
    }
    if (!sql.includes('LIKE ?')) return list;
    const text = String(p(search, 0)).slice(1, -1).replace(/\\(.)/g, '$1').toLowerCase();
    const rest = search.slice(3);
    return list.filter(
      (u) => u.username.toLowerCase().includes(text) || (u.email ?? '').includes(text) || (u.phone ?? '').includes(text) || rest.includes(u.phone) || rest.includes(u.id),
    );
  };
  /** The SQL of the query being answered (FakeDb records it just before calling the handler). */
  const currentSql = () => db.calls[db.calls.length - 1].sql;
  const boardRow = (b: MemBest) => ({ user_id: b.user_id, username: userById(b.user_id)!.username, distance: b.distance, car_id: b.car_id });
  const visible = (b: MemBest) => userById(b.user_id)?.banned === 0;

  db.on(/^SELECT 1 AS ok$/, [{ ok: 1 }])
    // ---- accounts
    .on(/^SELECT id, username, password_hash(, password_reset_at)?, team_id, banned, created_at FROM users WHERE username = \?$/, (params) =>
      users.filter((u) => u.username.toLowerCase() === String(p(params, 0)).toLowerCase()).map((u) => ({ ...u, password_reset_at: u.password_reset_at ?? null })),
    )
    .on(/^SELECT id, username, password_hash(, password_reset_at)?, team_id, banned, created_at FROM users WHERE email = \?$/, (params) =>
      users.filter((u) => u.email === p(params, 0)).map((u) => ({ ...u, password_reset_at: u.password_reset_at ?? null })),
    )
    // Accounts made with a username and a password (and a mobile number, if they gave one).
    .on(/^INSERT INTO users \(username, password_hash, phone, team_id, signup_game, created_at, last_seen_at\) VALUES \(\?, \?, \?, \?, \?, \?, \?\)$/, (params) => {
      const [username, hash, phone, teamId, game, created, seen] = params as [string, string, string | null, number | null, MemUser['signup_game'], Date, Date];
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw duplicate();
      const user: MemUser = {
        id: users.length + 1,
        username,
        password_hash: hash,
        email: null,
        phone,
        google_id: null,
        team_id: teamId,
        signup_game: game,
        banned: 0,
        created_at: created,
        last_seen_at: seen,
      };
      users.push(user);
      return { insertId: user.id, affectedRows: 1 };
    })
    // ---- account settings and forgotten passwords (routes/account.ts)
    .on(/^SELECT phone, phone_verified_at, password_hash, password_reset_at FROM users WHERE id = \?$/, (params) =>
      users
        .filter((u) => u.id === p(params, 0))
        .map((u) => ({ phone: u.phone ?? null, phone_verified_at: u.phone_verified_at ?? null, password_hash: u.password_hash, password_reset_at: u.password_reset_at ?? null })),
    )
    .on(/^UPDATE users SET phone = \?, phone_verified_at = NULL WHERE id = \?$/, (params) => {
      const u = userById(p(params, 1));
      if (u) Object.assign(u, { phone: p(params, 0), phone_verified_at: null });
      return changed(u ? 1 : 0);
    })
    .on(/^UPDATE users SET password_hash = \?, password_reset_at = (NULL|\?) WHERE id = \?$/, (params) => {
      const u = userById(params[params.length - 1]);
      if (u) Object.assign(u, { password_hash: p(params, 0), password_reset_at: params.length === 3 ? p(params, 1) : null });
      return changed(u ? 1 : 0);
    })
    .on(/^DELETE FROM sessions WHERE kind = 'user' AND subject_id = \?( AND token_hash <> \?)?$/, (params) => {
      const gone = sessions.filter((x) => x.kind === 'user' && x.subject_id === p(params, 0) && x.token_hash !== p(params, 1));
      for (const x of gone) sessions.splice(sessions.indexOf(x), 1);
      return changed(gone.length);
    })
    .on(/^SELECT id, banned FROM users WHERE username = \?$/, (params) =>
      users.filter((u) => u.username.toLowerCase() === String(p(params, 0)).toLowerCase()).map((u) => ({ id: u.id, banned: u.banned })),
    )
    .on(/^SELECT id FROM password_requests WHERE user_id = \? AND closed_at IS NULL$/, (params) =>
      passwordRequests.filter((r) => r.user_id === p(params, 0) && r.closed_at === null).map((r) => ({ id: r.id })),
    )
    .on(/^UPDATE password_requests SET phone = \?, created_at = \? WHERE id = \?$/, (params) => {
      const r = passwordRequests.find((x) => x.id === p(params, 2));
      if (r) Object.assign(r, { phone: p(params, 0), created_at: p(params, 1) });
      return changed(r ? 1 : 0);
    })
    .on(/^INSERT INTO password_requests \(user_id, phone, created_at\) VALUES \(\?, \?, \?\)$/, (params) => {
      const r: MemPasswordRequest = {
        id: passwordRequests.length + 1,
        user_id: p(params, 0) as number,
        phone: p(params, 1) as string,
        created_at: p(params, 2) as Date,
        closed_at: null,
        closed_by: null,
        outcome: null,
      };
      passwordRequests.push(r);
      return { insertId: r.id, affectedRows: 1 };
    })
    // ---- the admin panel's players and their forgotten passwords (routes/admin.ts; Tarkib's runs aren't kept here)
    .on(/^SELECT u\.id, u\.username, u\.email, u\.phone, u\.phone_verified_at, .* FROM users u( WHERE .*)? ORDER BY u\.created_at DESC, u\.id DESC LIMIT \? OFFSET \?$/, (params) => {
      const [limit, offset] = params.slice(-2) as number[];
      return adminUsers(currentSql(), params.slice(0, -2))
        .sort((a, b) => time(b.created_at) - time(a.created_at) || b.id - a.id)
        .slice(offset, offset + limit)
        .map(adminUserRow);
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM users u( WHERE .*)?$/, (params) => [{ n: adminUsers(currentSql(), params).length }])
    // ---- the players a challenge form suggests (routes/race-challenges.ts)
    .on(/^SELECT id, username FROM users WHERE username LIKE \? AND id <> \? AND banned = 0 ORDER BY .* LIMIT \d+$/, (params) => {
      const text = String(p(params, 0)).slice(1, -1).replace(/\\(.)/g, '$1').toLowerCase();
      const exact = String(p(params, 2)).toLowerCase();
      const limit = Number(/LIMIT (\d+)$/.exec(currentSql())![1]);
      const name = (u: MemUser) => u.username.toLowerCase();
      const seen = (u: MemUser) => (u.last_seen_at ? time(u.last_seen_at) : 0);
      return users
        .filter((u) => name(u).includes(text) && u.id !== p(params, 1) && u.banned === 0)
        .sort(
          (a, b) =>
            Number(name(b) === exact) - Number(name(a) === exact) ||
            Number(name(b).startsWith(text)) - Number(name(a).startsWith(text)) ||
            seen(b) - seen(a) ||
            a.username.localeCompare(b.username),
        )
        .slice(0, limit)
        .map((u) => ({ id: u.id, username: u.username }));
    })
    .on(/^SELECT u\.id, u\.username, u\.email, u\.phone, u\.phone_verified_at, .* FROM users u WHERE u\.id = \?$/, (params) =>
      users.filter((u) => u.id === p(params, 0)).map(adminUserRow),
    )
    .on(/^UPDATE users SET banned = (0|1) WHERE id = \?$/, (params) => {
      const u = userById(p(params, 0));
      if (u) u.banned = db.calls[db.calls.length - 1].sql.includes('banned = 1') ? 1 : 0;
      return changed(u ? 1 : 0);
    })
    .on(/^UPDATE password_requests SET closed_at = \?, closed_by = \?, outcome = 'reset' WHERE user_id = \? AND closed_at IS NULL$/, (params) => {
      const open = passwordRequests.filter((r) => r.user_id === p(params, 2) && r.closed_at === null);
      for (const r of open) Object.assign(r, { closed_at: p(params, 0), closed_by: p(params, 1), outcome: 'reset' });
      return changed(open.length);
    })
    .on(/^UPDATE password_requests SET closed_at = \?, closed_by = \?, outcome = 'dismissed' WHERE id = \? AND closed_at IS NULL$/, (params) => {
      const r = passwordRequests.find((x) => x.id === p(params, 2) && x.closed_at === null);
      if (r) Object.assign(r, { closed_at: p(params, 0), closed_by: p(params, 1), outcome: 'dismissed' });
      return changed(r ? 1 : 0);
    })
    .on(/^SELECT p\.id, p\.user_id, p\.phone, p\.created_at, u\.username, u\.phone AS account_phone, u\.banned FROM password_requests p JOIN users u ON u\.id = p\.user_id WHERE p\.closed_at IS NULL/, () =>
      passwordRequests
        .filter((r) => r.closed_at === null)
        .sort((a, b) => time(b.created_at) - time(a.created_at) || b.id - a.id)
        .map((r) => {
          const u = userById(r.user_id)!;
          return { id: r.id, user_id: r.user_id, phone: r.phone, created_at: r.created_at, username: u.username, account_phone: u.phone ?? null, banned: u.banned };
        }),
    )
    .on(/^SELECT id, username, banned, created_at FROM users WHERE id = \?$/, (params) => users.filter((u) => u.id === p(params, 0)).map((u) => ({ ...u })))
    .on(/^UPDATE users SET last_seen_at = \? WHERE id = \?$/, (params) => {
      const u = userById(p(params, 1));
      if (u) u.last_seen_at = p(params, 0) as Date;
      return { insertId: 0, affectedRows: u ? 1 : 0 };
    })
    .on(/^UPDATE users SET team_id = \? WHERE id = \?$/, (params) => {
      const u = userById(p(params, 1));
      if (u) u.team_id = p(params, 0) as number;
      return { insertId: 0, affectedRows: u ? 1 : 0 };
    })
    .on(/^INSERT INTO sessions \(token_hash, kind, subject_id, created_at, expires_at\)/, (params) => {
      sessions.push({ token_hash: p(params, 0) as string, kind: p(params, 1) as string, subject_id: p(params, 2) as number, expires_at: p(params, 4) as Date });
      return { insertId: 0, affectedRows: 1 };
    })
    .on(/FROM sessions s JOIN users u ON u.id = s.subject_id WHERE s.token_hash = \? AND s.kind = 'user' AND s.expires_at > \?$/, (params) => {
      const s = sessions.find((x) => x.token_hash === p(params, 0) && x.kind === 'user' && x.expires_at > (p(params, 1) as Date));
      const u = s && userById(s.subject_id);
      return u ? [{ ...u }] : [];
    })
    .on(/^DELETE FROM sessions WHERE token_hash = \? AND kind = \?$/, (params) => {
      const i = sessions.findIndex((x) => x.token_hash === p(params, 0) && x.kind === p(params, 1));
      if (i >= 0) sessions.splice(i, 1);
      return { insertId: 0, affectedRows: i >= 0 ? 1 : 0 };
    })
    // ---- admins (signing in; the panel's other pages need MySQL)
    .on(/^SELECT COUNT\(\*\) AS n FROM admins$/, () => [{ n: admins.length }])
    .on(/^INSERT INTO admins \(username, password_hash, created_at\) VALUES \(\?, \?, \?\)$/, (params) => {
      const admin: MemAdmin = { id: admins.length + 1, username: p(params, 0) as string, password_hash: p(params, 1) as string, created_at: p(params, 2) as Date, last_login_at: null };
      admins.push(admin);
      return { insertId: admin.id, affectedRows: 1 };
    })
    .on(/^SELECT id, username, password_hash, created_at, last_login_at FROM admins WHERE username = \?$/, (params) =>
      admins.filter((a) => a.username.toLowerCase() === String(p(params, 0)).toLowerCase()).map((a) => ({ ...a })),
    )
    .on(/^SELECT id, username, password_hash, created_at, last_login_at FROM admins WHERE id = \?$/, (params) =>
      admins.filter((a) => a.id === p(params, 0)).map((a) => ({ ...a })),
    )
    .on(/^UPDATE admins SET last_login_at = \? WHERE id = \?$/, (params) => {
      const a = admins.find((x) => x.id === p(params, 1));
      if (a) a.last_login_at = p(params, 0) as Date;
      return { insertId: 0, affectedRows: a ? 1 : 0 };
    })
    .on(/FROM sessions s JOIN admins a ON a.id = s.subject_id WHERE s.token_hash = \? AND s.kind = 'admin' AND s.expires_at > \?$/, (params) => {
      const s = sessions.find((x) => x.token_hash === p(params, 0) && x.kind === 'admin' && x.expires_at > (p(params, 1) as Date));
      const a = s && admins.find((x) => x.id === s.subject_id);
      return a ? [{ id: a.id, username: a.username }] : [];
    })
    // ---- sign-in codes (routes/codes.ts)
    .on(/^SELECT created_at FROM auth_codes WHERE channel = \? AND destination = \? AND created_at > \? ORDER BY created_at DESC$/, (params) =>
      codes
        .filter((c) => c.channel === p(params, 0) && c.destination === p(params, 1) && c.created_at > (p(params, 2) as Date))
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
        .map((c) => ({ created_at: c.created_at })),
    )
    .on(/^INSERT INTO auth_codes \(channel, destination, code_hash, challenge_hash, created_at, expires_at\)/, (params) => {
      const code: MemCode = {
        id: codes.length + 1,
        channel: p(params, 0) as string,
        destination: p(params, 1) as string,
        code_hash: p(params, 2) as string,
        challenge_hash: p(params, 3) as string,
        attempts: 0,
        created_at: p(params, 4) as Date,
        expires_at: p(params, 5) as Date,
        used_at: null,
      };
      codes.push(code);
      return { insertId: code.id, affectedRows: 1 };
    })
    .on(/^DELETE FROM auth_codes WHERE id = \?$/, (params) => {
      const i = codes.findIndex((c) => c.id === p(params, 0));
      if (i >= 0) codes.splice(i, 1);
      return changed(i >= 0 ? 1 : 0);
    })
    .on(/^SELECT id, code_hash, attempts, expires_at, used_at FROM auth_codes WHERE challenge_hash = \? AND channel = \? AND destination = \?$/, (params) =>
      codes.filter((c) => c.challenge_hash === p(params, 0) && c.channel === p(params, 1) && c.destination === p(params, 2)).map((c) => ({ ...c })),
    )
    .on(/^UPDATE auth_codes SET attempts = attempts \+ 1 WHERE id = \? AND attempts < \? AND used_at IS NULL$/, (params) => {
      const c = codes.find((x) => x.id === p(params, 0) && x.attempts < (p(params, 1) as number) && x.used_at === null);
      if (c) c.attempts++;
      return changed(c ? 1 : 0);
    })
    .on(/^UPDATE auth_codes SET attempts = attempts - 1 WHERE id = \? AND attempts > 0$/, (params) => {
      const c = codes.find((x) => x.id === p(params, 0) && x.attempts > 0);
      if (c) c.attempts--;
      return changed(c ? 1 : 0);
    })
    .on(/^UPDATE auth_codes SET used_at = \? WHERE id = \? AND used_at IS NULL$/, (params) => {
      const c = codes.find((x) => x.id === p(params, 1) && x.used_at === null);
      if (c) c.used_at = p(params, 0) as Date;
      return changed(c ? 1 : 0);
    })
    .on(/^SELECT id, username, team_id, banned, created_at(, google_id, password_hash)? FROM users WHERE (verified_phone|email|google_id) = \?$/, (params) => {
      const column = /WHERE (\w+)/.exec(db.calls[db.calls.length - 1].sql)![1] as 'verified_phone' | 'email' | 'google_id';
      const has = (u: MemUser) => (column === 'verified_phone' ? !!u.phone_verified_at && u.phone === p(params, 0) : u[column] === p(params, 0));
      return users.filter(has).map((u) => ({ ...u, google_id: u.google_id ?? null }));
    })
    .on(/^UPDATE users SET google_id = \? WHERE id = \? AND google_id IS NULL$/, (params) => {
      const u = users.find((x) => x.id === p(params, 1) && !x.google_id);
      if (u && users.some((x) => x.google_id === p(params, 0))) throw duplicate();
      if (u) u.google_id = p(params, 0) as string;
      return changed(u ? 1 : 0);
    })
    // Accounts made with a texted code (the number proved), and with Google.
    .on(/^INSERT INTO users \(username, password_hash, (phone, phone_verified_at|email, google_id), team_id, signup_game, created_at, last_seen_at\) VALUES \(\?, '', \?, \?, NULL, \?, \?, \?\)$/, (params) => {
      const google = db.calls[db.calls.length - 1].sql.includes('google_id');
      const [username, phone, email, googleId] = google ? [p(params, 0), null, p(params, 1), p(params, 2)] : [p(params, 0), p(params, 1), null, null];
      const [game, created, seen] = params.slice(-3) as [MemUser['signup_game'], Date, Date];
      const name = String(username);
      const provedHere = (u: MemUser) => !!phone && !!u.phone_verified_at && u.phone === phone;
      if (users.some((u) => u.username.toLowerCase() === name.toLowerCase() || (email && u.email === email) || provedHere(u) || (googleId && u.google_id === googleId)))
        throw duplicate();
      const user: MemUser = {
        id: users.length + 1,
        username: name,
        password_hash: '',
        email: email as string | null,
        phone: phone as string | null,
        phone_verified_at: google ? null : (p(params, 2) as Date),
        google_id: googleId as string | null,
        team_id: null,
        signup_game: game,
        banned: 0,
        created_at: created,
        last_seen_at: seen,
      };
      users.push(user);
      return { insertId: user.id, affectedRows: 1 };
    })
    // ---- Jaddeh in the admin panel (race-stats.ts, routes/admin-race.ts); before the players' queries, which look alike
    .on(/^SELECT l\.id, .* u\.levels_banned_at, .* FROM race_levels l JOIN users u ON u\.id = l\.creator_id WHERE l\.id IN \(\?(, \?)*\)$/, (params) =>
      levels.filter((l) => params.includes(l.id)).map(adminLevelRow),
    )
    .on(
      /^SELECT l\.id, .* u\.levels_banned_at, .* FROM race_levels l JOIN users u ON u\.id = l\.creator_id WHERE l\.status = 'pending' AND u\.banned = 0 ORDER BY l\.id LIMIT \?$/,
      (params) =>
        levels
          .map(adminLevelRow)
          .filter((l) => l.status === 'pending' && !l.creator_banned)
          .slice(0, p(params, 0) as number),
    )
    .on(
      /^SELECT l\.id, .* u\.levels_banned_at, .* FROM race_levels l JOIN users u ON u\.id = l\.creator_id( WHERE l\.(id|creator_id) = \?)?( ORDER BY l\.id DESC| FOR UPDATE)?$/,
      (params) => {
        const column = / WHERE l\.(id|creator_id) = /.exec(currentSql())?.[1] as 'id' | 'creator_id' | undefined;
        return levels
          .filter((l) => !column || l[column] === p(params, 0))
          .sort((a, b) => b.id - a.id)
          .map(adminLevelRow);
      },
    )
    .on(/^SELECT id, name FROM race_levels WHERE id IN \(\?(, \?)*\)$/, (params) => levels.filter((l) => params.includes(l.id)).map((l) => ({ id: l.id, name: l.name })))
    .on(/^UPDATE race_levels SET name = \?, admin_named_at = \?, updated_at = \? WHERE id = \?$/, (params) => {
      const l = levelById(p(params, 3));
      if (l) Object.assign(l, { name: p(params, 0), admin_named_at: p(params, 1), updated_at: p(params, 2) });
      return changed(l ? 1 : 0);
    })
    .on(/^UPDATE race_levels SET status = \?, approved_at = \?, admin_hidden_at = \?, updated_at = \? WHERE id = \?$/, (params) => {
      const l = levelById(p(params, 4));
      if (l) Object.assign(l, { status: p(params, 0), approved_at: p(params, 1), admin_hidden_at: p(params, 2), updated_at: p(params, 3) });
      return changed(l ? 1 : 0);
    })
    // ---- what admins check about players' levels (level-checks.ts)
    .on(/^UPDATE race_level_reports SET message = \?, lang = \?, created_at = \? WHERE level_id = \? AND user_id = \? AND reason = \? AND closed_at IS NULL$/, (params) => {
      const x = levelReports.find((r) => r.level_id === p(params, 3) && r.user_id === p(params, 4) && r.reason === p(params, 5) && !r.closed_at);
      if (x) Object.assign(x, { message: p(params, 0), lang: p(params, 1), created_at: p(params, 2) });
      return changed(x ? 1 : 0);
    })
    .on(/^INSERT INTO race_level_reports \(level_id, user_id, reason, message, lang, created_at\) VALUES \(\?, \?, \?, \?, \?, \?\)$/, (params) => {
      const [level_id, user_id, reason, message, lang, created_at] = params as [number, number | null, MemLevelReport['reason'], string, 'en' | 'fa', Date];
      const x: MemLevelReport = { id: levelReports.length + 1, level_id, user_id, reason, message, lang, created_at, closed_at: null, closed_by: null };
      levelReports.push(x);
      return { insertId: x.id, affectedRows: 1 };
    })
    .on(/^UPDATE race_level_reports SET closed_at = \?, closed_by = \? WHERE level_id = \? AND closed_at IS NULL( AND reason = \?)?$/, (params) => {
      const hit = levelReports.filter((r) => r.level_id === p(params, 2) && !r.closed_at && (params.length === 3 || r.reason === p(params, 3)));
      for (const x of hit) Object.assign(x, { closed_at: p(params, 0), closed_by: p(params, 1) });
      return changed(hit.length);
    })
    .on(
      /^SELECT p\.id, p\.level_id, p\.user_id, u\.username, u\.banned, .* FROM race_level_reports p LEFT JOIN users u .* LEFT JOIN admins a .* WHERE p\.level_id = \?( AND p\.closed_at IS NULL)? ORDER BY p\.id DESC LIMIT \?$/,
      (params) => {
        const open = currentSql().includes('AND p.closed_at IS NULL');
        return levelReports
          .filter((r) => r.level_id === p(params, 0) && (!open || !r.closed_at))
          .reverse()
          .slice(0, p(params, 1) as number)
          .map((r) => {
            const u = userById(r.user_id);
            return { ...r, username: u?.username ?? null, banned: u?.banned ?? null, admin_name: admins.find((a) => a.id === r.closed_by)?.username ?? null };
          });
      },
    )
    .on(
      /^SELECT p\.level_id, COUNT\(\*\) AS n FROM race_level_reports p JOIN race_levels l .* JOIN users m .* WHERE p\.closed_at IS NULL AND m\.banned = 0 GROUP BY p\.level_id ORDER BY MAX\(p\.id\) DESC LIMIT \?$/,
      (params) => {
        const list = openLevelReports().reverse();
        return [...new Set(list.map((r) => r.level_id))].slice(0, p(params, 0) as number).map((level_id) => ({ level_id, n: list.filter((r) => r.level_id === level_id).length }));
      },
    )
    .on(/^SELECT COUNT\(DISTINCT p\.level_id\) AS n FROM race_level_reports p JOIN race_levels l .* JOIN users m .* WHERE p\.closed_at IS NULL AND m\.banned = 0$/, () => [
      { n: new Set(openLevelReports().map((r) => r.level_id)).size },
    ])
    .on(/^SELECT COUNT\(\*\) AS n FROM race_levels l JOIN users m ON m\.id = l\.creator_id WHERE l\.status = 'pending' AND m\.banned = 0$/, () => [
      { n: levels.filter((l) => l.status === 'pending' && !userById(l.creator_id)!.banned).length },
    ])
    .on(
      /^SELECT r\.(level_id|car_id|user_id) AS id, COUNT\(\*\) AS plays, .* FROM race_runs r WHERE r\.status = 'finished' AND r\.user_id IS NOT NULL.* GROUP BY r\.\w+ ORDER BY plays DESC, last_played_at DESC( LIMIT \?)?$/,
      (params) => {
        const sql = currentSql();
        const column = /^SELECT r\.(\w+)/.exec(sql)![1] as 'level_id' | 'car_id' | 'user_id';
        const rest = [...params];
        const longest = rest.shift() as number;
        const limit = / LIMIT \?$/.test(sql) ? (rest.pop() as number) : Infinity;
        let list = finished();
        if (sql.includes('r.finished_at >= ?')) {
          const since = time(rest.shift());
          list = list.filter((r) => time(r.finished_at) >= since);
        }
        const onLevels = /r\.level_id IN \((.*?)\)/.exec(sql)?.[1].split(',').length ?? 0;
        if (onLevels) {
          const ids = rest.splice(0, onLevels);
          list = list.filter((r) => ids.includes(r.level_id));
        }
        if (sql.includes('r.user_id = ?')) {
          const user = rest.shift();
          list = list.filter((r) => r.user_id === user);
        }
        return [...new Set(list.map((r) => r[column]))]
          .map((id) => {
            const mine = list.filter((r) => r[column] === id);
            return {
              id,
              plays: mine.length,
              players: new Set(mine.map((r) => r.user_id)).size,
              distance: sum(mine.map((r) => r.distance)),
              seconds: sum(mine.map((r) => Math.min(longest, Math.floor((time(r.finished_at) - time(r.started_at)) / 1000)))),
              best: Math.max(...mine.map((r) => r.distance ?? 0)),
              last_played_at: latest(mine.map((r) => r.finished_at)),
            };
          })
          .sort((a, b) => b.plays - a.plays || time(b.last_played_at) - time(a.last_played_at))
          .slice(0, limit);
      },
    )
    .on(
      /^SELECT r\.id, r\.user_id, u\.username, r\.level_id, .* FROM race_runs r JOIN users u ON u\.id = r\.user_id WHERE r\.status = 'finished'( AND r\.(level_id|user_id) = \?)? ORDER BY r\.id DESC LIMIT \?$/,
      (params) => {
        const column = / AND r\.(level_id|user_id) = /.exec(currentSql())?.[1] as 'level_id' | 'user_id' | undefined;
        return finished()
          .filter((r) => !column || r[column] === p(params, 0))
          .sort((a, b) => b.id - a.id)
          .slice(0, params[params.length - 1] as number)
          .map((r) => ({ ...r, username: userById(r.user_id)!.username }));
      },
    )
    .on(/^SELECT r\.reason, COUNT\(\*\) AS n FROM race_runs r WHERE r\.status = 'finished' AND r\.user_id IS NOT NULL AND r\.level_id = \? GROUP BY r\.reason$/, (params) =>
      counted(
        finished()
          .filter((r) => r.level_id === p(params, 0))
          .map((r) => r.reason ?? ''),
      ).map(({ id, n }) => ({ reason: id || null, n })),
    )
    .on(/^SELECT t\.id, COUNT\(\*\) AS n FROM race_saves s, JSON_TABLE\(s\.progress, '\$\.(levels|owned)\[\*\]' COLUMNS \(id VARCHAR\(40\) PATH '\$'\)\) t GROUP BY t\.id$/, () => {
      const list = /'\$\.(levels|owned)/.exec(currentSql())![1] as 'levels' | 'owned';
      return counted([...saves.values()].flatMap((x) => progressOf(x)[list] ?? []));
    })
    .on(/^SELECT s\.progress->>'\$\.selected' AS id, COUNT\(\*\) AS n FROM race_saves s GROUP BY id$/, () => counted([...saves.values()].map((x) => progressOf(x).selected ?? '')))
    .on(
      /^SELECT u\.id, u\.username, k\.price, k\.created_at AS opened_at FROM race_level_unlocks k JOIN users u ON u\.id = k\.user_id WHERE k\.level_id = \? ORDER BY k\.created_at DESC LIMIT \?$/,
      (params) =>
        unlocks
          .filter((k) => k.level_id === p(params, 0))
          .sort((a, b) => time(b.created_at) - time(a.created_at))
          .slice(0, p(params, 1) as number)
          .map((k) => ({ id: k.user_id, username: userById(k.user_id)!.username, price: k.price, opened_at: k.created_at })),
    )
    .on(
      /^SELECT u\.id, u\.username, NULL AS price, NULL AS opened_at FROM race_saves s JOIN users u ON u\.id = s\.user_id WHERE JSON_CONTAINS\(s\.progress, JSON_QUOTE\(\?\), '\$\.levels'\) ORDER BY s\.updated_at DESC LIMIT \?$/,
      (params) =>
        [...saves]
          .filter(([, x]) => progressOf(x).levels?.includes(p(params, 0) as string))
          .sort(([, a], [, b]) => time(b.updated_at) - time(a.updated_at))
          .slice(0, p(params, 1) as number)
          .map(([id]) => ({ id, username: userById(id)!.username, price: null, opened_at: null })),
    )
    .on(/^SELECT id, username FROM users WHERE id IN \(\?(, \?)*\)$/, (params) => users.filter((u) => params.includes(u.id)).map((u) => ({ id: u.id, username: u.username })))
    .on(/^SELECT u\.id, u\.username, .* AS challenges_won FROM users u LEFT JOIN race_saves s .* WHERE u\.id = \?$/, (params) =>
      users.filter((u) => u.id === p(params, 0)).map((u) => jaddehRow(u).row),
    )
    .on(/^SELECT u\.id, u\.username, .* AS challenges_won FROM users u LEFT JOIN race_saves s .* ORDER BY .* LIMIT \? OFFSET \?$/, (params) => {
      const [limit, offset] = params.slice(-2) as number[];
      return jaddehPlayers(currentSql(), params.slice(0, -2)).slice(offset, offset + limit);
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM users u LEFT JOIN race_saves s /, (params) => [{ n: jaddehPlayers(currentSql(), params).length }])
    .on(/^SELECT levels_banned_at FROM users WHERE id = \?$/, (params) => users.filter((u) => u.id === p(params, 0)).map((u) => ({ levels_banned_at: u.levels_banned_at ?? null })))
    .on(/^UPDATE users SET levels_banned_at = \? WHERE id = \?$/, (params) => {
      const u = userById(p(params, 1));
      if (u) u.levels_banned_at = p(params, 0) as Date | null;
      return changed(u ? 1 : 0);
    })
    .on(/^SELECT k\.level_id, k\.price, k\.created_at FROM race_level_unlocks k WHERE k\.user_id = \? ORDER BY k\.created_at DESC LIMIT 200$/, (params) =>
      unlocks.filter((k) => k.user_id === p(params, 0)).sort((a, b) => time(b.created_at) - time(a.created_at)),
    )
    .on(/^SELECT t\.level_id, t\.stars, t\.updated_at FROM race_level_ratings t WHERE t\.user_id = \? ORDER BY t\.updated_at DESC LIMIT 200$/, (params) =>
      ratings.filter((r) => r.user_id === p(params, 0)).sort((a, b) => time(b.updated_at) - time(a.updated_at)),
    )
    .on(/^SELECT w\.delta, w\.kind, w\.ref, w\.created_at FROM race_wallet_log w WHERE w\.user_id = \? ORDER BY w\.id DESC LIMIT 100$/, (params) =>
      wallet.filter((w) => w.user_id === p(params, 0)).reverse(),
    )
    .on(/^SELECT w\.kind, COUNT\(\*\) AS n, SUM\(w\.delta\) AS coins FROM race_wallet_log w WHERE w\.kind <> 'purchase' GROUP BY w\.kind$/, () =>
      counted(wallet.filter((w) => w.kind !== 'purchase').map((w) => w.kind)).map(({ id, n }) => ({
        kind: id,
        n,
        coins: sum(wallet.filter((w) => w.kind === id).map((w) => w.delta)),
      })),
    )
    .on(/^SELECT COUNT\(\*\) AS n, SUM\(p\.coins\) AS coins, COUNT\(DISTINCT p\.user_id\) AS buyers FROM coin_purchases p WHERE p\.store <> 'test'$/, () => {
      const real = purchases.filter((x) => x.store !== 'test');
      return [{ n: real.length, coins: real.length ? sum(real.map((x) => x.coins)) : null, buyers: new Set(real.flatMap((x) => x.user_id ?? [])).size }];
    })
    .on(
      /^SELECT u\.id, u\.username, COUNT\(\*\) AS n, SUM\(p\.coins\) AS coins FROM coin_purchases p JOIN users u ON u\.id = p\.user_id WHERE p\.store <> 'test' GROUP BY u\.id, u\.username ORDER BY coins DESC, u\.id LIMIT 10$/,
      () =>
        users
          .map((u) => ({ u, mine: purchases.filter((x) => x.user_id === u.id && x.store !== 'test') }))
          .filter((x) => x.mine.length > 0)
          .map(({ u, mine }) => ({ id: u.id, username: u.username, n: mine.length, coins: sum(mine.map((x) => x.coins)) }))
          .sort((a, b) => b.coins - a.coins || a.id - b.id)
          .slice(0, 10),
    )
    .on(
      /^SELECT COUNT\(\*\) AS plays, COUNT\(DISTINCT r\.user_id\) AS players FROM race_runs r WHERE r\.status = 'finished' AND r\.user_id IS NOT NULL AND r\.finished_at >= \?$/,
      (params) => {
        const list = finished().filter((r) => time(r.finished_at) >= time(p(params, 0)));
        return [{ plays: list.length, players: new Set(list.map((r) => r.user_id)).size }];
      },
    )
    .on(/^SELECT COUNT\(DISTINCT r\.user_id\) AS n FROM race_runs r WHERE r\.status = 'finished'$/, () => [{ n: new Set(finished().map((r) => r.user_id)).size }])
    .on(
      /^SELECT DATE_FORMAT\(r\.finished_at \+ INTERVAL (\d+) MINUTE, '%Y-%m-%d'\) AS day, .* FROM race_runs r WHERE r\.status = 'finished' AND r\.user_id IS NOT NULL AND r\.finished_at >= \? GROUP BY day$/,
      (params) => {
        const shift = Number(/INTERVAL (\d+) MINUTE/.exec(currentSql())![1]) * 60_000;
        const list = finished()
          .filter((r) => time(r.finished_at) >= time(p(params, 0)))
          .map((r) => ({ day: new Date(time(r.finished_at) + shift).toISOString().slice(0, 10), user: r.user_id }));
        return counted(list.map((x) => x.day)).map(({ id, n }) => ({ day: id, plays: n, players: new Set(list.filter((x) => x.day === id).map((x) => x.user)).size }));
      },
    )
    .on(
      /^SELECT l\.status, COUNT\(\*\) AS n, SUM\(l\.admin_hidden_at IS NOT NULL\) AS by_admin, SUM\(l\.admin_hidden_at IS NOT NULL AND l\.approved_at IS NULL\) AS refused FROM race_levels l GROUP BY l\.status$/,
      () =>
        counted(levels.map((l) => l.status)).map(({ id, n }) => {
          const byAdmin = levels.filter((l) => l.status === id && l.admin_hidden_at);
          return { status: id, n, by_admin: byAdmin.length, refused: byAdmin.filter((l) => !l.approved_at).length };
        }),
    )
    .on(/^SELECT COUNT\(\*\) AS n, SUM\(c\.status IN \('pending', 'active'\)\) AS going FROM race_challenges c$/, () => [
      { n: challenges.length, going: challenges.filter(open).length },
    ])
    .on(
      /^SELECT c\.id, c\.challenger_id, .* FROM race_challenges c JOIN users a .* WHERE (c\.challenger_id = \? OR c\.opponent_id = \?|c\.level_id = \?) ORDER BY c\.id DESC LIMIT \?$/,
      (params) =>
        challenges
          .filter((c) => (params.length === 3 ? involves(c, p(params, 0)) : c.level_id === p(params, 0)))
          .sort((a, b) => b.id - a.id)
          .slice(0, params[params.length - 1] as number)
          .map(challengeRow),
    )
    // ---- bug reports (reports.ts)
    .on(/^INSERT INTO race_reports \(user_id, level_id, car_id, message, lang, device, created_at\) VALUES \(\?, \?, \?, \?, \?, \?, \?\)$/, (params) => {
      const [user_id, level_id, car_id, message, lang, device, created_at] = params as [number, string | null, string | null, string, 'en' | 'fa', string, Date];
      const x: MemReport = {
        id: reports.length + 1,
        user_id,
        level_id,
        car_id,
        message,
        lang,
        device,
        status: 'open',
        answer: null,
        answered_at: null,
        answered_by: null,
        created_at,
      };
      reports.push(x);
      return { insertId: x.id, affectedRows: 1 };
    })
    .on(/^SELECT r\.id, r\.user_id, .* FROM race_reports r JOIN users u ON u\.id = r\.user_id LEFT JOIN admins a ON a\.id = r\.answered_by WHERE r\.id = \?$/, (params) =>
      reports.filter((x) => x.id === p(params, 0)).map(reportRow),
    )
    .on(/^SELECT r\.id, r\.user_id, .* FROM race_reports r JOIN users u .*?( WHERE r\.(status|user_id|level_id) = \?)? ORDER BY r\.id DESC LIMIT \? OFFSET \?$/, (params) => {
      const column = / WHERE r\.(status|user_id|level_id) = /.exec(currentSql())?.[1] as 'status' | 'user_id' | 'level_id' | undefined;
      const [limit, offset] = params.slice(-2) as number[];
      return reports
        .filter((x) => !column || x[column] === p(params, 0))
        .sort((a, b) => b.id - a.id)
        .slice(offset, offset + limit)
        .map(reportRow);
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM race_reports r( WHERE r\.status = \?)?$/, (params) => [
      { n: reports.filter((x) => params.length === 0 || x.status === p(params, 0)).length },
    ])
    .on(/^UPDATE race_reports SET status = 'answered', answer = \?, answered_at = \?, answered_by = \? WHERE id = \?$/, (params) => {
      const x = reports.find((r) => r.id === p(params, 3));
      if (x) Object.assign(x, { status: 'answered', answer: p(params, 0), answered_at: p(params, 1), answered_by: p(params, 2) });
      return changed(x ? 1 : 0);
    })
    .on(/^UPDATE race_reports SET status = \? WHERE id = \?$/, (params) => {
      const x = reports.find((r) => r.id === p(params, 1));
      if (x) x.status = p(params, 0) as MemReport['status'];
      return changed(x ? 1 : 0);
    })
    .on(/^DELETE FROM notifications WHERE report_id = \?$/, (params) => {
      const gone = notifications.filter((n) => n.report_id === p(params, 0));
      for (const n of gone) notifications.splice(notifications.indexOf(n), 1);
      return changed(gone.length);
    })
    .on(/^SELECT p\.id, p\.user_id, u\.username, .* FROM coin_purchases p LEFT JOIN users u ON u\.id = p\.user_id( WHERE p\.store = \?)? ORDER BY p\.id DESC LIMIT \? OFFSET \?$/, (params) => {
      const byStore = db.calls[db.calls.length - 1].sql.includes('p.store = ?');
      const k = byStore ? 1 : 0;
      return purchases
        .filter((x) => !byStore || x.store === p(params, 0))
        .sort((a, b) => b.id - a.id)
        .slice(p(params, k + 1) as number, (p(params, k + 1) as number) + (p(params, k) as number))
        .map(purchaseRow);
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM coin_purchases p( WHERE p\.store = \?)?$/, (params) => [
      { n: purchases.filter((x) => params.length === 0 || x.store === p(params, 0)).length },
    ])
    .on(/^SELECT p\.store, COUNT\(\*\) AS n, SUM\(p\.coins\) AS coins FROM coin_purchases p GROUP BY p\.store$/, () => {
      const stores = [...new Set(purchases.map((x) => x.store))];
      return stores.map((store) => ({ store, n: purchases.filter((x) => x.store === store).length, coins: purchases.filter((x) => x.store === store).reduce((t, x) => t + x.coins, 0) }));
    })
    // ---- Road Atlas players' levels (userlevels.ts, routes/race-levels.ts)
    .on(/^SELECT l\.id, .* FROM race_levels l JOIN users u ON u\.id = l\.creator_id LEFT JOIN race_level_unlocks k .* WHERE l\.id = \?( FOR UPDATE)?$/, (params) => {
      const l = levelById(p(params, 2));
      return l ? [levelRow(l, p(params, 0) as number)] : [];
    })
    .on(/^SELECT l\.id, .* FROM race_levels l JOIN users u ON u\.id = l\.creator_id .* ORDER BY .* LIMIT \? OFFSET \?$/, (params) => {
      const sql = db.calls[db.calls.length - 1].sql;
      const limit = p(params, params.length - 2) as number;
      const offset = p(params, params.length - 1) as number;
      return levelList(sql, params).slice(offset, offset + limit);
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM race_levels l JOIN users u ON u\.id = l\.creator_id/, (params) => [{ n: levelList(db.calls[db.calls.length - 1].sql, params).length }])
    .on(/^SELECT COUNT\(\*\) AS total, SUM\(created_at > \?\) AS today FROM race_levels WHERE creator_id = \? AND status <> 'removed'$/, (params) => {
      const mine = levels.filter((l) => l.creator_id === p(params, 1) && l.status !== 'removed');
      return [{ total: mine.length, today: mine.filter((l) => l.created_at > (p(params, 0) as Date)).length }];
    })
    .on(/^INSERT INTO race_levels \(creator_id, name, settings, price, status, created_at, updated_at\) VALUES \(\?, \?, \?, \?, 'pending', \?, \?\)$/, (params) => {
      const level: MemLevel = {
        id: levels.length + 1,
        creator_id: p(params, 0) as number,
        name: p(params, 1) as string,
        admin_named_at: null,
        settings: p(params, 2) as string,
        price: p(params, 3) as number,
        status: 'pending',
        approved_at: null,
        admin_hidden_at: null,
        plays: 0,
        unlocks: 0,
        rating_sum: 0,
        rating_count: 0,
        earned: 0,
        created_at: p(params, 4) as Date,
        updated_at: p(params, 5) as Date,
      };
      levels.push(level);
      return { insertId: level.id, affectedRows: 1 };
    })
    .on(/^UPDATE race_levels SET name = \?, price = \?, status = \?, updated_at = \? WHERE id = \?$/, (params) => {
      const l = levelById(p(params, 4));
      if (l) Object.assign(l, { name: p(params, 0), price: p(params, 1), status: p(params, 2), updated_at: p(params, 3) });
      return changed(l ? 1 : 0);
    })
    .on(/^UPDATE race_levels SET plays = plays \+ 1 WHERE id = \?$/, (params) => {
      const l = levelById(p(params, 0));
      if (l) l.plays++;
      return changed(l ? 1 : 0);
    })
    .on(/^UPDATE race_levels SET unlocks = unlocks \+ 1, earned = earned \+ \? WHERE id = \?$/, (params) => {
      const l = levelById(p(params, 1));
      if (l) Object.assign(l, { unlocks: l.unlocks + 1, earned: l.earned + (p(params, 0) as number) });
      return changed(l ? 1 : 0);
    })
    .on(/^UPDATE race_levels SET rating_sum = rating_sum \+ \?(, rating_count = rating_count \+ 1)? WHERE id = \?$/, (params) => {
      const l = levelById(p(params, 1));
      if (l) {
        l.rating_sum += p(params, 0) as number;
        if (db.calls[db.calls.length - 1].sql.includes('rating_count')) l.rating_count++;
      }
      return changed(l ? 1 : 0);
    })
    .on(/^INSERT INTO race_level_unlocks \(level_id, user_id, price, created_at\)/, (params) => {
      if (unlocks.some((k) => k.level_id === p(params, 0) && k.user_id === p(params, 1))) throw duplicate();
      unlocks.push({ level_id: p(params, 0) as number, user_id: p(params, 1) as number, price: p(params, 2) as number, created_at: p(params, 3) as Date });
      return changed(1);
    })
    .on(/^SELECT stars FROM race_level_ratings WHERE level_id = \? AND user_id = \? FOR UPDATE$/, (params) =>
      ratings.filter((r) => r.level_id === p(params, 0) && r.user_id === p(params, 1)).map((r) => ({ stars: r.stars })),
    )
    .on(/^UPDATE race_level_ratings SET stars = \?, updated_at = \? WHERE level_id = \? AND user_id = \?$/, (params) => {
      const r = ratings.find((x) => x.level_id === p(params, 2) && x.user_id === p(params, 3));
      if (r) Object.assign(r, { stars: p(params, 0), updated_at: p(params, 1) });
      return changed(r ? 1 : 0);
    })
    .on(/^INSERT INTO race_level_ratings \(level_id, user_id, stars, updated_at\)/, (params) => {
      if (ratings.some((r) => r.level_id === p(params, 0) && r.user_id === p(params, 1))) throw duplicate();
      ratings.push({ level_id: p(params, 0) as number, user_id: p(params, 1) as number, stars: p(params, 2) as number, updated_at: p(params, 3) as Date });
      return changed(1);
    })
    .on(/^SELECT id FROM race_runs WHERE user_id = \? AND level_id = \? AND status = 'finished' LIMIT 1$/, (params) =>
      runs.filter((r) => r.user_id === p(params, 0) && r.level_id === p(params, 1) && r.status === 'finished').slice(0, 1).map((r) => ({ id: r.id })),
    )
    // ---- coins (wallet.ts, routes/race-store.ts)
    .on(/^INSERT INTO race_wallet_log \(user_id, delta, kind, ref, created_at\)/, (params) => {
      wallet.push({ user_id: p(params, 0) as number, delta: p(params, 1) as number, kind: p(params, 2) as string, ref: p(params, 3) as string, created_at: p(params, 4) as Date });
      return changed(1);
    })
    // ---- the coins a save brings (race-coins.ts)
    .on(
      /^SELECT COALESCE\(SUM\(CASE WHEN kind = 'offline_run' AND created_at > \? THEN delta ELSE 0 END\), 0\) AS offline, COALESCE\(SUM\(CASE WHEN kind = 'carried' THEN delta ELSE 0 END\), 0\) AS carried FROM race_wallet_log WHERE user_id = \? AND kind IN \('offline_run', 'carried'\)$/,
      (params) => {
        const mine = wallet.filter((w) => w.user_id === p(params, 1));
        return [
          {
            offline: sum(mine.filter((w) => w.kind === 'offline_run' && time(w.created_at) > time(p(params, 0))).map((w) => w.delta)),
            carried: sum(mine.filter((w) => w.kind === 'carried').map((w) => w.delta)),
          },
        ];
      },
    )
    .on(/^SELECT value, counted FROM race_claims WHERE user_id = \? AND claim_key = \?$/, (params) =>
      claims.filter((c) => c.user_id === p(params, 0) && c.claim_key === p(params, 1)).map((c) => ({ value: c.value, counted: c.counted })),
    )
    .on(/^SELECT claim_key FROM race_claims WHERE run_id = \?$/, (params) => claims.filter((c) => c.run_id === p(params, 0)).map((c) => ({ claim_key: c.claim_key })))
    .on(/^SELECT claim_key, value, counted FROM race_claims WHERE user_id = \? AND claim_key IN \(\?(, \?)*\)$/, (params) =>
      claims.filter((c) => c.user_id === p(params, 0) && params.slice(1).includes(c.claim_key)).map((c) => ({ claim_key: c.claim_key, value: c.value, counted: c.counted })),
    )
    .on(/^INSERT INTO race_claims \(user_id, claim_key, run_id, value, counted, created_at, updated_at\) VALUES \(\?, \?, \?, \?, \?, \?, \?\)$/, (params) => {
      const [user_id, claim_key, run_id, value, count, created_at, updated_at] = params as [number, string, number | null, number, number, Date, Date];
      if (claims.some((c) => (c.user_id === user_id && c.claim_key === claim_key) || (run_id !== null && c.run_id === run_id))) throw duplicate();
      claims.push({ user_id, claim_key, run_id, value, counted: count, created_at, updated_at });
      return changed(1);
    })
    .on(/^UPDATE race_claims SET counted = counted \+ \?, updated_at = \? WHERE user_id = \? AND claim_key = \?$/, (params) => {
      const c = claims.find((x) => x.user_id === p(params, 2) && x.claim_key === p(params, 3));
      if (c) Object.assign(c, { counted: c.counted + (p(params, 0) as number), updated_at: p(params, 1) });
      return changed(c ? 1 : 0);
    })
    .on(/^SELECT settings FROM race_levels WHERE id = \?$/, (params) => levels.filter((l) => l.id === p(params, 0)).map((l) => ({ settings: l.settings })))
    .on(/^SELECT id, credit FROM race_runs WHERE user_id = \? AND credit > 0 ORDER BY id FOR UPDATE$/, (params) =>
      runs.filter((r) => r.user_id === p(params, 0) && (r.credit ?? 0) > 0).map((r) => ({ id: r.id, credit: r.credit })),
    )
    .on(/^UPDATE race_runs SET credit = (0|credit - \?) WHERE id = \?$/, (params) => {
      const r = runs.find((x) => x.id === params[params.length - 1]);
      if (r) r.credit = params.length === 2 ? (r.credit ?? 0) - (p(params, 0) as number) : 0;
      return changed(r ? 1 : 0);
    })
    // ---- coins admins give (routes/admin.ts), and Tarkib's coins in each account (tarkib-coins.ts)
    .on(/^INSERT INTO coin_grants \(user_id, game, coins, admin_id, note, created_at, delivered_at\) VALUES \(\?, \?, \?, \?, \?, \?, \?\)$/, (params) => {
      const [user_id, game, coins, admin_id, note, created_at, delivered_at] = params as [number, MemCoinGrant['game'], number, number | null, string | null, Date, Date | null];
      const g: MemCoinGrant = { id: coinGrants.length + 1, user_id, game, coins, admin_id, note, created_at, delivered_at, seen_at: null };
      coinGrants.push(g);
      return { insertId: g.id, affectedRows: 1 };
    })
    .on(/^UPDATE coin_grants SET seen_at = \? WHERE user_id = \? AND game = 'tarkib' AND seen_at IS NULL AND id IN \(\?(, \?)*\)$/, (params) => {
      const [at, userId, ...ids] = params as [Date, number, ...number[]];
      const hit = coinGrants.filter((g) => g.user_id === userId && g.game === 'tarkib' && !g.seen_at && ids.includes(g.id));
      for (const g of hit) g.seen_at = at;
      return changed(hit.length);
    })
    .on(/^SELECT id, coins FROM coin_grants WHERE user_id = \? AND game = 'tarkib' AND seen_at IS NULL ORDER BY id LIMIT (\d+)$/, (params) =>
      coinGrants
        .filter((g) => g.user_id === p(params, 0) && g.game === 'tarkib' && !g.seen_at)
        .slice(0, Number(/LIMIT (\d+)$/.exec(currentSql())![1]))
        .map((g) => ({ id: g.id, coins: g.coins })),
    )
    .on(/^INSERT INTO tarkib_wallets \(user_id, coins, revision, updated_at\) VALUES \(\?, 0, 0, \?\) ON DUPLICATE KEY UPDATE user_id = user_id$/, (params) => {
      const id = p(params, 0) as number;
      if (tarkibWallets.has(id)) return changed(0);
      tarkibWallets.set(id, { coins: 0, revision: 0, updated_at: p(params, 1) as Date, synced_at: null });
      return changed(1);
    })
    .on(/^SELECT coins, revision FROM tarkib_wallets WHERE user_id = \? FOR UPDATE$/, (params) => {
      const w = tarkibWallets.get(p(params, 0) as number);
      return w ? [{ coins: w.coins, revision: w.revision }] : [];
    })
    .on(/^SELECT coins FROM tarkib_wallets WHERE user_id = \?$/, (params) => {
      const w = tarkibWallets.get(p(params, 0) as number);
      return w ? [{ coins: w.coins }] : [];
    })
    .on(/^UPDATE tarkib_wallets SET coins = \?, revision = \?, updated_at = \?(, synced_at = \?)? WHERE user_id = \?$/, (params) => {
      const w = tarkibWallets.get(params[params.length - 1] as number);
      if (!w) return changed(0);
      Object.assign(w, { coins: p(params, 0), revision: p(params, 1), updated_at: p(params, 2) }, params.length === 5 ? { synced_at: p(params, 3) } : {});
      return changed(1);
    })
    .on(/^UPDATE tarkib_wallets SET synced_at = \? WHERE user_id = \?$/, (params) => {
      const w = tarkibWallets.get(p(params, 1) as number);
      if (w) w.synced_at = p(params, 0) as Date;
      return changed(w ? 1 : 0);
    })
    .on(/^INSERT INTO tarkib_coin_log \(user_id, op, delta, kind, ref, created_at\) VALUES \(\?, (NULL|\?), \?, \?, \?, \?\)$/, (params) => {
      const server = params.length === 5;
      const [user_id, op, delta, kind, ref, created_at] = (server ? [params[0], null, ...params.slice(1)] : params) as [
        number,
        string | null,
        number,
        MemTarkibCoinLog['kind'],
        string | null,
        Date,
      ];
      if (op !== null && tarkibCoinLog.some((l) => l.user_id === user_id && l.op === op)) throw duplicate();
      const row: MemTarkibCoinLog = { id: tarkibCoinLog.length + 1, user_id, op, delta, kind, ref, created_at };
      tarkibCoinLog.push(row);
      return { insertId: row.id, affectedRows: 1 };
    })
    .on(/^SELECT op FROM tarkib_coin_log WHERE user_id = \? AND op IN \(\?(, \?)*\)$/, (params) => {
      const [userId, ...ops] = params as [number, ...string[]];
      return tarkibCoinLog.filter((l) => l.user_id === userId && l.op !== null && ops.includes(l.op)).map((l) => ({ op: l.op }));
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM tarkib_coin_log WHERE user_id = \? AND kind = 'win' AND op IS NOT NULL AND delta > 0 AND created_at > \?$/, (params) => [
      { n: tarkibCoinLog.filter((l) => l.user_id === p(params, 0) && l.kind === 'win' && l.op !== null && l.delta > 0 && time(l.created_at) > time(p(params, 1))).length },
    ])
    // Tarkib's runs aren't kept here: a win the game sends is for a run the server never finished.
    .on(/^SELECT status FROM runs WHERE id = \? AND user_id = \?$/, [])
    .on(/^SELECT user_id FROM coin_purchases WHERE store = \? AND token_hash = \?$/, (params) =>
      purchases.filter((x) => x.store === p(params, 0) && x.token_hash === p(params, 1)).map((x) => ({ user_id: x.user_id })),
    )
    .on(/^INSERT INTO coin_purchases \(user_id, store, product_id, token_hash, purchase_token, order_id, coins, created_at\)/, (params) => {
      if (purchases.some((x) => x.store === p(params, 1) && x.token_hash === p(params, 3))) throw duplicate();
      const row: MemPurchase = {
        id: purchases.length + 1,
        user_id: p(params, 0) as number,
        store: p(params, 1) as string,
        product_id: p(params, 2) as string,
        token_hash: p(params, 3) as string,
        purchase_token: p(params, 4) as string,
        order_id: p(params, 5) as string | null,
        coins: p(params, 6) as number,
        created_at: p(params, 7) as Date,
      };
      purchases.push(row);
      return { insertId: row.id, affectedRows: 1 };
    })
    .on(/^SELECT level_id, best_score, stars, best_seconds FROM level_bests WHERE user_id = \?/, [])
    // ---- Road Atlas saves
    .on(/^SELECT progress, revision(, updated_at)? FROM race_saves WHERE user_id = \?( FOR UPDATE)?$/, (params) => {
      const s = saves.get(p(params, 0) as number);
      return s ? [{ ...s }] : [];
    })
    .on(/^UPDATE race_saves SET progress = \?, revision = \?, updated_at = \? WHERE user_id = \?$/, (params) => {
      saves.set(p(params, 3) as number, { progress: p(params, 0) as string, revision: p(params, 1) as number, updated_at: p(params, 2) as Date });
      return { insertId: 0, affectedRows: 1 };
    })
    .on(/^INSERT INTO race_saves \(user_id, progress, revision, updated_at\) VALUES \(\?, \?, 0, \?\) ON DUPLICATE KEY UPDATE user_id = user_id$/, (params) => {
      const id = p(params, 0) as number;
      if (saves.has(id)) return changed(0);
      saves.set(id, { progress: p(params, 1) as string, revision: 0, updated_at: p(params, 2) as Date });
      return changed(1);
    })
    // ---- Road Atlas runs
    .on(/^INSERT INTO race_runs \(user_id, guest_hash, level_id, car_id, started_at, status\) VALUES \(\?, \?, \?, \?, \?, 'started'\)$/, (params) => {
      const [user_id, guest_hash, level_id, car_id, started_at] = params as [number | null, string | null, string, string, Date];
      const run: MemRun = {
        id: runs.length + 1,
        user_id,
        guest_hash,
        level_id,
        car_id,
        started_at,
        finished_at: null,
        status: 'started',
        distance: null,
        coins: null,
        bonus: null,
        credit: null,
        reason: null,
      };
      runs.push(run);
      return { insertId: run.id, affectedRows: 1 };
    })
    .on(
      /^SELECT id, user_id, guest_hash, level_id, car_id, started_at, finished_at, status, distance, coins, bonus, credit FROM race_runs WHERE id = \?( FOR UPDATE)?$/,
      (params) => runs.filter((r) => r.id === p(params, 0)).map((r) => ({ ...r })),
    )
    .on(/^UPDATE race_runs SET status = 'rejected', finished_at = \?, distance = \?, coins = \?, bonus = \?, reason = \? WHERE id = \? AND status = 'started'$/, (params) => {
      const [finished_at, distance, coins, bonus, reason, id] = params;
      const r = runs.find((x) => x.id === id && x.status === 'started');
      if (r) Object.assign(r, { status: 'rejected', finished_at, distance, coins, bonus, reason });
      return changed(r ? 1 : 0);
    })
    .on(
      /^UPDATE race_runs SET status = 'finished', finished_at = \?, distance = \?, coins = \?, bonus = \?, credit = \?, reason = \? WHERE id = \? AND status = 'started'$/,
      (params) => {
        const [finished_at, distance, coins, bonus, credit, reason, id] = params;
        const r = runs.find((x) => x.id === id && x.status === 'started');
        if (r) Object.assign(r, { status: 'finished', finished_at, distance, coins, bonus, credit, reason });
        return changed(r ? 1 : 0);
      },
    )
    .on(/^UPDATE race_runs SET user_id = \? WHERE id = \? AND user_id IS NULL$/, (params) => {
      const r = runs.find((x) => x.id === p(params, 1) && x.user_id === null);
      if (r) r.user_id = p(params, 0) as number;
      return changed(r ? 1 : 0);
    })
    // ---- Road Atlas bests and leaderboards
    .on(/^SELECT distance FROM race_bests WHERE user_id = \? AND level_id = \?$/, (params) =>
      bests.filter((b) => b.user_id === p(params, 0) && b.level_id === p(params, 1)).map((b) => ({ distance: b.distance })),
    )
    .on(/^SELECT distance, run_id FROM race_bests WHERE user_id = \? AND level_id = \?( FOR UPDATE)?$/, (params) =>
      bests.filter((b) => b.user_id === p(params, 0) && b.level_id === p(params, 1)).map((b) => ({ distance: b.distance, run_id: b.run_id })),
    )
    .on(/^UPDATE race_bests SET distance = \?, car_id = \?, run_id = \?, updated_at = \? WHERE user_id = \? AND level_id = \?$/, (params) => {
      const b = bests.find((x) => x.user_id === p(params, 4) && x.level_id === p(params, 5));
      if (b) Object.assign(b, { distance: p(params, 0), car_id: p(params, 1), run_id: p(params, 2), updated_at: p(params, 3) });
      return { insertId: 0, affectedRows: b ? 1 : 0 };
    })
    .on(
      /^INSERT INTO race_bests \(user_id, level_id, distance, car_id, run_id, updated_at\) VALUES \(\?, \?, \?, \?, \?, \?\) ON DUPLICATE KEY UPDATE user_id = user_id$/,
      (params) => {
        if (bests.some((x) => x.user_id === p(params, 0) && x.level_id === p(params, 1))) return changed(0);
        bests.push({
          user_id: p(params, 0) as number,
          level_id: p(params, 1) as string,
          distance: p(params, 2) as number,
          car_id: p(params, 3) as string,
          run_id: p(params, 4) as number,
          updated_at: p(params, 5) as Date,
        });
        return { insertId: 0, affectedRows: 1 };
      },
    )
    .on(/^SELECT COUNT\(\*\) AS ahead FROM race_bests b JOIN users u ON u.id = b.user_id WHERE b.level_id = \? AND u.banned = 0 AND b.distance > \?$/, (params) => [
      { ahead: bests.filter((b) => visible(b) && b.level_id === p(params, 0) && b.distance > (p(params, 1) as number)).length },
    ])
    .on(/FROM race_bests b JOIN users u ON u.id = b.user_id WHERE b.level_id = \? AND u.banned = 0 ORDER BY b.distance DESC, b.updated_at ASC, b.user_id ASC LIMIT \?$/, (params) =>
      bests
        .filter((b) => visible(b) && b.level_id === p(params, 0))
        .sort((a, b) => b.distance - a.distance || a.updated_at.getTime() - b.updated_at.getTime() || a.user_id - b.user_id)
        .slice(0, p(params, 1) as number)
        .map(boardRow),
    )
    .on(/FROM race_bests b JOIN users u ON u.id = b.user_id WHERE b.user_id = \? AND b.level_id = \?$/, (params) =>
      bests.filter((b) => b.user_id === p(params, 0) && b.level_id === p(params, 1)).map(boardRow),
    )
    .on(/^SELECT level_id, distance FROM race_bests WHERE user_id = \? ORDER BY updated_at DESC$/, (params) =>
      bests
        .filter((b) => b.user_id === p(params, 0))
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())
        .map((b) => ({ level_id: b.level_id, distance: b.distance })),
    )
    // ---- challenges between players (challenges.ts, routes/race-challenges.ts)
    .on(/^INSERT INTO race_challenges \(challenger_id, opponent_id, level_id, target, status, created_at, ends_at\) VALUES \(\?, \?, \?, \?, 'pending', \?, \?\)$/, (params) => {
      const c: MemChallenge = {
        id: challenges.length + 1,
        challenger_id: p(params, 0) as number,
        opponent_id: p(params, 1) as number,
        level_id: p(params, 2) as string,
        target: p(params, 3) as number,
        status: 'pending',
        created_at: p(params, 4) as Date,
        accepted_at: null,
        ends_at: p(params, 5) as Date,
        finished_at: null,
        best: null,
        winner_id: null,
        counted: 0,
      };
      challenges.push(c);
      return { insertId: c.id, affectedRows: 1 };
    })
    .on(/^SELECT c\.id, c\.challenger_id, .* FROM race_challenges c JOIN users a ON a\.id = c\.challenger_id JOIN users b ON b\.id = c\.opponent_id WHERE c\.id = \?$/, (params) =>
      challenges.filter((c) => c.id === p(params, 0)).map(challengeRow),
    )
    .on(
      /^SELECT c\.id, c\.challenger_id, .* FROM race_challenges c JOIN users a ON a\.id = c\.challenger_id JOIN users b ON b\.id = c\.opponent_id WHERE \(c\.challenger_id = \? OR c\.opponent_id = \?\) AND \(c\.status IN \('pending', 'active'\) OR c\.finished_at > \?\) ORDER BY c\.id DESC LIMIT 50$/,
      (params) =>
        challenges
          .filter((c) => involves(c, p(params, 0)) && (open(c) || (c.finished_at !== null && c.finished_at.getTime() > time(p(params, 2)))))
          .sort((a, b) => b.id - a.id)
          .slice(0, 50)
          .map(challengeRow),
    )
    .on(
      /^SELECT id, challenger_id, opponent_id, level_id, target, status, ends_at, best FROM race_challenges WHERE status IN \('pending', 'active'\) AND ends_at <= \? AND \(challenger_id = \? OR opponent_id = \?\)$/,
      (params) =>
        challenges
          .filter((c) => open(c) && c.ends_at.getTime() <= time(p(params, 0)) && involves(c, p(params, 1)))
          .map(({ id, challenger_id, opponent_id, level_id, target, status, ends_at, best }) => ({ id, challenger_id, opponent_id, level_id, target, status, ends_at, best })),
    )
    .on(/^UPDATE race_challenges SET status = 'expired', finished_at = ends_at WHERE id = \? AND status = 'pending'$/, (params) => {
      const c = challengeById(p(params, 0));
      if (!c || c.status !== 'pending') return changed(0);
      Object.assign(c, { status: 'expired', finished_at: c.ends_at });
      return changed(1);
    })
    .on(/^UPDATE race_challenges SET status = 'finished', winner_id = challenger_id, finished_at = ends_at WHERE id = \? AND status = 'active'$/, (params) => {
      const c = challengeById(p(params, 0));
      if (!c || c.status !== 'active') return changed(0);
      Object.assign(c, { status: 'finished', winner_id: c.challenger_id, finished_at: c.ends_at });
      return changed(1);
    })
    .on(/^UPDATE race_challenges SET status = 'finished', winner_id = opponent_id, finished_at = \?, best = \? WHERE id = \? AND status = 'active'$/, (params) => {
      const c = challengeById(p(params, 2));
      if (!c || c.status !== 'active') return changed(0);
      Object.assign(c, { status: 'finished', winner_id: c.opponent_id, finished_at: p(params, 0), best: p(params, 1) });
      return changed(1);
    })
    .on(/^SELECT COUNT\(\*\) AS n, SUM\(challenger_id = \? OR opponent_id = \?\) AS pair FROM race_challenges WHERE winner_id = \? AND counted = 1 AND finished_at > \?$/, (params) => {
      const won = challenges.filter((c) => c.winner_id === p(params, 2) && c.counted === 1 && c.finished_at !== null && c.finished_at.getTime() > time(p(params, 3)));
      return [{ n: won.length, pair: won.length ? won.filter((c) => involves(c, p(params, 0))).length : null }];
    })
    .on(/^UPDATE race_challenges SET counted = 1 WHERE id = \?$/, (params) => {
      const c = challengeById(p(params, 0));
      if (c) c.counted = 1;
      return changed(c ? 1 : 0);
    })
    .on(/^SELECT COUNT\(\*\) AS n FROM race_challenges WHERE winner_id = \? AND counted = 1$/, (params) => [
      { n: challenges.filter((c) => c.winner_id === p(params, 0) && c.counted === 1).length },
    ])
    .on(/^SELECT winner_id, COUNT\(\*\) AS n FROM race_challenges WHERE counted = 1 AND winner_id IN \((\?(?:, \?)*)\) GROUP BY winner_id$/, (params) => {
      const wins = new Map<unknown, number>();
      for (const c of challenges) if (c.counted === 1 && params.includes(c.winner_id)) wins.set(c.winner_id, (wins.get(c.winner_id) ?? 0) + 1);
      return [...wins].map(([winner_id, n]) => ({ winner_id, n }));
    })
    .on(/^UPDATE race_challenges SET best = \? WHERE id = \?$/, (params) => {
      const c = challengeById(p(params, 1));
      if (c) c.best = p(params, 0) as number;
      return changed(c ? 1 : 0);
    })
    .on(
      /^SELECT c\.id, c\.challenger_id, a\.username AS challenger_name, c\.target, c\.best FROM race_challenges c JOIN users a ON a\.id = c\.challenger_id WHERE c\.opponent_id = \? AND c\.level_id = \? AND c\.status = 'active' AND c\.accepted_at <= \? AND c\.ends_at > \?$/,
      (params) =>
        challenges
          .filter(
            (c) =>
              c.opponent_id === p(params, 0) &&
              c.level_id === p(params, 1) &&
              c.status === 'active' &&
              c.accepted_at !== null &&
              c.accepted_at.getTime() <= time(p(params, 2)) &&
              c.ends_at.getTime() > time(p(params, 3)),
          )
          .map((c) => ({ id: c.id, challenger_id: c.challenger_id, challenger_name: userById(c.challenger_id)!.username, target: c.target, best: c.best })),
    )
    .on(/^SELECT id FROM race_challenges WHERE opponent_id = \? AND level_id = \? AND status = 'active' AND ends_at > \? LIMIT 1$/, (params) =>
      challenges
        .filter((c) => c.opponent_id === p(params, 0) && c.level_id === p(params, 1) && c.status === 'active' && c.ends_at.getTime() > time(p(params, 2)))
        .slice(0, 1)
        .map((c) => ({ id: c.id })),
    )
    .on(
      /^SELECT id FROM race_challenges WHERE status IN \('pending', 'active'\) AND \(\(challenger_id = \? AND opponent_id = \?\) OR \(challenger_id = \? AND opponent_id = \?\)\) LIMIT 1$/,
      (params) =>
        challenges
          .filter((c) => open(c) && ((c.challenger_id === p(params, 0) && c.opponent_id === p(params, 1)) || (c.challenger_id === p(params, 2) && c.opponent_id === p(params, 3))))
          .slice(0, 1)
          .map((c) => ({ id: c.id })),
    )
    .on(/^SELECT COUNT\(\*\) AS n FROM race_challenges WHERE challenger_id = \? AND status IN \('pending', 'active'\)$/, (params) => [
      { n: challenges.filter((c) => c.challenger_id === p(params, 0) && open(c)).length },
    ])
    .on(/^UPDATE race_challenges SET status = 'active', accepted_at = \?, ends_at = \? WHERE id = \? AND status = 'pending' AND opponent_id = \?$/, (params) => {
      const c = challengeById(p(params, 2));
      if (!c || c.status !== 'pending' || c.opponent_id !== p(params, 3)) return changed(0);
      Object.assign(c, { status: 'active', accepted_at: p(params, 0), ends_at: p(params, 1) });
      return changed(1);
    })
    .on(/^UPDATE race_challenges SET status = \?, finished_at = \? WHERE id = \? AND status = 'pending' AND (challenger_id|opponent_id) = \?$/, (params) => {
      const sql = db.calls[db.calls.length - 1].sql;
      const c = challengeById(p(params, 2));
      const who = sql.includes('AND challenger_id = ?') ? c?.challenger_id : c?.opponent_id;
      if (!c || c.status !== 'pending' || who !== p(params, 3)) return changed(0);
      Object.assign(c, { status: p(params, 0), finished_at: p(params, 1) });
      return changed(1);
    })
    // ---- notifications (notifications.ts, routes/race-notifications.ts)
    .on(
      /^SELECT b\.user_id, b\.distance FROM race_bests b JOIN users u ON u\.id = b\.user_id WHERE b\.level_id = \? AND b\.user_id <> \? AND u\.banned = 0 AND b\.distance >= \? AND b\.distance < \? ORDER BY b\.distance DESC, b\.updated_at ASC LIMIT (\d+)$/,
      (params) => {
        const limit = Number(/LIMIT (\d+)$/.exec(db.calls[db.calls.length - 1].sql)![1]);
        return bests
          .filter((b) => visible(b) && b.level_id === p(params, 0) && b.user_id !== p(params, 1) && b.distance >= (p(params, 2) as number) && b.distance < (p(params, 3) as number))
          .sort((a, b) => b.distance - a.distance || a.updated_at.getTime() - b.updated_at.getTime())
          .slice(0, limit)
          .map((b) => ({ user_id: b.user_id, distance: b.distance }));
      },
    )
    .on(
      /^SELECT COUNT\(\*\) AS n FROM race_bests b JOIN users u ON u\.id = b\.user_id WHERE b\.level_id = \? AND b\.user_id <> \? AND u\.banned = 0 AND b\.distance >= \?$/,
      (params) => [{ n: bests.filter((b) => visible(b) && b.level_id === p(params, 0) && b.user_id !== p(params, 1) && b.distance >= (p(params, 2) as number)).length }],
    )
    .on(
      /^INSERT INTO notifications \(user_id, game, kind, actor_id, level_id, challenge_id, report_id, mine, theirs, flag, created_at\) VALUES \(\?, 'jaddeh', \?, \?, \?, \?, \?, \?, \?, \?, \?\)$/,
      (params) => {
        const [user_id, kind, actor_id, level_id, challenge_id, report_id, mine, theirs, flag, created_at] = params;
        const n = {
          id: ++lastNotification,
          user_id,
          game: 'jaddeh',
          kind,
          actor_id,
          level_id,
          challenge_id,
          report_id,
          mine,
          theirs,
          flag,
          created_at,
          read_at: null,
          pushed_at: null,
        } as MemNotification;
        notifications.push(n);
        return { insertId: n.id, affectedRows: 1 };
      },
    )
    .on(
      /^INSERT INTO notifications \(user_id, game, kind, actor_id, level_id, mine, theirs, flag, created_at\) VALUES (\(\?, 'jaddeh', 'record_beaten', \?, \?, \?, \?, \?, \?\)(, )?)+$/,
      (params) => {
        for (let i = 0; i < params.length; i += 7) {
          const [user_id, actor_id, level_id, mine, theirs, flag, created_at] = params.slice(i, i + 7);
          notifications.push({
            id: ++lastNotification,
            user_id,
            game: 'jaddeh',
            kind: 'record_beaten',
            actor_id,
            level_id,
            challenge_id: null,
            report_id: null,
            mine,
            theirs,
            flag,
            created_at,
            read_at: null,
            pushed_at: null,
          } as MemNotification);
        }
        return changed(params.length / 7);
      },
    )
    .on(/^DELETE FROM notifications WHERE user_id IN \((\?(?:, \?)*)\) AND kind = 'record_beaten' AND level_id = \? AND actor_id = \? AND read_at IS NULL$/, (params) => {
      const [levelId, actorId] = params.slice(-2);
      const ids = params.slice(0, -2);
      const gone = notifications.filter((n) => ids.includes(n.user_id) && n.kind === 'record_beaten' && n.level_id === levelId && n.actor_id === actorId && n.read_at === null);
      for (const n of gone) notifications.splice(notifications.indexOf(n), 1);
      return changed(gone.length);
    })
    .on(/^DELETE FROM notifications WHERE user_id = \? AND kind = 'challenge_received' AND challenge_id = \? AND read_at IS NULL$/, (params) => {
      const gone = notifications.filter((n) => n.user_id === p(params, 0) && n.kind === 'challenge_received' && n.challenge_id === p(params, 1) && n.read_at === null);
      for (const n of gone) notifications.splice(notifications.indexOf(n), 1);
      return changed(gone.length);
    })
    .on(
      /^SELECT n\.id, n\.kind, .* FROM notifications n LEFT JOIN users a ON a\.id = n\.actor_id LEFT JOIN race_reports p ON p\.id = n\.report_id WHERE n\.user_id = \? AND n\.game = 'jaddeh' AND \(a\.id IS NULL OR a\.banned = 0\)( AND n\.kind NOT IN \('report_answered', 'level_approved', 'level_refused'\))? ORDER BY n\.id DESC LIMIT (\d+)$/,
      (params) => {
        const limit = Number(/LIMIT (\d+)$/.exec(currentSql())![1]);
        const all = !currentSql().includes('n.kind NOT IN');
        return notifications
          .filter((n) => n.user_id === p(params, 0) && n.game === 'jaddeh' && (n.actor_id === null || userById(n.actor_id)?.banned === 0) && (all || !LATER_KINDS.includes(n.kind)))
          .sort((a, b) => b.id - a.id)
          .slice(0, limit)
          .map((n) => ({ ...n, ...answered(n.report_id), actor_name: n.actor_id === null ? null : (userById(n.actor_id)?.username ?? null) }));
      },
    )
    .on(
      /^SELECT COUNT\(\*\) AS n FROM notifications n LEFT JOIN users a ON a\.id = n\.actor_id WHERE n\.user_id = \? AND n\.game = 'jaddeh' AND n\.read_at IS NULL AND \(a\.id IS NULL OR a\.banned = 0\)( AND n\.kind NOT IN \('report_answered', 'level_approved', 'level_refused'\))?$/,
      (params) => {
        const all = !currentSql().includes('n.kind NOT IN');
        const unread = notifications.filter(
          (n) =>
            n.user_id === p(params, 0) &&
            n.game === 'jaddeh' &&
            n.read_at === null &&
            (n.actor_id === null || userById(n.actor_id)?.banned === 0) &&
            (all || !LATER_KINDS.includes(n.kind)),
        );
        return [{ n: unread.length }];
      },
    )
    .on(
      /^UPDATE notifications SET read_at = \? WHERE user_id = \? AND game = 'jaddeh' AND id <= \? AND read_at IS NULL( AND kind NOT IN \('report_answered', 'level_approved', 'level_refused'\))?$/,
      (params) => {
        const all = !currentSql().includes('kind NOT IN');
        const read = notifications.filter(
          (n) => n.user_id === p(params, 1) && n.game === 'jaddeh' && n.id <= (p(params, 2) as number) && n.read_at === null && (all || !LATER_KINDS.includes(n.kind)),
        );
        for (const n of read) n.read_at = p(params, 0) as Date;
        return changed(read.length);
      },
    )
    // ---- alerts by web push (push.ts, routes/race-push.ts) and challenges ended by the server (challenges.ts)
    .on(
      /^SELECT n\.id, n\.user_id, n\.game, n\.kind, a\.username AS actor_name, a\.banned AS actor_banned, n\.level_id, n\.challenge_id, n\.report_id, p\.answer AS report_answer, n\.mine, n\.theirs, n\.flag, n\.created_at, n\.read_at FROM notifications n LEFT JOIN users a ON a\.id = n\.actor_id LEFT JOIN race_reports p ON p\.id = n\.report_id WHERE n\.pushed_at IS NULL ORDER BY n\.id LIMIT (\d+)$/,
      () => {
        const limit = Number(/LIMIT (\d+)$/.exec(db.calls[db.calls.length - 1].sql)![1]);
        return notifications
          .filter((n) => n.pushed_at === null)
          .sort((a, b) => a.id - b.id)
          .slice(0, limit)
          .map((n) => {
            const a = n.actor_id === null ? undefined : userById(n.actor_id);
            return { ...n, ...answered(n.report_id), actor_name: a?.username ?? null, actor_banned: a?.banned ?? null };
          });
      },
    )
    .on(/^UPDATE notifications SET pushed_at = \? WHERE id IN \((\?(?:, \?)*)\)$/, (params) => {
      const ids = params.slice(1);
      const hit = notifications.filter((n) => ids.includes(n.id));
      for (const n of hit) n.pushed_at = p(params, 0) as Date;
      return changed(hit.length);
    })
    .on(/^SELECT id, user_id, endpoint, p256dh, auth, lang FROM push_subscriptions WHERE game = 'jaddeh' AND user_id IN \((\?(?:, \?)*)\)$/, (params) =>
      pushSubscriptions
        .filter((s) => s.game === 'jaddeh' && params.includes(s.user_id))
        .map(({ id, user_id, endpoint, p256dh, auth, lang }) => ({ id, user_id, endpoint, p256dh, auth, lang })),
    )
    .on(/^DELETE FROM push_subscriptions WHERE id IN \((\?(?:, \?)*)\)$/, (params) => {
      const gone = pushSubscriptions.filter((s) => params.includes(s.id));
      for (const s of gone) pushSubscriptions.splice(pushSubscriptions.indexOf(s), 1);
      return changed(gone.length);
    })
    .on(
      /^INSERT INTO push_subscriptions \(user_id, game, endpoint, p256dh, auth, lang, created_at, updated_at\) VALUES \(\?, 'jaddeh', \?, \?, \?, \?, \?, \?\) AS new ON DUPLICATE KEY UPDATE user_id = new\.user_id, game = new\.game, p256dh = new\.p256dh, auth = new\.auth, lang = new\.lang, updated_at = new\.updated_at$/,
      (params) => {
        const [user_id, endpoint, p256dh, auth, lang, created_at, updated_at] = params as [number, string, string, string, 'en' | 'fa', Date, Date];
        const had = pushSubscriptions.find((s) => s.endpoint === endpoint);
        if (had) {
          // MySQL counts an upsert that changed a row as 2.
          Object.assign(had, { user_id, game: 'jaddeh', p256dh, auth, lang, updated_at });
          return { insertId: had.id, affectedRows: 2 };
        }
        const row: MemPushSubscription = { id: ++lastPushSubscription, user_id, game: 'jaddeh', endpoint, p256dh, auth, lang, created_at, updated_at };
        pushSubscriptions.push(row);
        return { insertId: row.id, affectedRows: 1 };
      },
    )
    .on(/^SELECT id FROM push_subscriptions WHERE user_id = \? AND game = 'jaddeh' ORDER BY updated_at DESC, id DESC LIMIT (\d+), (\d+)$/, (params) => {
      const [, skip, take] = /LIMIT (\d+), (\d+)$/.exec(db.calls[db.calls.length - 1].sql)!.map(Number);
      return pushSubscriptions
        .filter((s) => s.user_id === p(params, 0) && s.game === 'jaddeh')
        .sort((a, b) => time(b.updated_at) - time(a.updated_at) || b.id - a.id)
        .slice(skip, skip + take)
        .map((s) => ({ id: s.id }));
    })
    .on(/^DELETE FROM push_subscriptions WHERE endpoint = \? AND game = 'jaddeh'$/, (params) => {
      const gone = pushSubscriptions.filter((s) => s.endpoint === p(params, 0) && s.game === 'jaddeh');
      for (const s of gone) pushSubscriptions.splice(pushSubscriptions.indexOf(s), 1);
      return changed(gone.length);
    })
    .on(/^SELECT DISTINCT challenger_id AS id FROM race_challenges WHERE status IN \('pending', 'active'\) AND ends_at <= \? LIMIT 100$/, (params) =>
      [...new Set(challenges.filter((c) => open(c) && time(c.ends_at) <= time(p(params, 0))).map((c) => c.challenger_id))].slice(0, 100).map((id) => ({ id })),
    );

  /** Everything in the tables, to put back (into the same objects, which a test may be holding). */
  const tables: object[][] = [
    ...[users, sessions, admins, runs, bests, codes, levels, ratings, unlocks, purchases, wallet, claims, challenges, notifications],
    ...[pushSubscriptions, reports, levelReports, passwordRequests, coinGrants, tarkibCoinLog],
  ];
  const keep = (): (() => void) => {
    const rows = tables.map((table) => table.map((row) => [row, { ...row }] as const));
    const maps = [saves, tarkibWallets].map((map) => [map as Map<number, object>, [...map].map(([id, row]) => [id, row, { ...row }] as const)] as const);
    return () => {
      tables.forEach((table, i) => table.splice(0, table.length, ...rows[i].map(([row, was]) => Object.assign(row, was))));
      for (const [map, entries] of maps) {
        map.clear();
        for (const [id, row, was] of entries) map.set(id, Object.assign(row, was));
      }
    };
  };
  let last: Promise<unknown> = Promise.resolve();
  /** One transaction at a time (MySQL's wait for each other's locked rows), and one that throws leaves nothing behind. */
  db.tx = (fn) => {
    const done = last.then(async () => {
      const undo = keep();
      try {
        return await fn(db);
      } catch (e) {
        undo();
        throw e;
      }
    });
    last = done.catch(() => undefined);
    return done;
  };

  return {
    db,
    users,
    sessions,
    admins,
    saves,
    runs,
    bests,
    codes,
    levels,
    ratings,
    unlocks,
    purchases,
    wallet,
    claims,
    challenges,
    notifications,
    pushSubscriptions,
    reports,
    levelReports,
    passwordRequests,
    coinGrants,
    tarkibWallets,
    tarkibCoinLog,
  };
}
