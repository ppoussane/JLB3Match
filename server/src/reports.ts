/**
 * Bugs Jaddeh's players report (race_reports): what went wrong, on which level and with which vehicle, sent from the
 * game (routes/race-reports.ts). An admin answers in the admin panel (routes/admin-race.ts), and the player gets the
 * answer as a notification (notifications.ts), so also as an alert on their phone when they have those on.
 */
import type { AdminRaceReport, AdminRaceReportStatus } from './admin-api';
import type { Db, Queryable } from './db';
import { iso } from './model';
import { notify } from './notifications';
import { levelRefs, vehicleRef } from './race-names';

export interface NewReport {
  userId: number;
  levelId: string | null;
  carId: string | null;
  message: string;
  lang: 'en' | 'fa';
  device: string;
  at: Date;
}

/** Keeps a player's report; returns its number. */
export async function addReport(q: Queryable, r: NewReport): Promise<number> {
  const { insertId } = await q.run('INSERT INTO race_reports (user_id, level_id, car_id, message, lang, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    r.userId,
    r.levelId,
    r.carId,
    r.message,
    r.lang,
    r.device,
    r.at,
  ]);
  return insertId;
}

export interface ReportRow {
  id: number;
  user_id: number;
  username: string;
  banned: number;
  level_id: string | null;
  car_id: string | null;
  message: string;
  lang: 'en' | 'fa';
  device: string;
  status: AdminRaceReportStatus;
  answer: string | null;
  answered_at: Date | null;
  admin_name: string | null;
  created_at: Date;
}

const SELECT = `SELECT r.id, r.user_id, u.username, u.banned, r.level_id, r.car_id, r.message, r.lang, r.device, r.status, r.answer, r.answered_at,
    a.username AS admin_name, r.created_at
  FROM race_reports r JOIN users u ON u.id = r.user_id LEFT JOIN admins a ON a.id = r.answered_by`;

export const findReport = (q: Queryable, id: number): Promise<ReportRow | undefined> => q.one<ReportRow>(`${SELECT} WHERE r.id = ?`, [id]);

/** Reports, newest first: all of them, or those with a status, from a player, or about a level. */
export function listReports(q: Queryable, by: { status: string } | { userId: number } | { levelId: string } | null, limit: number, offset = 0): Promise<ReportRow[]> {
  const [where, params] = !by
    ? ['', []]
    : 'status' in by
      ? [' WHERE r.status = ?', [by.status]]
      : 'userId' in by
        ? [' WHERE r.user_id = ?', [by.userId]]
        : [' WHERE r.level_id = ?', [by.levelId]];
  return q.rows<ReportRow>(`${SELECT}${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
}

/** How many reports there are with a status, or in all. */
export async function countReports(q: Queryable, status: AdminRaceReportStatus | null): Promise<number> {
  const n = await q.one<{ n: number }>(`SELECT COUNT(*) AS n FROM race_reports r${status ? ' WHERE r.status = ?' : ''}`, status ? [status] : []);
  return Number(n?.n ?? 0);
}

/**
 * Answers a report (or gives it another answer) and tells the player. They hear about each report once: a new answer
 * takes the place of the notification about the one before.
 */
export async function answerReport(db: Db, report: ReportRow, answer: string, adminId: number, at: Date): Promise<void> {
  await db.tx(async (q) => {
    await q.run("UPDATE race_reports SET status = 'answered', answer = ?, answered_at = ?, answered_by = ? WHERE id = ?", [answer, at, adminId, report.id]);
    await q.run('DELETE FROM notifications WHERE report_id = ?', [report.id]);
    await notify(q, { userId: report.user_id, kind: 'report_answered', actorId: null, levelId: report.level_id, reportId: report.id, at });
  });
}

/** Marks what came from the store app, whose User-Agent is the phone's WebView's. */
export const APP_MARK = 'app ';

/** Where a report came from, in a few words: "Android app · Android 14 · SM-A546E", "Chrome 131 · Windows". */
export function deviceName(device: string): string {
  const app = device.startsWith(APP_MARK);
  const ua = app ? device.slice(APP_MARK.length) : device;
  const major = (re: RegExp): string | null => re.exec(ua)?.[1] ?? null;
  const named = (name: string, version: string | null): string | null => (version ? `${name} ${version}` : null);
  const chrome = major(/Chrome\/(\d+)/);
  const browser =
    named('Edge', major(/Edg(?:A|iOS)?\/(\d+)/)) ??
    named('Samsung Internet', major(/SamsungBrowser\/(\d+)/)) ??
    named('Firefox', major(/(?:Firefox|FxiOS)\/(\d+)/)) ??
    named('Chrome', chrome ?? major(/CriOS\/(\d+)/)) ??
    named('Safari', major(/Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari/));
  const android = major(/Android (\d+(?:\.\d+)*)/);
  // "Linux; Android 14; SM-A546E Build/UP1A; wv": browsers that don't say which phone it is write K.
  const model = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua)?.[1];
  const system = android
    ? `Android ${android}`
    : /iPhone|iPad/.test(ua)
      ? `iOS ${(major(/OS (\d+(?:_\d+)?)/) ?? '').replace('_', '.')}`.trim()
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Linux|CrOS/.test(ua)
            ? 'Linux'
            : null;
  const parts = [app ? 'Android app' : browser, system, model && model !== 'K' && model !== 'wv' ? model : null, app && chrome ? `WebView ${chrome}` : null];
  return parts.filter(Boolean).join(' · ') || 'Unknown device';
}

/** Reports as the admin panel shows them. */
export async function adminReports(q: Queryable, rows: ReportRow[]): Promise<AdminRaceReport[]> {
  const level = await levelRefs(
    q,
    rows.flatMap((r) => r.level_id ?? []),
  );
  return rows.map((r) => ({
    id: Number(r.id),
    user: { id: Number(r.user_id), username: r.username, banned: !!Number(r.banned) },
    level: r.level_id === null ? null : level(r.level_id),
    vehicle: r.car_id === null ? null : vehicleRef(r.car_id),
    message: r.message,
    lang: r.lang,
    device: deviceName(r.device),
    status: r.status,
    answer: r.answer,
    answeredAt: iso(r.answered_at),
    answeredBy: r.admin_name,
    createdAt: iso(r.created_at)!,
  }));
}
