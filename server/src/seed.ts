import { BONUS_LEVELS, type BonusLevel, placeBonus, withoutBonusLevels } from '@game/content/bonus-levels';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { Content, SeasonDef, Venue } from '@game/content/types';
import type { Queryable } from './db';
import { definitionOf, json } from './model';
import { hashPassword } from './security';

type TxQueryable = Queryable & { tx<U>(fn: (q: Queryable) => Promise<U>): Promise<U> };

/** Rows to insert for a Content (ids kept). Exported for tests. */
export function seedRows(content: Content) {
  return {
    stadiums: content.stadiums.map((s) => [s.id, s.name, s.city, s.capacity, s.sky, s.seats, s.accent, s.grass, s.image ?? null]),
    teams: content.teams.map((t, i) => [t.id, t.slug, t.name, t.short, t.primary, t.secondary, t.trim, t.pattern, t.badge ?? null, t.stadiumId, i]),
    players: content.teams.flatMap((t) => t.players.map((p, i) => [p.id, t.id, p.name, p.number, p.position, JSON.stringify(p.face), p.photo ?? null, i])),
    seasons: content.seasons.map((s, i) => [
      s.id,
      s.name,
      s.venue,
      JSON.stringify(s.stadiums),
      s.pitch,
      s.startsAt ? new Date(s.startsAt) : null,
      s.endsAt ? new Date(s.endsAt) : null,
      'published',
      i,
    ]),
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
    await t.run('INSERT INTO seasons (id, name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order) VALUES ?', [rows.seasons]);
    if (rows.levels.length) await t.run('INSERT INTO levels (id, season_id, sort_order, status, name, definition, version) VALUES ?', [rows.levels]);
    // It has everything built in, so later additions to the built-in content are already here.
    if (BUILTIN_UPDATES.length) await t.run('INSERT INTO builtin_updates (name, applied_at) VALUES ?', [BUILTIN_UPDATES.map((u) => [u.name, new Date()])]);
  });
  return true;
}

export interface BuiltinUpdate {
  name: string;
  /** Whole seasons to add. */
  seasonIds?: readonly number[];
  /** Levels to put into seasons the database has. */
  levels?: readonly BonusLevel[];
}

/**
 * Built-in content added after the first release: whole seasons, and levels put into the built-in seasons. A
 * database filled before one existed gets it once, on the next start (applyBuiltinUpdates); one filled after
 * already has it. Once added, it is the admin's to change or delete like anything else.
 */
export const BUILTIN_UPDATES: readonly BuiltinUpdate[] = [
  { name: 'season-3-cup-run', seasonIds: [3] },
  { name: 'season-4-title-race', seasonIds: [4] },
  { name: 'bonus-levels-1', levels: BONUS_LEVELS },
];

/** Levels that come in by a `levels` update: a season added whole leaves them out, and that update puts them in. */
const LATER_LEVELS = new Set(BUILTIN_UPDATES.flatMap((u) => (u.levels ?? []).map((b) => b.level.id)));

/**
 * Adds the built-in updates this database hasn't had yet. A season and its levels keep their built-in ids
 * when those are free (otherwise MySQL picks new ones), go last in the season order, and are published.
 * Stadiums the database no longer has are left out of a season's list. Returns the names added.
 */
export async function applyBuiltinUpdates(q: TxQueryable, content: Content = DEFAULT_CONTENT, now = new Date()): Promise<string[]> {
  const done = new Set((await q.rows<{ name: string }>('SELECT name FROM builtin_updates')).map((r) => r.name));
  const added: string[] = [];
  for (const update of BUILTIN_UPDATES) {
    if (done.has(update.name)) continue;
    await q.tx(async (t) => {
      for (const id of update.seasonIds ?? []) {
        const season = content.seasons.find((s) => s.id === id);
        if (season) await addSeason(t, withoutBonusLevels(season, LATER_LEVELS));
      }
      for (const b of update.levels ?? []) await addLevel(t, b);
      await t.run('INSERT INTO builtin_updates (name, applied_at) VALUES (?, ?)', [update.name, now]);
    });
    added.push(update.name);
  }
  return added;
}

