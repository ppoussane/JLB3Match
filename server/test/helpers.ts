import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { Content } from '@game/content/types';
import { Match3 } from '@game/core/match3';
import type { HistoryEntry, LevelDef } from '@game/core/types';
import type { ContentRows } from '../src/content';
import type { LevelRow, PlayerRow, SeasonRow, StadiumRow, TeamRow } from '../src/model';
import { seedRows } from '../src/seed';

export const DEFAULT_LEVELS: LevelDef[] = DEFAULT_CONTENT.seasons.flatMap((s) => s.levels);

/** Plays a level with the engine the way a simple player would (the first working swap each turn). */
export function playLevel(level: LevelDef, seed: number, maxSwaps = Infinity): { game: Match3; history: HistoryEntry[] } {
  const game = new Match3(level, seed);
  let swaps = 0;
  while (!game.isComplete() && game.movesLeft > 0 && swaps < maxSwaps) {
    const hint = game.findHint();
    if (!hint) break;
    if (!game.trySwap(hint[0], hint[1]).valid) break;
    swaps++;
  }
  return { game, history: structuredClone(game.history) };
}

/** A built-in level with an easy score goal, so a simple player wins it with moves to spare. */
export const easyLevel = (base: LevelDef = DEFAULT_LEVELS[0]): LevelDef => ({
  ...structuredClone(base),
  moves: 30,
  goals: [{ type: 'score', target: 400 }],
  stars: [1000, 20000, 40000],
  times: { average: 60, top10: 40, record: 30 },
});

/** The rows MySQL would return after seeding `content` (JSON columns already parsed by mysql2). */
export function rowsFrom(content: Content): ContentRows {
  const seed = seedRows(content);
  return {
    stadiums: seed.stadiums.map(([id, name, city, capacity, sky, seats, accent, grass, image]) => ({ id, name, city, capacity, sky, seats, accent, grass, image }) as StadiumRow),
    teams: seed.teams.map(
      ([id, slug, name, short, kit_primary, kit_secondary, kit_trim, kit_pattern, badge, stadium_id, sort_order]) =>
        ({ id, slug, name, short, kit_primary, kit_secondary, kit_trim, kit_pattern, badge, stadium_id, sort_order }) as TeamRow,
    ),
    players: seed.players.map(
      ([id, team_id, name, shirt_number, position, face, photo, sort_order]) =>
        ({ id, team_id, name, shirt_number, position, face: JSON.parse(face as string), photo, sort_order }) as PlayerRow,
    ),
    seasons: seed.seasons.map(
      ([id, name, venue, stadium_ids, pitch, starts_at, ends_at, status, sort_order]) =>
        ({ id, name, venue, stadium_ids: JSON.parse(stadium_ids as string), pitch, starts_at, ends_at, status, sort_order }) as SeasonRow,
    ),
    levels: seed.levels.map(
      ([id, season_id, sort_order, status, name, definition, version]) =>
        ({ id, season_id, sort_order, status, name, definition: JSON.parse(definition as string), version }) as LevelRow,
    ),
    stats: new Map(),
  };
}

