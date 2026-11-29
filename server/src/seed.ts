import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { Content } from '@game/content/types';
import type { Queryable } from './db';
import { definitionOf } from './model';
import { hashPassword } from './security';

type TxQueryable = Queryable & { tx<U>(fn: (q: Queryable) => Promise<U>): Promise<U> };

/** Rows to insert for a Content (ids kept). Exported for tests. */
export function seedRows(content: Content) {
  return {
    stadiums: content.stadiums.map((s) => [s.id, s.name, s.city, s.capacity, s.sky, s.seats, s.accent, s.grass, s.image ?? null]),
    teams: content.teams.map((t, i) => [t.id, t.slug, t.name, t.short, t.primary, t.secondary, t.trim, t.pattern, t.badge ?? null, t.stadiumId, i]),
    players: content.teams.flatMap((t) => t.players.map((p, i) => [p.id, t.id, p.name, p.number, p.position, JSON.stringify(p.face), p.photo ?? null, i])),
    seasons: content.seasons.map((s, i) => [s.id, s.name, s.venue, JSON.stringify(s.stadiums), s.startsAt ? new Date(s.startsAt) : null, s.endsAt ? new Date(s.endsAt) : null, 'published', i]),
    levels: content.seasons.flatMap((s) => s.levels.map((l, i) => [l.id, s.id, i, 'published', l.name.slice(0, 80), JSON.stringify(definitionOf(l)), 1])),
  };
}

/** Copies the built-in content into an empty database (no teams yet), keeping its ids. */
export async function seedIfEmpty(q: TxQueryable, content: Content = DEFAULT_CONTENT): Promise<boolean> {
  const row = await q.one<{ n: number }>('SELECT COUNT(*) AS n FROM teams');
  if (Number(row?.n ?? 0) > 0) return false;
  const rows = seedRows(content);
  await q.tx(async (t) => {
    await t.run('INSERT INTO stadiums (id, name, city, capacity, sky, seats, accent, grass, image) VALUES ?', [rows.stadiums]);
    await t.run('INSERT INTO teams (id, slug, name, short, kit_primary, kit_secondary, kit_trim, kit_pattern, badge, stadium_id, sort_order) VALUES ?', [rows.teams]);
    await t.run('INSERT INTO players (id, team_id, name, shirt_number, position, face, photo, sort_order) VALUES ?', [rows.players]);
    await t.run('INSERT INTO seasons (id, name, venue, stadium_ids, starts_at, ends_at, status, sort_order) VALUES ?', [rows.seasons]);
    if (rows.levels.length) await t.run('INSERT INTO levels (id, season_id, sort_order, status, name, definition, version) VALUES ?', [rows.levels]);
  });
  return true;
}

/** Creates the first admin from ADMIN_USERNAME / ADMIN_PASSWORD when there are no admins. */
export async function ensureAdmin(
  q: Queryable,
  username: string | null,
  password: string | null,
  now: Date,
  log: { info(m: string): void; warn(m: string): void },
): Promise<void> {
  const row = await q.one<{ n: number }>('SELECT COUNT(*) AS n FROM admins');
  if (Number(row?.n ?? 0) > 0) return;
  if (!username || !password) {
    log.warn('There is no admin account yet: set ADMIN_USERNAME and ADMIN_PASSWORD, then restart the server.');
    return;
  }
  if (password.length < 8) log.warn('ADMIN_PASSWORD is shorter than 8 characters: change it in the admin panel.');
  await q.run('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)', [username, await hashPassword(password), now]);
  log.info(`Created the first admin account "${username}".`);
}