async function addSeason(q: Queryable, season: SeasonDef): Promise<void> {
  const known = new Set((await q.rows<{ id: number }>('SELECT id FROM stadiums')).map((s) => Number(s.id)));
  const stadiums = season.stadiums.filter((id) => known.has(id));
  const venue = season.venue === 'list' && stadiums.length === 0 ? 'home' : season.venue;
  const order = await q.one<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM seasons');
  const idTaken = !!(await q.one('SELECT id FROM seasons WHERE id = ?', [season.id]));
  const values = [season.name, venue, JSON.stringify(stadiums), season.pitch, season.startsAt ? new Date(season.startsAt) : null, season.endsAt ? new Date(season.endsAt) : null, Number(order?.n ?? -1) + 1];
  const { insertId } = idTaken
    ? await q.run("INSERT INTO seasons (name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, 'published', ?)", values)
    : await q.run("INSERT INTO seasons (id, name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 'published', ?)", [season.id, ...values]);
  const seasonId = idTaken ? insertId : season.id;
  const ids = season.levels.map((l) => l.id);
  const taken = new Set(ids.length ? (await q.rows<{ id: number }>('SELECT id FROM levels WHERE id IN (?)', [ids])).map((l) => Number(l.id)) : []);
  for (const [i, level] of season.levels.entries()) {
    const row = [seasonId, i, 'published', level.name.slice(0, 80), JSON.stringify(definitionOf(level)), 1];
    if (taken.has(level.id)) await q.run('INSERT INTO levels (season_id, sort_order, status, name, definition, version) VALUES (?, ?, ?, ?, ?, ?)', row);
    else await q.run('INSERT INTO levels (id, season_id, sort_order, status, name, definition, version) VALUES (?, ?, ?, ?, ?, ?, ?)', [level.id, ...row]);
  }
}

/**
 * Puts a level into its season after the level it follows (last if the season no longer has that one), published.
 * The levels after it move down one; a season with a stadium for each level gets one more (see placeBonus). Nothing
 * happens when the database no longer has the season. The level keeps its built-in id when that is free.
 */
async function addLevel(q: Queryable, b: BonusLevel): Promise<void> {
  const season = await q.one<{ venue: Venue; stadium_ids: unknown }>('SELECT venue, stadium_ids FROM seasons WHERE id = ?', [b.seasonId]);
  if (!season) return;
  const rows = await q.rows<{ id: number; sort_order: number }>('SELECT id, sort_order FROM levels WHERE season_id = ? ORDER BY sort_order, id', [b.seasonId]);
  const stadiums = json<number[]>(season.stadium_ids) ?? [];
  const placed = placeBonus(
    rows.map((r) => Number(r.id)),
    season.venue,
    stadiums,
    b.after,
  );
  for (const [i, r] of rows.entries()) {
    const order = i < placed.index ? i : i + 1;
    if (Number(r.sort_order) !== order) await q.run('UPDATE levels SET sort_order = ? WHERE id = ?', [order, r.id]);
  }
  const row = [b.seasonId, placed.index, 'published', b.level.name.slice(0, 80), JSON.stringify(definitionOf(b.level)), 1];
  if (await q.one('SELECT id FROM levels WHERE id = ?', [b.level.id])) await q.run('INSERT INTO levels (season_id, sort_order, status, name, definition, version) VALUES (?, ?, ?, ?, ?, ?)', row);
  else await q.run('INSERT INTO levels (id, season_id, sort_order, status, name, definition, version) VALUES (?, ?, ?, ?, ?, ?, ?)', [b.level.id, ...row]);
  if (JSON.stringify(placed.stadiums) !== JSON.stringify(stadiums)) await q.run('UPDATE seasons SET stadium_ids = ? WHERE id = ?', [JSON.stringify(placed.stadiums), b.seasonId]);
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
