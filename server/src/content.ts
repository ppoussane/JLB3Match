/**
 * GET /api/content: what the game shows. Built from the database, kept in memory, and rebuilt after admin
 * writes and every few minutes (so live speed times follow the players).
 */
import { createHash } from 'node:crypto';
import type { Content, SeasonDef, TeamDef } from '@game/content/types';
import type { LevelDef, SpeedTimes } from '@game/core/types';
import type { Queryable } from './db';
import { type LiveStat, currentTimes, loadLiveStats } from './livetimes';
import { type LevelRow, type PlayerRow, type SeasonRow, type StadiumRow, type TeamRow, byOrder, iso, json, toLevel, toPlayer, toStadium, toTeam } from './model';

/** A team needs this many players to appear in the game. */
export const MIN_SQUAD = 6;

export interface ContentRows {
  stadiums: StadiumRow[];
  teams: TeamRow[];
  players: PlayerRow[];
  seasons: SeasonRow[];
  levels: LevelRow[];
  stats: Map<number, LiveStat>;
}

export interface BuiltContent {
  content: Content;
  /** Published levels: current version and the times runs are measured against. */
  levels: Map<number, { version: number; times: SpeedTimes; seasonId: number }>;
}

/** Pure: rows in, Content out. Only published seasons and levels; seasons without a published level are left out. */
export function buildContent(rows: ContentRows): BuiltContent {
  const playersByTeam = new Map<number, PlayerRow[]>();
  for (const p of rows.players) {
    const list = playersByTeam.get(p.team_id) ?? [];
    list.push(p);
    playersByTeam.set(p.team_id, list);
  }
  const teams: TeamDef[] = [...rows.teams]
    .sort(byOrder)
    .map((t) => toTeam(t, (playersByTeam.get(t.id) ?? []).sort(byOrder).map(toPlayer)))
    .filter((t) => t.players.length >= MIN_SQUAD);

  const stadiums = [...rows.stadiums].sort((a, b) => a.id - b.id).map(toStadium);
  const levelsBySeason = new Map<number, LevelRow[]>();
  for (const l of rows.levels) {
    if (l.status !== 'published') continue;
    const list = levelsBySeason.get(l.season_id) ?? [];
    list.push(l);
    levelsBySeason.set(l.season_id, list);
  }
  const levelInfo: BuiltContent['levels'] = new Map();
  const seasons: SeasonDef[] = [];
  for (const s of [...rows.seasons].sort(byOrder)) {
    if (s.status !== 'published') continue;
    const levels: LevelDef[] = (levelsBySeason.get(s.id) ?? []).sort(byOrder).map((row) => {
      const level = toLevel(row);
      const times = currentTimes(level.times, rows.stats.get(row.id));
      levelInfo.set(row.id, { version: row.version, times, seasonId: s.id });
      return { ...level, times };
    });
    if (levels.length === 0) continue;
    seasons.push({
      id: s.id,
      name: s.name,
      venue: s.venue,
      stadiums: json<number[]>(s.stadium_ids) ?? [],
      pitch: s.pitch,
      startsAt: iso(s.starts_at),
      endsAt: iso(s.ends_at),
      levels,
    });
  }
  const body = { teams, stadiums, seasons };
  const version = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { content: { version, ...body }, levels: levelInfo };
}

export async function loadContentRows(q: Queryable): Promise<ContentRows> {
  const [stadiums, teams, players, seasons, levels, stats] = await Promise.all([
    q.rows<StadiumRow>('SELECT id, name, city, capacity, sky, seats, accent, grass, image FROM stadiums'),
    q.rows<TeamRow>('SELECT id, slug, name, short, kit_primary, kit_secondary, kit_trim, kit_pattern, badge, stadium_id, sort_order FROM teams'),
    q.rows<PlayerRow>('SELECT id, team_id, name, shirt_number, position, face, photo, sort_order FROM players'),
    q.rows<SeasonRow>("SELECT id, name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order FROM seasons WHERE status = 'published'"),
    q.rows<LevelRow>(
      `SELECT l.id, l.season_id, l.sort_order, l.status, l.name, l.definition, l.version
         FROM levels l JOIN seasons s ON s.id = l.season_id
        WHERE l.status = 'published' AND s.status = 'published'`,
    ),
    loadLiveStats(q),
  ]);
  return { stadiums, teams, players, seasons, levels, stats };
}

/** In-memory cache with single-flight rebuilds. */
export class ContentCache {
  private built: BuiltContent | null = null;
  private builtAt = 0;
  private pending: Promise<BuiltContent> | null = null;
  private generation = 0;

  constructor(
    private readonly load: () => Promise<ContentRows>,
    private readonly maxAgeMs = 3 * 60_000,
    private readonly onError: (e: unknown) => void = () => undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** The cached content. A stale copy is served while it refreshes in the background; after a write, everyone waits for the new one. */
  async get(): Promise<BuiltContent> {
    if (this.built) {
      if (this.now() - this.builtAt >= this.maxAgeMs && !this.pending) this.refresh().catch(this.onError);
      return this.built;
    }
    return this.refresh();
  }

  /** Rebuilds now (shares a rebuild already in progress). */
  refresh(): Promise<BuiltContent> {
    if (this.pending) return this.pending;
    const gen = this.generation;
    const p = this.load()
      .then((rows) => {
        const built = buildContent(rows);
        if (gen === this.generation) {
          this.built = built;
          this.builtAt = this.now();
        }
        return built;
      })
      .finally(() => {
        if (this.pending === p) this.pending = null;
      });
    this.pending = p;
    return p;
  }

  /** Called after every admin write: the next request rebuilds. */
  invalidate(): void {
    this.generation++;
    this.built = null;
    this.pending = null;
  }
}
