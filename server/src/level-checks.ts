/**
 * What admins check about players' levels in Jaddeh (Cafe Bazaar and Myket ask for both): a new level waits until an
 * admin approves it, and players can report one with something inappropriate about it, like its name or its maker's.
 * The game sends both (routes/race-levels.ts), and an admin decides in the admin panel (routes/admin-race.ts).
 */
import type { LevelReportReason } from '@race/net/reportRules';
import type { AdminRaceChecksOpen, AdminRaceLevelReport } from './admin-api';
import type { Queryable } from './db';
import { iso } from './model';

export interface NewLevelReport {
  levelId: number;
  /** null: a guest. */
  userId: number | null;
  reason: LevelReportReason;
  message: string;
  lang: 'en' | 'fa';
  at: Date;
}

/** Keeps a report about a level. A player has one open per level and reason: sent again, it takes the older one's place. */
export async function reportLevel(q: Queryable, r: NewLevelReport): Promise<void> {
  if (r.userId !== null) {
    const { affectedRows } = await q.run(
      'UPDATE race_level_reports SET message = ?, lang = ?, created_at = ? WHERE level_id = ? AND user_id = ? AND reason = ? AND closed_at IS NULL',
      [r.message, r.lang, r.at, r.levelId, r.userId, r.reason],
    );
    if (affectedRows > 0) return;
  }
  await q.run('INSERT INTO race_level_reports (level_id, user_id, reason, message, lang, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
    r.levelId,
    r.userId,
    r.reason,
    r.message,
    r.lang,
    r.at,
  ]);
}

/** An admin has dealt with the reports about a level, or with those for one reason. */
export async function closeLevelReports(q: Queryable, levelId: number, adminId: number, at: Date, reason?: LevelReportReason): Promise<void> {
  await q.run(`UPDATE race_level_reports SET closed_at = ?, closed_by = ? WHERE level_id = ? AND closed_at IS NULL${reason ? ' AND reason = ?' : ''}`, [
    at,
    adminId,
    levelId,
    ...(reason ? [reason] : []),
  ]);
}

export interface LevelReportRow {
  id: number;
  level_id: number;
  user_id: number | null;
  username: string | null;
  banned: number | null;
  reason: LevelReportReason;
  message: string;
  lang: 'en' | 'fa';
  created_at: Date;
  closed_at: Date | null;
  admin_name: string | null;
}

const SELECT = `SELECT p.id, p.level_id, p.user_id, u.username, u.banned, p.reason, p.message, p.lang, p.created_at, p.closed_at, a.username AS admin_name
  FROM race_level_reports p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN admins a ON a.id = p.closed_by`;

/** The reports about a level, newest first: all of them, or those nobody has dealt with. */
export async function levelReports(q: Queryable, levelId: number, limit: number, open = false): Promise<AdminRaceLevelReport[]> {
  const rows = await q.rows<LevelReportRow>(`${SELECT} WHERE p.level_id = ?${open ? ' AND p.closed_at IS NULL' : ''} ORDER BY p.id DESC LIMIT ?`, [levelId, limit]);
  return rows.map((r) => ({
    id: Number(r.id),
    user: r.user_id === null || r.username === null ? null : { id: Number(r.user_id), username: r.username, banned: !!Number(r.banned) },
    reason: r.reason,
    message: r.message,
    lang: r.lang,
    createdAt: iso(r.created_at)!,
    closedAt: iso(r.closed_at),
    closedBy: r.admin_name,
  }));
}

/** Open reports, but for those about a banned player's levels: nobody sees these. */
const OPEN = `FROM race_level_reports p JOIN race_levels l ON l.id = p.level_id JOIN users m ON m.id = l.creator_id
  WHERE p.closed_at IS NULL AND m.banned = 0`;

/** The levels with open reports, the one reported last first, and how many reports each has. */
export async function reportedLevels(q: Queryable, limit: number): Promise<{ levelId: number; count: number }[]> {
  const rows = await q.rows<{ level_id: number; n: number }>(`SELECT p.level_id, COUNT(*) AS n ${OPEN} GROUP BY p.level_id ORDER BY MAX(p.id) DESC LIMIT ?`, [limit]);
  return rows.map((r) => ({ levelId: Number(r.level_id), count: Number(r.n) }));
}

/** How many levels wait for an admin: new ones, and those with open reports. */
export async function checksOpen(q: Queryable): Promise<AdminRaceChecksOpen> {
  const [waiting, reported] = await Promise.all([
    q.one<{ n: number }>("SELECT COUNT(*) AS n FROM race_levels l JOIN users m ON m.id = l.creator_id WHERE l.status = 'pending' AND m.banned = 0"),
    q.one<{ n: number }>(`SELECT COUNT(DISTINCT p.level_id) AS n ${OPEN}`),
  ]);
  return { waiting: Number(waiting?.n ?? 0), reported: Number(reported?.n ?? 0) };
}
