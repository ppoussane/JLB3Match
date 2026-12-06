/**
 * Random levels added to each built-in season: four a season, one of each difficulty, spread through it. They were
 * drawn by randomLevel (generate.ts) and their moves, stars and times set by tuneLevel (simulate.ts) with 40 games
 * per simulated player, so each plays at its difficulty. In the first season the early ones only use what the
 * levels before them have shown.
 *
 * `after` is the built-in level each one comes after. A database filled before these existed gets them once, in
 * the same places (server/src/seed.ts).
 */
import type { LevelDef } from '../core/types';
import type { SeasonDef, Venue } from './types';

export interface BonusLevel {
  seasonId: number;
  /** Comes after this level of the season (or last, if the season no longer has it). */
  after: number;
  level: LevelDef;
}

const items = (list: [string, number, number, number][]): NonNullable<LevelDef['board']>['items'] =>
  list.map(([type, r, c, hp]) => ({ type: type as 'ice' | 'frozen' | 'stone' | 'bus', r, c, hp }));

export const BONUS_LEVELS: BonusLevel[] = [
  {
    seasonId: 1,
    after: 3,
    level: {
      id: 43,
      name: 'Transfer Window',
      intro: 'Get the whole squad together',
      difficulty: 'easy',
      rows: 9,
      cols: 9,
      colors: 4,
      moves: 12,
      goals: [{ type: 'collect', color: 0, count: 24 }],
      stars: [8500, 18000, 24000],
      times: { average: 20, top10: 6, record: 3 },
      board: {
        shape: ['###...###', '#########', '#########', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..'],
        items: items([]),
      },
    },
  },
  {
    seasonId: 1,
    after: 6,
    level: {
      id: 44,
      name: 'Through Ball',
      intro: 'Bring the footballs down through the defence',
      difficulty: 'medium',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 45,
      goals: [{ type: 'balls', count: 2 }, { type: 'ice', count: 17 }],
      ballsOnBoard: 1,
      stars: [35000, 51000, 59500],
      times: { average: 85, top10: 33, record: 22 },
      board: {
        shape: ['..#####..', '.#######.', '#########', '#########', '#########', '#########', '#########', '.#######.', '..#####..'],
        items: items([['ice', 5, 0, 1], ['ice', 5, 8, 1], ['ice', 5, 1, 1], ['ice', 5, 7, 1], ['ice', 5, 2, 1], ['ice', 5, 6, 1], ['ice', 5, 3, 1], ['ice', 5, 5, 1], ['ice', 5, 4, 1], ['ice', 6, 0, 2], ['ice', 6, 8, 2], ['ice', 6, 1, 1], ['ice', 6, 7, 1], ['ice', 6, 2, 1], ['ice', 6, 6, 1], ['ice', 6, 3, 1], ['ice', 6, 5, 1]]),
      },
    },
  },
  {
    seasonId: 1,
    after: 9,
    level: {
      id: 45,
      name: 'Ice Cold',
      intro: 'Set the frozen players free',
      difficulty: 'hard',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 29,
      goals: [{ type: 'frozen', count: 9 }, { type: 'ice', count: 18 }, { type: 'collect', color: 0, count: 30 }],
      stars: [17000, 25000, 32000],
      times: { average: 75, top10: 35, record: 24 },
      board: {
        shape: ['#########', '#########', '#########', '###...###', '###...###', '###...###', '#########', '#########', '#########'],
        items: items([['frozen', 2, 4, 1], ['frozen', 4, 2, 1], ['frozen', 4, 6, 1], ['frozen', 6, 4, 1], ['frozen', 1, 4, 2], ['frozen', 2, 3, 1], ['frozen', 2, 5, 1], ['frozen', 3, 2, 1], ['frozen', 3, 6, 1], ['ice', 2, 0, 2], ['ice', 2, 8, 2], ['ice', 2, 1, 2], ['ice', 2, 7, 2], ['ice', 4, 2, 2], ['ice', 4, 6, 2], ['ice', 4, 0, 1], ['ice', 4, 8, 1], ['ice', 6, 2, 2], ['ice', 6, 6, 2], ['ice', 2, 3, 1], ['ice', 2, 5, 1], ['ice', 2, 2, 1], ['ice', 2, 6, 1], ['ice', 6, 3, 2], ['ice', 6, 5, 2], ['ice', 6, 1, 1], ['ice', 6, 7, 1]]),
      },
    },
  },
  {
    seasonId: 1,
    after: 11,
    level: {
      id: 46,
      name: 'Rocky Road',
      intro: 'Break through the stones',
      difficulty: 'very hard',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 18,
      goals: [{ type: 'stone', count: 11 }, { type: 'collect', color: 1, count: 27 }, { type: 'ice', count: 26 }],
      stars: [22500, 33500, 46000],
      times: { average: 50, top10: 23, record: 17 },
      board: {
        shape: ['#########', '#########', '#########', '#########', '#########', '#########', '#########', '#########', '#########'],
        items: items([['stone', 4, 4, 1], ['stone', 4, 3, 2], ['stone', 4, 5, 2], ['stone', 2, 4, 1], ['stone', 4, 2, 1], ['stone', 4, 6, 1], ['stone', 6, 4, 1], ['stone', 2, 3, 2], ['stone', 2, 5, 2], ['stone', 4, 1, 1], ['stone', 4, 7, 1], ['ice', 0, 4, 2], ['ice', 8, 4, 1], ['ice', 7, 3, 2], ['ice', 7, 5, 2], ['ice', 0, 2, 1], ['ice', 0, 6, 1], ['ice', 6, 2, 2], ['ice', 6, 6, 2], ['ice', 1, 1, 2], ['ice', 1, 7, 2], ['ice', 7, 1, 2], ['ice', 7, 7, 2], ['ice', 0, 0, 2], ['ice', 0, 8, 2], ['ice', 4, 0, 1], ['ice', 4, 8, 1], ['ice', 5, 3, 2], ['ice', 5, 5, 2], ['ice', 1, 3, 1], ['ice', 1, 5, 1], ['ice', 2, 2, 2], ['ice', 2, 6, 2], ['ice', 2, 0, 1], ['ice', 2, 8, 1], ['ice', 6, 0, 1], ['ice', 6, 8, 1]]),
      },
    },
  },
  {
    seasonId: 2,
    after: 14,
    level: {
      id: 47,
      name: 'Scouting Trip',
      intro: 'Collect the players you need',
      difficulty: 'easy',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 23,
      goals: [{ type: 'collect', color: 2, count: 30 }, { type: 'frozen', count: 6 }],
      stars: [13000, 26000, 32000],
      times: { average: 35, top10: 13, record: 8 },
      board: {
        shape: ['#########', '#########', '#########', '#########', '#########', '#########', '#########', '#########', '#########'],
        items: items([['frozen', 4, 4, 1], ['frozen', 3, 4, 1], ['frozen', 4, 3, 1], ['frozen', 4, 5, 1], ['frozen', 5, 4, 1], ['frozen', 2, 4, 1]]),
      },
    },
  },
  {
    seasonId: 2,
    after: 16,
    level: {
      id: 48,
      name: 'Traffic Jam',
      intro: 'Break down the bus they parked',
      difficulty: 'medium',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 38,
      goals: [{ type: 'bus', count: 1 }, { type: 'ice', count: 19 }],
      stars: [12000, 20500, 25500],
      times: { average: 95, top10: 45, record: 34 },
      board: {
        shape: ['##.....##', '###...###', '.###.###.', '..#####..', '...###...', '..#####..', '.###.###.', '###...###', '##.....##'],
        items: items([['bus', 6, 5, 5], ['ice', 4, 4, 1], ['ice', 3, 4, 2], ['ice', 4, 3, 2], ['ice', 4, 5, 2], ['ice', 5, 4, 1], ['ice', 3, 3, 2], ['ice', 3, 5, 2], ['ice', 5, 3, 1], ['ice', 5, 5, 1], ['ice', 2, 3, 2], ['ice', 2, 5, 2], ['ice', 3, 2, 1], ['ice', 3, 6, 1], ['ice', 5, 2, 1], ['ice', 5, 6, 1], ['ice', 2, 2, 2], ['ice', 2, 6, 2], ['ice', 1, 2, 1], ['ice', 1, 6, 1]]),
      },
    },
  },
  {
    seasonId: 2,
    after: 18,
    level: {
      id: 49,
      name: 'Big Freeze',
      intro: 'Clear every sheet of ice',
      difficulty: 'hard',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 20,
      goals: [{ type: 'ice', count: 12 }],
      stars: [10000, 16500, 21500],
      times: { average: 45, top10: 16, record: 9 },
      board: {
        shape: ['#########', '#########', '#########', '###...###', '###...###', '###...###', '#########', '#########', '#########'],
        items: items([['ice', 5, 0, 1], ['ice', 5, 8, 1], ['ice', 5, 1, 1], ['ice', 5, 7, 1], ['ice', 5, 2, 2], ['ice', 5, 6, 2], ['ice', 6, 0, 1], ['ice', 6, 8, 1], ['ice', 6, 1, 1], ['ice', 6, 7, 1], ['ice', 6, 2, 1], ['ice', 6, 6, 1]]),
      },
    },
  },
  {
    seasonId: 2,
    after: 20,
    level: {
      id: 50,
      name: 'Counter Attack',
      intro: 'Get the footballs down to the goal line',
      difficulty: 'very hard',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 22,
      goals: [{ type: 'balls', count: 3 }, { type: 'ice', count: 22 }, { type: 'collect', color: 1, count: 21 }],
      ballsOnBoard: 2,
      stars: [18000, 24500, 28000],
      times: { average: 60, top10: 28, record: 20 },
      board: {
        shape: ['###...###', '#########', '#########', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..'],
        items: items([['ice', 4, 4, 2], ['ice', 3, 4, 2], ['ice', 4, 3, 2], ['ice', 4, 5, 2], ['ice', 5, 4, 2], ['ice', 2, 4, 1], ['ice', 3, 3, 1], ['ice', 3, 5, 1], ['ice', 4, 2, 2], ['ice', 4, 6, 2], ['ice', 5, 3, 2], ['ice', 5, 5, 2], ['ice', 6, 4, 1], ['ice', 1, 4, 2], ['ice', 2, 3, 1], ['ice', 2, 5, 1], ['ice', 3, 2, 1], ['ice', 3, 6, 1], ['ice', 5, 2, 1], ['ice', 5, 6, 1], ['ice', 6, 3, 1], ['ice', 6, 5, 1]]),
      },
    },
  },
  {
    seasonId: 3,
    after: 24,
    level: {
      id: 51,
      name: 'Icebreaker',
      intro: 'Set the frozen players free',
      difficulty: 'easy',
      rows: 9,
      cols: 9,
      colors: 4,
      moves: 14,
      goals: [{ type: 'frozen', count: 6 }],
      stars: [15000, 33500, 49000],
      times: { average: 20, top10: 5, record: 3 },
      board: {
        shape: ['..#####..', '.#######.', '#########', '#########', '#########', '#########', '#########', '.#######.', '..#####..'],
        items: items([['frozen', 7, 2, 1], ['frozen', 7, 6, 1], ['frozen', 6, 3, 1], ['frozen', 6, 5, 1], ['frozen', 2, 1, 1], ['frozen', 2, 7, 1]]),
      },
    },
  },
  {
    seasonId: 3,
    after: 26,
    level: {
      id: 52,
      name: 'Rough Pitch',
      intro: 'Match next to the stones to smash them',
      difficulty: 'medium',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 12,
      goals: [{ type: 'stone', count: 9 }, { type: 'collect', color: 3, count: 22 }],
      stars: [8000, 14000, 17500],
      times: { average: 25, top10: 11, record: 7 },
      board: {
        shape: ['..#####..', '.#######.', '#########', '#########', '#########', '#########', '#########', '.#######.', '..#####..'],
        items: items([['stone', 4, 4, 2], ['stone', 4, 3, 1], ['stone', 4, 5, 1], ['stone', 2, 4, 1], ['stone', 4, 2, 1], ['stone', 4, 6, 1], ['stone', 6, 4, 1], ['stone', 2, 3, 1], ['stone', 2, 5, 1]]),
      },
    },
  },
  {
    seasonId: 3,
    after: 28,
    level: {
      id: 53,
      name: 'Ten Behind the Ball',
      intro: 'Break down the bus they parked',
      difficulty: 'hard',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 45,
      goals: [{ type: 'bus', count: 2 }, { type: 'collect', color: 4, count: 20 }, { type: 'frozen', count: 10 }],
      stars: [15000, 25500, 32000],
      times: { average: 130, top10: 63, record: 46 },
      board: {
        shape: ['#########', '#########', '.#######.', '..#####..', '...###...', '...###...', '..#####..', '.#######.', '.#######.'],
        items: items([['bus', 4, 3, 8], ['bus', 6, 3, 6], ['frozen', 3, 4, 2], ['frozen', 5, 4, 1], ['frozen', 2, 4, 1], ['frozen', 3, 3, 1], ['frozen', 3, 5, 1], ['frozen', 5, 3, 1], ['frozen', 5, 5, 1], ['frozen', 1, 4, 2], ['frozen', 2, 3, 2], ['frozen', 2, 5, 2]]),
      },
    },
  },
  {
    seasonId: 3,
    after: 30,
    level: {
      id: 54,
      name: 'Pre-Season',
      intro: 'Get the whole squad together',
      difficulty: 'very hard',
      rows: 9,
      cols: 9,
      colors: 5,
      moves: 35,
      goals: [{ type: 'collect', color: 3, count: 38 }, { type: 'frozen', count: 11 }],
      stars: [14000, 24500, 32000],
      times: { average: 95, top10: 46, record: 33 },
      board: {
        shape: ['#########', '#########', '#########', '###...###', '###...###', '###...###', '#########', '#########', '#########'],
        items: items([['frozen', 2, 4, 2], ['frozen', 4, 2, 2], ['frozen', 4, 6, 2], ['frozen', 6, 4, 2], ['frozen', 1, 4, 2], ['frozen', 2, 3, 2], ['frozen', 2, 5, 2], ['frozen', 3, 2, 1], ['frozen', 3, 6, 1], ['frozen', 4, 1, 2], ['frozen', 4, 7, 2]]),
      },
    },
  },
  {
    seasonId: 4,
    after: 34,
    level: {
      id: 55,
      name: 'Black Ice',
      intro: 'Clear every sheet of ice',
      difficulty: 'easy',
      rows: 11,
      cols: 8,
      colors: 4,
      moves: 36,
      goals: [{ type: 'ice', count: 12 }],
      stars: [28000, 43500, 56000],
      times: { average: 45, top10: 16, record: 10 },
      board: {
        shape: ['########', '########', '########', '########', '###..###', '###..###', '###..###', '###..###', '###..###', '###..###', '###..###'],
        items: items([['ice', 1, 3, 1], ['ice', 1, 4, 1], ['ice', 9, 1, 1], ['ice', 9, 6, 1], ['ice', 9, 2, 1], ['ice', 9, 5, 1], ['ice', 8, 2, 1], ['ice', 8, 5, 1], ['ice', 8, 1, 1], ['ice', 8, 6, 1], ['ice', 8, 0, 1], ['ice', 8, 7, 1]]),
      },
    },
  },
  {
    seasonId: 4,
    after: 36,
    level: {
      id: 56,
      name: 'Goal Fest',
      intro: 'Rack up the points',
      difficulty: 'medium',
      rows: 11,
      cols: 8,
      colors: 5,
      moves: 18,
      goals: [{ type: 'score', target: 9500 }, { type: 'ice', count: 10 }],
      stars: [14500, 22000, 31500],
      times: { average: 40, top10: 15, record: 10 },
      board: {
        shape: ['..####..', '..####..', '.######.', '########', '########', '########', '########', '########', '########', '########', '########'],
        items: items([['ice', 0, 3, 1], ['ice', 0, 4, 1], ['ice', 10, 3, 1], ['ice', 10, 4, 1], ['ice', 9, 2, 1], ['ice', 9, 5, 1], ['ice', 10, 1, 1], ['ice', 10, 6, 1], ['ice', 6, 1, 1], ['ice', 6, 6, 1]]),
      },
    },
  },
  {
    seasonId: 4,
    after: 38,
    level: {
      id: 57,
      name: 'Last Stop',
      intro: 'Break down the bus they parked',
      difficulty: 'hard',
      rows: 11,
      cols: 8,
      colors: 5,
      moves: 23,
      goals: [{ type: 'bus', count: 1 }, { type: 'stone', count: 10 }],
      stars: [9000, 18000, 24000],
      times: { average: 60, top10: 25, record: 17 },
      board: {
        shape: ['########', '########', '########', '##....##', '########', '########', '########', '##....##', '########', '########', '########'],
        items: items([['bus', 2, 2, 8], ['stone', 10, 1, 1], ['stone', 10, 6, 1], ['stone', 3, 0, 1], ['stone', 3, 7, 1], ['stone', 5, 0, 2], ['stone', 5, 7, 2], ['stone', 1, 0, 2], ['stone', 1, 7, 2], ['stone', 8, 3, 2], ['stone', 8, 4, 2]]),
      },
    },
  },
  {
    seasonId: 4,
    after: 40,
    level: {
      id: 58,
      name: 'Route One',
      intro: 'Bring the footballs down through the defence',
      difficulty: 'very hard',
      rows: 11,
      cols: 8,
      colors: 5,
      moves: 33,
      goals: [{ type: 'balls', count: 3 }, { type: 'collect', color: 4, count: 33 }],
      ballsOnBoard: 1,
      stars: [21000, 34000, 49500],
      times: { average: 90, top10: 40, record: 29 },
      board: {
        shape: ['########', '########', '########', '########', '###..###', '###..###', '###..###', '########', '########', '########', '########'],
        items: items([]),
      },
    },
  },
];

/**
 * Where a level that comes after level `after` goes in a season (last when the season doesn't have that level),
 * and the season's stadium list once it is in: a season with a stadium for each level gets one more, the ground of
 * the level before, so every level already there is still played where it was.
 */
export function placeBonus(levelIds: readonly number[], venue: Venue, stadiums: readonly number[], after: number): { index: number; stadiums: number[] } {
  const i = levelIds.indexOf(after);
  const index = i >= 0 ? i + 1 : levelIds.length;
  const perLevel = venue === 'list' && stadiums.length > 1 && stadiums.length >= levelIds.length;
  return { index, stadiums: perLevel ? [...stadiums.slice(0, index), stadiums[Math.max(0, index - 1)], ...stadiums.slice(index)] : [...stadiums] };
}

/** A season with its bonus levels put in. */
export function withBonusLevels(season: SeasonDef, bonus: readonly BonusLevel[] = BONUS_LEVELS): SeasonDef {
  let levels = [...season.levels];
  let stadiums = [...season.stadiums];
  for (const b of bonus) {
    if (b.seasonId !== season.id) continue;
    const placed = placeBonus(
      levels.map((l) => l.id),
      season.venue,
      stadiums,
      b.after,
    );
    levels = [...levels.slice(0, placed.index), b.level, ...levels.slice(placed.index)];
    stadiums = placed.stadiums;
  }
  return { ...season, levels, stadiums };
}

/** The other way: a season without these bonus levels, and without the stadiums withBonusLevels gave them. */
export function withoutBonusLevels(season: SeasonDef, ids: ReadonlySet<number>): SeasonDef {
  const at = season.levels.flatMap((l, i) => (ids.has(l.id) ? [i] : []));
  if (at.length === 0) return season;
  const perLevel = season.venue === 'list' && season.stadiums.length > 1 && season.stadiums.length >= season.levels.length;
  return {
    ...season,
    levels: season.levels.filter((l) => !ids.has(l.id)),
    stadiums: perLevel ? season.stadiums.filter((_, i) => !at.includes(i)) : season.stadiums,
  };
}
