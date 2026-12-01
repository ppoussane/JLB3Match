/** Admin CRUD for stadiums, teams, players, seasons and levels. */
import { Router } from 'express';
import { checkLevel } from '@game/content/board';
import { DEFAULT_PITCH, PITCH_COLORS } from '@game/content/types';
import type { LevelDef } from '@game/core/types';
import type { Deps } from '../app';
import type { AdminLevel, AdminSeason, AdminStadium, AdminTeam } from '../admin-api';
import type { Queryable } from '../db';
import { HttpError, conflict, invalid, isDuplicateKey, isReferenced, notFound } from '../errors';
import { MIN_WINS, liveTimes, loadLiveStats } from '../livetimes';
import {
  type LevelRow,
  type PlayerRow,
  type SeasonRow,
  type StadiumRow,
  type TeamRow,
  byOrder,
  iso,
  json,
  stableStringify,
  toLevel,
  toPlayer,
  toStadium,
  toTeam,
} from '../model';
import { idList, idOf, isPermutation, obj, parseLevelDef, parsePlayer, parseSeason, parseStadium, parseTeam } from '../validate';

const STADIUM_COLS = 'id, name, city, capacity, sky, seats, accent, grass, image';
const TEAM_COLS = 'id, slug, name, short, kit_primary, kit_secondary, kit_trim, kit_pattern, badge, stadium_id, sort_order';
const PLAYER_COLS = 'id, team_id, name, shirt_number, position, face, photo, sort_order';
const SEASON_COLS = 'id, name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order';
const LEVEL_COLS = 'id, season_id, sort_order, status, name, definition, version, updated_at';

type LevelRowT = LevelRow & { updated_at: Date };

/** Writes `ids` order into sort_order (0, 1, 2, ...). */
async function writeOrder(q: Queryable, table: 'teams' | 'players' | 'seasons' | 'levels', ids: readonly number[]): Promise<void> {
  for (const [i, id] of ids.entries()) await q.run(`UPDATE ${table} SET sort_order = ? WHERE id = ?`, [i, id]);
}

const nextOrder = async (q: Queryable, sql: string, params: unknown[]): Promise<number> => {
  const row = await q.one<{ n: number | null }>(sql, params);
  return row?.n === null || row?.n === undefined ? 0 : Number(row.n) + 1;
};

const levelError = (errors: string[], action: string): HttpError =>
  new HttpError(422, 'level_invalid', `Fix these before ${action}: ${errors.join(' ')}`, { errors });

