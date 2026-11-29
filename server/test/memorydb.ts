import { FakeDb } from './fakedb';

/**
 * A FakeDb with in-memory tables behind the queries that accounts and Road Atlas make, so tests can go
 * through whole flows (sign up, save, run, leaderboard) instead of scripting each answer.
 */
export interface MemUser {
  id: number;
  username: string;
  password_hash: string;
  team_id: number | null;
  banned: number;
  created_at: Date;
  last_seen_at: Date | null;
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
  user_id: number;
  level_id: string;
  car_id: string;
  started_at: Date;
  finished_at: Date | null;
  status: 'started' | 'finished' | 'rejected';
  distance: number | null;
  coins: number | null;
  reason: string | null;
}

interface MemBest {
  user_id: number;
  level_id: string;
  distance: number;
  car_id: string;
  run_id: number | null;
  updated_at: Date;
}

const duplicate = (): Error => Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
const p = (params: unknown[], i: number) => params[i];

export function memoryDb() {
  const db = new FakeDb();
  const users: MemUser[] = [];
  const sessions: MemSession[] = [];
  const admins: MemAdmin[] = [];
  const saves =new Map<number, { progress: string; revision: number; updated_at: Date }>();
  const runs: MemRun[] = [];
  const bests: MemBest[] = [];
  const userById = (id: unknown) => users.find((u) => u.id === id);
  const boardRow = (b: MemBest) => ({ user_id: b.user_id, username: userById(b.user_id)!.username, distance: b.distance, car_id: b.car_id });
  const visible = (b: MemBest) => userById(b.user_id)?.banned === 0;

  db.on(/^SELECT 1 AS ok$/, [{ ok: 1 }])
    // ---- accounts
    .on(/^INSERT INTO users \(username, password_hash, team_id, created_at, last_seen_at\)/, (params) => {
      const username = p(params, 0) as string;
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw duplicate();
      const user: MemUser = {
        id: users.length + 1,
        username,
        password_hash: p(params, 1) as string,
        team_id: p(params, 2) as number | null,
        banned: 0,
        created_at: p(params, 3) as Date,
        last_seen_at: p(params, 4) as Date,
      };
      users.push(user);
      return { insertId: user.id, affectedRows: 1 };
    })
    .on(/^SELECT id, username, password_hash, team_id, banned, created_at FROM users WHERE username = \?$/, (params) =>
      users.filter((u) => u.username.toLowerCase() === String(p(params, 0)).toLowerCase()).map((u) => ({ ...u })),
    )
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
    .on(/^SELECT level_id, best_score, stars, best_seconds FROM level_bests WHERE user_id = \?/, [])
    // ---- Road Atlas saves
    .on(/^SELECT progress, revision, updated_at FROM race_saves WHERE user_id = \?( FOR UPDATE)?$/, (params) => {
      const s = saves.get(p(params, 0) as number);
      return s ? [{ ...s }] : [];
    })
    .on(/^UPDATE race_saves SET progress = \?, revision = \?, updated_at = \? WHERE user_id = \?$/, (params) => {
      saves.set(p(params, 3) as number, { progress: p(params, 0) as string, revision: p(params, 1) as number, updated_at: p(params, 2) as Date });
      return { insertId: 0, affectedRows: 1 };
    })
    .on(/^INSERT INTO race_saves \(user_id, progress, revision, updated_at\)/, (params) => {
      const id = p(params, 0) as number;
      if (saves.has(id)) throw duplicate();
      saves.set(id, { progress: p(params, 1) as string, revision: p(params, 2) as number, updated_at: p(params, 3) as Date });
      return { insertId: 0, affectedRows: 1 };
    })
    // ---- Road Atlas runs
    .on(/^INSERT INTO race_runs \(user_id, level_id, car_id, started_at, status\)/, (params) => {
      const run: MemRun = {
        id: runs.length + 1,
        user_id: p(params, 0) as number,
        level_id: p(params, 1) as string,
        car_id: p(params, 2) as string,
        started_at: p(params, 3) as Date,
        finished_at: null,
        status: 'started',
        distance: null,
        coins: null,
        reason: null,
      };
      runs.push(run);
      return { insertId: run.id, affectedRows: 1 };
    })
    .on(/^SELECT id, user_id, level_id, car_id, started_at, status FROM race_runs WHERE id = \?$/, (params) =>
      runs.filter((r) => r.id === p(params, 0)).map((r) => ({ ...r })),
    )
    .on(/^UPDATE race_runs SET status = '(finished|rejected)', finished_at = \?, distance = \?, coins = \?, reason = \? WHERE id = \? AND status = 'started'$/, (params) => {
      const r = runs.find((x) => x.id === p(params, 4) && x.status === 'started');
      if (!r) return { insertId: 0, affectedRows: 0 };
      // The status is in the SQL itself: the last call recorded tells which one.
      const sql = db.calls[db.calls.length - 1].sql;
      Object.assign(r, {
        status: sql.includes("'finished'") ? 'finished' : 'rejected',
        finished_at: p(params, 0),
        distance: p(params, 1),
        coins: p(params, 2),
        reason: p(params, 3),
      });
      return { insertId: 0, affectedRows: 1 };
    })
    // ---- Road Atlas bests and leaderboards
    .on(/^SELECT distance FROM race_bests WHERE user_id = \? AND level_id = \? FOR UPDATE$/, (params) =>
      bests.filter((b) => b.user_id === p(params, 0) && b.level_id === p(params, 1)).map((b) => ({ distance: b.distance })),
    )
    .on(/^UPDATE race_bests SET distance = \?, car_id = \?, run_id = \?, updated_at = \? WHERE user_id = \? AND level_id = \?$/, (params) => {
      const b = bests.find((x) => x.user_id === p(params, 4) && x.level_id === p(params, 5));
      if (b) Object.assign(b, { distance: p(params, 0), car_id: p(params, 1), run_id: p(params, 2), updated_at: p(params, 3) });
      return { insertId: 0, affectedRows: b ? 1 : 0 };
    })
    .on(/^INSERT INTO race_bests \(user_id, level_id, distance, car_id, run_id, updated_at\)/, (params) => {
      if (bests.some((x) => x.user_id === p(params, 0) && x.level_id === p(params, 1))) throw duplicate();
      bests.push({
        user_id: p(params, 0) as number,
        level_id: p(params, 1) as string,
        distance: p(params, 2) as number,
        car_id: p(params, 3) as string,
        run_id: p(params, 4) as number,
        updated_at: p(params, 5) as Date,
      });
      return { insertId: 0, affectedRows: 1 };
    })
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
    );

  return { db, users, sessions, admins, saves, runs, bests };
}