export function adminContentRoutes(deps: Deps): Router {
  const { db } = deps;
  const r = Router();

  // ---------------------------------------------------------------- stadiums

  const stadiumUse = async (): Promise<{ teams: Map<number, { id: number; name: string }[]>; seasons: Map<number, { id: number; name: string }[]> }> => {
    const [teams, seasons] = await Promise.all([
      db.rows<{ id: number; name: string; stadium_id: number }>('SELECT id, name, stadium_id FROM teams ORDER BY sort_order, id'),
      db.rows<{ id: number; name: string; venue: string; stadium_ids: unknown }>('SELECT id, name, venue, stadium_ids FROM seasons ORDER BY sort_order, id'),
    ]);
    const byTeam = new Map<number, { id: number; name: string }[]>();
    for (const t of teams) byTeam.set(t.stadium_id, [...(byTeam.get(t.stadium_id) ?? []), { id: t.id, name: t.name }]);
    const bySeason = new Map<number, { id: number; name: string }[]>();
    for (const s of seasons) {
      if (s.venue !== 'list') continue;
      for (const sid of new Set(json<number[]>(s.stadium_ids) ?? [])) bySeason.set(sid, [...(bySeason.get(sid) ?? []), { id: s.id, name: s.name }]);
    }
    return { teams: byTeam, seasons: bySeason };
  };

  const adminStadium = (row: StadiumRow, use: Awaited<ReturnType<typeof stadiumUse>>): AdminStadium => ({
    ...toStadium(row),
    teams: (use.teams.get(row.id) ?? []).map((t) => t.id),
    seasons: (use.seasons.get(row.id) ?? []).map((s) => s.id),
  });

  const loadStadium = async (id: number): Promise<AdminStadium> => {
    const row = await db.one<StadiumRow>(`SELECT ${STADIUM_COLS} FROM stadiums WHERE id = ?`, [id]);
    if (!row) throw notFound('Stadium');
    return adminStadium(row, await stadiumUse());
  };

  r.get('/stadiums', async (_req, res) => {
    const [rows, use] = await Promise.all([db.rows<StadiumRow>(`SELECT ${STADIUM_COLS} FROM stadiums ORDER BY id`), stadiumUse()]);
    res.json({ stadiums: rows.map((s) => adminStadium(s, use)) });
  });

  r.post('/stadiums', async (req, res) => {
    const s = parseStadium(req.body);
    const { insertId } = await db.run('INSERT INTO stadiums (name, city, capacity, sky, seats, accent, grass, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      s.name,
      s.city,
      s.capacity,
      s.sky,
      s.seats,
      s.accent,
      s.grass,
      s.image,
    ]);
    res.status(201).json({ stadium: await loadStadium(insertId) });
  });

  r.put('/stadiums/:id', async (req, res) => {
    const id = idOf(req.params, 'Stadium');
    const s = parseStadium(req.body);
    await loadStadium(id);
    await db.run('UPDATE stadiums SET name = ?, city = ?, capacity = ?, sky = ?, seats = ?, accent = ?, grass = ?, image = ? WHERE id = ?', [
      s.name,
      s.city,
      s.capacity,
      s.sky,
      s.seats,
      s.accent,
      s.grass,
      s.image,
      id,
    ]);
    res.json({ stadium: await loadStadium(id) });
  });

  r.delete('/stadiums/:id', async (req, res) => {
    const id = idOf(req.params, 'Stadium');
    const row = await db.one<StadiumRow>(`SELECT ${STADIUM_COLS} FROM stadiums WHERE id = ?`, [id]);
    if (!row) throw notFound('Stadium');
    const use = await stadiumUse();
    const teams = use.teams.get(id) ?? [];
    const seasons = use.seasons.get(id) ?? [];
    if (teams.length || seasons.length) {
      const parts = [
        teams.length ? `it is the home stadium of ${teams.map((t) => t.name).join(', ')}` : '',
        seasons.length ? `the season${seasons.length > 1 ? 's' : ''} ${seasons.map((s) => s.name).join(', ')} ${seasons.length > 1 ? 'play' : 'plays'} there` : '',
      ].filter(Boolean);
      throw conflict('stadium_in_use', `${row.name} can't be deleted: ${parts.join(', and ')}. Choose another stadium there first.`, {
        teams: teams.map((t) => t.id),
        seasons: seasons.map((s) => s.id),
      });
    }
    try {
      await db.tx(async (q) => {
        // Seasons played at home may still remember it in their (unused) stadium list.
        const lists = await q.rows<{ id: number; stadium_ids: unknown }>('SELECT id, stadium_ids FROM seasons');
        for (const s of lists) {
          const ids = json<number[]>(s.stadium_ids) ?? [];
          if (ids.includes(id)) await q.run('UPDATE seasons SET stadium_ids = ? WHERE id = ?', [JSON.stringify(ids.filter((x) => x !== id)), s.id]);
        }
        await q.run('DELETE FROM stadiums WHERE id = ?', [id]);
      });
    } catch (e) {
      if (isReferenced(e)) throw conflict('stadium_in_use', `${row.name} is still in use.`);
      throw e;
    }
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- teams and players

  const loadTeams = async (id?: number): Promise<AdminTeam[]> => {
    const where = id ? 'WHERE id = ?' : '';
    const [teams, players, fans] = await Promise.all([
      db.rows<TeamRow>(`SELECT ${TEAM_COLS} FROM teams ${where}`, id ? [id] : []),
      db.rows<PlayerRow>(`SELECT ${PLAYER_COLS} FROM players ${id ? 'WHERE team_id = ?' : ''}`, id ? [id] : []),
      db.rows<{ team_id: number; n: number }>(`SELECT team_id, COUNT(*) AS n FROM users ${id ? 'WHERE team_id = ?' : ''} GROUP BY team_id`, id ? [id] : []),
    ]);
    const fanCount = new Map(fans.map((f) => [f.team_id, Number(f.n)]));
    return teams.sort(byOrder).map((t) => ({
      ...toTeam(
        t,
        players
          .filter((p) => p.team_id === t.id)
          .sort(byOrder)
          .map(toPlayer),
      ),
      sortOrder: t.sort_order,
      fans: fanCount.get(t.id) ?? 0,
    }));
  };

  const loadTeam = async (id: number): Promise<AdminTeam> => {
    const [team] = await loadTeams(id);
    if (!team) throw notFound('Team');
    return team;
  };

  const teamWriteError = (e: unknown): never => {
    if (isDuplicateKey(e)) throw conflict('slug_taken', 'Another team already uses that slug.');
    if ((e as { errno?: number }).errno === 1452) throw invalid('Pick an existing home stadium.');
    throw e;
  };

  r.get('/teams', async (_req, res) => {
    res.json({ teams: await loadTeams() });
  });

  r.get('/teams/:id', async (req, res) => {
    res.json({ team: await loadTeam(idOf(req.params, 'Team')) });
  });

  r.post('/teams', async (req, res) => {
    const t = parseTeam(req.body);
    const order = await nextOrder(db, 'SELECT MAX(sort_order) AS n FROM teams', []);
    let id = 0;
    try {
      ({ insertId: id } = await db.run(
        'INSERT INTO teams (slug, name, short, kit_primary, kit_secondary, kit_trim, kit_pattern, badge, stadium_id, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [t.slug, t.name, t.short, t.primary, t.secondary, t.trim, t.pattern, t.badge, t.stadiumId, order],
      ));
    } catch (e) {
      teamWriteError(e);
    }
    res.status(201).json({ team: await loadTeam(id) });
  });

  // Registered before /teams/:id so 'order' isn't taken for an id.
  r.put('/teams/order', async (req, res) => {
    const ids = idList(obj(req.body).ids, 'ids');
    const all = (await db.rows<{ id: number }>('SELECT id FROM teams')).map((t) => t.id);
    if (!isPermutation(ids, all)) throw invalid('Send every team id once, in the new order.');
    await db.tx((q) => writeOrder(q, 'teams', ids));
    res.json({ ok: true });
  });

  r.put('/teams/:id', async (req, res) => {
    const id = idOf(req.params, 'Team');
    const t = parseTeam(req.body);
    await loadTeam(id);
    try {
      await db.run(
        'UPDATE teams SET slug = ?, name = ?, short = ?, kit_primary = ?, kit_secondary = ?, kit_trim = ?, kit_pattern = ?, badge = ?, stadium_id = ? WHERE id = ?',
        [t.slug, t.name, t.short, t.primary, t.secondary, t.trim, t.pattern, t.badge, t.stadiumId, id],
      );
    } catch (e) {
      teamWriteError(e);
    }
    res.json({ team: await loadTeam(id) });
  });

  r.delete('/teams/:id', async (req, res) => {
    const team = await loadTeam(idOf(req.params, 'Team'));
    if (team.fans > 0) {
      throw conflict(
        'team_has_fans',
        `${team.fans} player${team.fans === 1 ? ' supports' : 's support'} ${team.name}, so it can't be deleted. To hide it from the game, keep fewer than 6 players in its squad.`,
        { fans: team.fans },
      );
    }
    try {
      await db.run('DELETE FROM teams WHERE id = ?', [team.id]);
    } catch (e) {
      if (isReferenced(e)) throw conflict('team_has_fans', `${team.name} is still in use.`);
      throw e;
    }
    res.json({ ok: true });
  });

  const loadPlayer = async (id: number): Promise<PlayerRow> => {
    const p = await db.one<PlayerRow>(`SELECT ${PLAYER_COLS} FROM players WHERE id = ?`, [id]);
    if (!p) throw notFound('Player');
    return p;
  };

  r.post('/teams/:id/players', async (req, res) => {
    const team = await loadTeam(idOf(req.params, 'Team'));
    const p = parsePlayer(req.body);
    const order = await nextOrder(db, 'SELECT MAX(sort_order) AS n FROM players WHERE team_id = ?', [team.id]);
    const { insertId } = await db.run('INSERT INTO players (team_id, name, shirt_number, position, face, photo, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      team.id,
      p.name,
      p.number,
      p.position,
      JSON.stringify(p.face),
      p.photo,
      order,
    ]);
    res.status(201).json({ player: toPlayer(await loadPlayer(insertId)) });
  });

  r.put('/teams/:id/players/order', async (req, res) => {
    const teamId = idOf(req.params, 'Team');
    const ids = idList(obj(req.body).ids, 'ids');
    const all = (await db.rows<{ id: number }>('SELECT id FROM players WHERE team_id = ?', [teamId])).map((p) => p.id);
    if (!isPermutation(ids, all)) throw invalid("Send every player id in the team's squad once, in the new order.");
    await db.tx((q) => writeOrder(q, 'players', ids));
    res.json({ ok: true });
  });

  r.put('/players/:id', async (req, res) => {
    const id = idOf(req.params, 'Player');
    const p = parsePlayer(req.body);
    await loadPlayer(id);
    await db.run('UPDATE players SET name = ?, shirt_number = ?, position = ?, face = ?, photo = ? WHERE id = ?', [p.name, p.number, p.position, JSON.stringify(p.face), p.photo, id]);
    res.json({ player: toPlayer(await loadPlayer(id)) });
  });

  r.delete('/players/:id', async (req, res) => {
    const { affectedRows } = await db.run('DELETE FROM players WHERE id = ?', [idOf(req.params, 'Player')]);
    if (!affectedRows) throw notFound('Player');
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- seasons and levels

  const playCounts = async (where = '', params: unknown[] = []): Promise<Map<number, { plays: number; wins: number }>> => {
    const rows = await db.rows<{ level_id: number; plays: number; wins: number }>(
      `SELECT level_id, COUNT(*) AS plays, COALESCE(SUM(status = 'won'), 0) AS wins FROM runs WHERE status <> 'rejected' ${where} GROUP BY level_id`,
      params,
    );
    return new Map(rows.map((x) => [Number(x.level_id), { plays: Number(x.plays), wins: Number(x.wins) }]));
  };

  const adminLevel = (row: LevelRowT, counts: Map<number, { plays: number; wins: number }>): AdminLevel => {
    const definition = toLevel(row);
    const c = counts.get(row.id);
    return {
      id: row.id,
      seasonId: row.season_id,
      status: row.status,
      sortOrder: row.sort_order,
      version: row.version,
      definition,
      check: checkLevel(definition),
      plays: c?.plays ?? 0,
      wins: c?.wins ?? 0,
      live: null,
      updatedAt: iso(row.updated_at)!,
    };
  };

  const loadSeasons = async (id?: number): Promise<AdminSeason[]> => {
    const [seasons, levels, counts] = await Promise.all([
      db.rows<SeasonRow>(`SELECT ${SEASON_COLS} FROM seasons ${id ? 'WHERE id = ?' : ''}`, id ? [id] : []),
      db.rows<LevelRowT>(`SELECT ${LEVEL_COLS} FROM levels ${id ? 'WHERE season_id = ?' : ''}`, id ? [id] : []),
      id ? playCounts('AND season_id = ?', [id]) : playCounts(),
    ]);
    return seasons.sort(byOrder).map((s) => ({
      id: s.id,
      name: s.name,
      venue: s.venue,
      stadiums: json<number[]>(s.stadium_ids) ?? [],
      pitch: s.pitch,
      startsAt: iso(s.starts_at),
      endsAt: iso(s.ends_at),
      status: s.status,
      sortOrder: s.sort_order,
      levels: levels
        .filter((l) => l.season_id === s.id)
        .sort(byOrder)
        .map((l) => adminLevel(l, counts)),
    }));
  };

  const loadSeason = async (id: number): Promise<AdminSeason> => {
    const [season] = await loadSeasons(id);
    if (!season) throw notFound('Season');
    return season;
  };

  const loadLevelRow = async (id: number): Promise<LevelRowT> => {
    const row = await db.one<LevelRowT>(`SELECT ${LEVEL_COLS} FROM levels WHERE id = ?`, [id]);
    if (!row) throw notFound('Level');
    return row;
  };

  const loadLevel = async (id: number): Promise<AdminLevel> => {
    const row = await loadLevelRow(id);
    const [counts, stats, season] = await Promise.all([
      playCounts('AND level_id = ?', [id]),
      loadLiveStats(db, id),
      db.one<{ pitch: string }>('SELECT pitch FROM seasons WHERE id = ?', [row.season_id]),
    ]);
    const level = adminLevel(row, counts);
    level.pitch = season?.pitch ?? DEFAULT_PITCH;
    const stat = stats.get(id);
    level.live = stat ? { wins: stat.wins, minWins: MIN_WINS, times: liveTimes(stat) } : null;
    return level;
  };

  const checkStadiums = async (ids: readonly number[]): Promise<void> => {
    if (!ids.length) return;
    const found = new Set((await db.rows<{ id: number }>('SELECT id FROM stadiums WHERE id IN (?)', [ids])).map((s) => s.id));
    const missing = ids.filter((i) => !found.has(i));
    if (missing.length) throw invalid(`Unknown stadium id${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`);
  };

  const listNeedsStadium = (s: { venue: string; stadiums: readonly number[] }): void => {
    if (s.venue === 'list' && s.stadiums.length === 0) throw new HttpError(422, 'season_invalid', 'Add at least one stadium to the list before publishing.');
  };

  r.get('/seasons', async (_req, res) => {
    res.json({ seasons: await loadSeasons() });
  });

  r.put('/seasons/order', async (req, res) => {
    const ids = idList(obj(req.body).ids, 'ids');
    const all = (await db.rows<{ id: number }>('SELECT id FROM seasons')).map((s) => s.id);
    if (!isPermutation(ids, all)) throw invalid('Send every season id once, in the new order.');
    await db.tx((q) => writeOrder(q, 'seasons', ids));
    res.json({ ok: true });
  });

  r.get('/seasons/:id', async (req, res) => {
    res.json({ season: await loadSeason(idOf(req.params, 'Season')) });
  });

  r.post('/seasons', async (req, res) => {
    const s = parseSeason(req.body);
    await checkStadiums(s.stadiums);
    const order = await nextOrder(db, 'SELECT MAX(sort_order) AS n FROM seasons', []);
    const used = new Set((await db.rows<{ pitch: string }>('SELECT pitch FROM seasons')).map((x) => x.pitch.toLowerCase()));
    const pitch = s.pitch ?? PITCH_COLORS.find((c) => !used.has(c)) ?? DEFAULT_PITCH;
    const { insertId } = await db.run(
      "INSERT INTO seasons (name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)",
      [s.name, s.venue, JSON.stringify(s.stadiums), pitch, s.startsAt, s.endsAt, order],
    );
    res.status(201).json({ season: await loadSeason(insertId) });
  });

  r.put('/seasons/:id', async (req, res) => {
    const id = idOf(req.params, 'Season');
    const s = parseSeason(req.body);
    const current = await loadSeason(id);
    await checkStadiums(s.stadiums);
    if (current.status === 'published') listNeedsStadium(s);
    await db.run('UPDATE seasons SET name = ?, venue = ?, stadium_ids = ?, pitch = ?, starts_at = ?, ends_at = ? WHERE id = ?', [
      s.name,
      s.venue,
      JSON.stringify(s.stadiums),
      s.pitch ?? current.pitch,
      s.startsAt,
      s.endsAt,
      id,
    ]);
    res.json({ season: await loadSeason(id) });
  });

  r.post('/seasons/:id/publish', async (req, res) => {
    const season = await loadSeason(idOf(req.params, 'Season'));
    listNeedsStadium(season);
    await db.run("UPDATE seasons SET status = 'published' WHERE id = ?", [season.id]);
    res.json({ season: await loadSeason(season.id) });
  });

  r.post('/seasons/:id/unpublish', async (req, res) => {
    const id = idOf(req.params, 'Season');
    await loadSeason(id);
    await db.run("UPDATE seasons SET status = 'draft' WHERE id = ?", [id]);
    res.json({ season: await loadSeason(id) });
  });

  r.delete('/seasons/:id', async (req, res) => {
    const season = await loadSeason(idOf(req.params, 'Season'));
    const runs = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM runs WHERE season_id = ?', [season.id]);
    const n = Number(runs?.n ?? 0);
    if (n > 0 && req.query.force !== '1') {
      throw conflict('season_has_runs', `${season.name} has been played ${n} time${n === 1 ? '' : 's'}. Deleting it also deletes those runs and the season's tables.`, { runs: n });
    }
    await db.run('DELETE FROM seasons WHERE id = ?', [season.id]);
    res.json({ ok: true });
  });

  r.post('/seasons/:id/levels', async (req, res) => {
    const season = await loadSeason(idOf(req.params, 'Season'));
    const def = parseLevelDef(obj(req.body).definition);
    const order = await nextOrder(db, 'SELECT MAX(sort_order) AS n FROM levels WHERE season_id = ?', [season.id]);
    const { insertId } = await db.run("INSERT INTO levels (season_id, sort_order, status, name, definition, version) VALUES (?, ?, 'draft', ?, ?, 1)", [
      season.id,
      order,
      def.name.slice(0, 80),
      JSON.stringify(def),
    ]);
    res.status(201).json({ level: await loadLevel(insertId) });
  });

  r.put('/seasons/:id/levels/order', async (req, res) => {
    const seasonId = idOf(req.params, 'Season');
    const ids = idList(obj(req.body).ids, 'ids');
    const all = (await db.rows<{ id: number }>('SELECT id FROM levels WHERE season_id = ?', [seasonId])).map((l) => l.id);
    if (!isPermutation(ids, all)) throw invalid("Send every level id in the season once, in the new order.");
    await db.tx((q) => writeOrder(q, 'levels', ids));
    res.json({ ok: true });
  });

  r.get('/levels/:id', async (req, res) => {
    res.json({ level: await loadLevel(idOf(req.params, 'Level')) });
  });

  r.put('/levels/:id', async (req, res) => {
    const id = idOf(req.params, 'Level');
    const def = parseLevelDef(obj(req.body).definition);
    const row = await loadLevelRow(id);
    const level: LevelDef = { ...def, id };
    if (row.status === 'published') {
      const { errors } = checkLevel(level);
      if (errors.length) throw levelError(errors, 'saving a published level (or unpublish it first)');
    }
    const changed = stableStringify(def) !== stableStringify(json(row.definition));
    await db.run('UPDATE levels SET name = ?, definition = ?, version = version + ? WHERE id = ?', [def.name.slice(0, 80), JSON.stringify(def), changed ? 1 : 0, id]);
    res.json({ level: await loadLevel(id) });
  });

  r.post('/levels/:id/publish', async (req, res) => {
    const row = await loadLevelRow(idOf(req.params, 'Level'));
    const { errors } = checkLevel(toLevel(row));
    if (errors.length) throw levelError(errors, 'publishing');
    await db.run("UPDATE levels SET status = 'published' WHERE id = ?", [row.id]);
    res.json({ level: await loadLevel(row.id) });
  });

  r.post('/levels/:id/unpublish', async (req, res) => {
    const row = await loadLevelRow(idOf(req.params, 'Level'));
    await db.run("UPDATE levels SET status = 'draft' WHERE id = ?", [row.id]);
    res.json({ level: await loadLevel(row.id) });
  });

  r.post('/levels/:id/duplicate', async (req, res) => {
    const row = await loadLevelRow(idOf(req.params, 'Level'));
    const def = json<Omit<LevelDef, 'id'>>(row.definition);
    const copy = { ...def, name: `${def.name} (copy)`.slice(0, 60) };
    const id = await db.tx(async (q) => {
      // Right after the original.
      await q.run('UPDATE levels SET sort_order = sort_order + 1 WHERE season_id = ? AND sort_order > ?', [row.season_id, row.sort_order]);
      const { insertId } = await q.run("INSERT INTO levels (season_id, sort_order, status, name, definition, version) VALUES (?, ?, 'draft', ?, ?, 1)", [
        row.season_id,
        row.sort_order + 1,
        copy.name,
        JSON.stringify(copy),
      ]);
      return insertId;
    });
    res.status(201).json({ level: await loadLevel(id) });
  });

  r.delete('/levels/:id', async (req, res) => {
    const row = await loadLevelRow(idOf(req.params, 'Level'));
    const runs = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM runs WHERE level_id = ?', [row.id]);
    const n = Number(runs?.n ?? 0);
    if (n > 0 && req.query.force !== '1') {
      throw conflict('level_has_runs', `${row.name || 'This level'} has been played ${n} time${n === 1 ? '' : 's'}. Deleting it also deletes those runs and the season points scored on it.`, {
        runs: n,
      });
    }
    await db.run('DELETE FROM levels WHERE id = ?', [row.id]);
    res.json({ ok: true });
  });

  return r;
}
