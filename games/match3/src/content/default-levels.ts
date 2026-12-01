/**
 * The levels the game ships with. Moves, stars and times come from simulated players (see simulate.ts),
 * so a level is winnable by casual players and three stars take some skill.
 */
import type { BoardItem, Goal, LevelDef, ObstacleType, SpeedTimes } from '../core/types';
import { BOARD_SIZE, SHAPES } from './board';

type Cell = [number, number];

interface Spec {
  name: string;
  intro: string;
  shape?: keyof typeof SHAPES;
  colors: number;
  moves: number;
  goals: Goal[];
  items?: BoardItem[];
  stars: [number, number, number];
  times: SpeedTimes;
  ballsOnBoard?: number;
}

const level = (id: number, s: Spec): LevelDef => ({
  id,
  name: s.name,
  intro: s.intro,
  rows: BOARD_SIZE,
  cols: BOARD_SIZE,
  colors: s.colors,
  moves: s.moves,
  times: s.times,
  goals: s.goals,
  stars: s.stars,
  ...(s.ballsOnBoard ? { ballsOnBoard: s.ballsOnBoard } : {}),
  board: { shape: [...SHAPES[s.shape ?? 'full'].shape], items: s.items ?? [] },
});

const put = (type: ObstacleType, hp: number, cells: Cell[]): BoardItem[] => cells.map(([r, c]) => ({ type, r, c, hp }));
const bus = (r: number, c: number, hp: number): BoardItem => ({ type: 'bus', r, c, hp });
/** Every cell in a rectangle, inclusive. */
const rect = (r0: number, c0: number, r1: number, c1: number): Cell[] => {
  const out: Cell[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([r, c]);
  return out;
};
const where = (f: (r: number, c: number) => boolean): Cell[] => rect(0, 0, BOARD_SIZE - 1, BOARD_SIZE - 1).filter(([r, c]) => f(r, c));

export const SEASON_1_LEVELS: LevelDef[] = [
  level(1, {
    name: 'Kick-Off',
    intro: 'Collect your first players',
    colors: 5,
    moves: 20,
    goals: [
      { type: 'collect', color: 0, count: 26 },
      { type: 'collect', color: 1, count: 26 },
    ],
    stars: [10000, 23000, 27500],
    times: { average: 30, top10: 11, record: 8 },
  }),
  level(2, {
    name: 'Training Ground',
    intro: 'Score on a plus-shaped pitch',
    shape: 'plus',
    colors: 5,
    moves: 20,
    goals: [{ type: 'score', target: 4000 }],
    stars: [5000, 14000, 19000],
    times: { average: 40, top10: 12, record: 6 },
  }),
  level(3, {
    name: 'First Goal',
    intro: 'Bring the footballs down to the goal',
    colors: 5,
    moves: 36,
    goals: [{ type: 'balls', count: 2 }],
    ballsOnBoard: 1,
    stars: [25500, 42000, 52500],
    times: { average: 65, top10: 22, record: 14 },
  }),
  level(4, {
    name: 'Thin Ice',
    intro: 'Clear the players standing on the ice',
    shape: 'diamond',
    colors: 5,
    moves: 20,
    goals: [{ type: 'ice', count: 25 }],
    items: put('ice', 1, where((r, c) => Math.abs(r - 4) + Math.abs(c - 4) <= 3)),
    stars: [11500, 21000, 26500],
    times: { average: 35, top10: 12, record: 8 },
  }),
  level(5, {
    name: 'Rock Solid',
    intro: 'Match next to the stones to break them',
    colors: 5,
    moves: 18,
    goals: [{ type: 'stone', count: 14 }],
    items: put('stone', 1, [[2, 0], [2, 2], [2, 4], [2, 6], [2, 8], [4, 1], [4, 3], [4, 5], [4, 7], [6, 0], [6, 2], [6, 4], [6, 6], [6, 8]]),
    stars: [11000, 20500, 25500],
    times: { average: 30, top10: 8, record: 6 },
  }),
  level(6, {
    name: 'Frozen Out',
    intro: 'Match the frozen players to set them free',
    colors: 5,
    moves: 21,
    goals: [{ type: 'frozen', count: 12 }],
    items: put('frozen', 1, [[2, 4], [3, 3], [3, 5], [4, 2], [4, 6], [5, 3], [5, 5], [6, 4], [1, 1], [1, 7], [7, 1], [7, 7]]),
    stars: [13000, 26000, 33500],
    times: { average: 35, top10: 12, record: 8 },
  }),
  level(7, {
    name: 'Wing Play',
    intro: 'Two wings and no middle',
    shape: 'wings',
    colors: 5,
    moves: 24,
    goals: [
      { type: 'collect', color: 2, count: 30 },
      { type: 'collect', color: 3, count: 30 },
    ],
    stars: [8500, 17500, 21500],
    times: { average: 55, top10: 24, record: 17 },
  }),
  level(8, {
    name: 'Cross Field',
    intro: 'Play it along the diagonals',
    shape: 'cross',
    colors: 4,
    moves: 21,
    goals: [
      { type: 'collect', color: 0, count: 26 },
      { type: 'collect', color: 3, count: 26 },
    ],
    stars: [5500, 11000, 16500],
    times: { average: 55, top10: 25, record: 19 },
  }),
  level(9, {
    name: 'Park the Bus',
    intro: 'They only defend! Knock the defenders off the bus',
    colors: 5,
    moves: 21,
    goals: [{ type: 'bus', count: 1 }, { type: 'collect', color: 1, count: 25 }],
    items: [bus(6, 3, 7)],
    stars: [10000, 23000, 28500],
    times: { average: 35, top10: 13, record: 9 },
  }),
  level(10, {
    name: 'Centre Circle',
    intro: 'Thick ice round the centre circle',
    shape: 'ring',
    colors: 5,
    moves: 34,
    goals: [{ type: 'ice', count: 16 }],
    items: put('ice', 2, where((r, c) => Math.max(Math.abs(r - 4), Math.abs(c - 4)) === 2)),
    stars: [15000, 29000, 35000],
    times: { average: 75, top10: 29, record: 20 },
  }),
  level(11, {
    name: 'Derby Day',
    intro: 'Score twice in the goalmouth',
    shape: 'goal',
    colors: 4,
    moves: 29,
    goals: [{ type: 'balls', count: 2 }],
    ballsOnBoard: 1,
    stars: [19000, 31000, 38500],
    times: { average: 45, top10: 10, record: 6 },
  }),
  level(12, {
    name: 'Season Finale',
    intro: 'The bus is parked in front of goal',
    colors: 5,
    moves: 32,
    goals: [{ type: 'balls', count: 2 }, { type: 'bus', count: 1 }],
    items: [bus(7, 3, 4)],
    ballsOnBoard: 1,
    stars: [24000, 39500, 51000],
    times: { average: 65, top10: 24, record: 14 },
  }),
];

export const SEASON_2_LEVELS: LevelDef[] = [
  level(13, {
    name: 'Away Kit',
    intro: 'Six players on a round pitch',
    shape: 'circle',
    colors: 6,
    moves: 25,
    goals: [
      { type: 'collect', color: 0, count: 24 },
      { type: 'collect', color: 2, count: 24 },
      { type: 'collect', color: 4, count: 24 },
    ],
    stars: [7500, 16000, 23500],
    times: { average: 60, top10: 26, record: 18 },
  }),
  level(14, {
    name: 'Hourglass',
    intro: 'Thick ice at the narrow waist',
    shape: 'hourglass',
    colors: 5,
    moves: 28,
    goals: [{ type: 'ice', count: 13 }],
    items: put('ice', 2, where((r, c) => r >= 3 && r <= 5 && Math.abs(c - 4) <= Math.abs(r - 4) + 1)),
    stars: [17500, 26000, 33000],
    times: { average: 60, top10: 24, record: 16 },
  }),
  level(15, {
    name: 'Double Decker',
    intro: 'Two buses, one defence',
    colors: 5,
    moves: 22,
    goals: [{ type: 'bus', count: 2 }],
    items: [bus(5, 0, 6), bus(5, 6, 6)],
    stars: [15000, 25500, 33000],
    times: { average: 40, top10: 14, record: 9 },
  }),
  level(16, {
    name: 'Rock Garden',
    intro: 'Hard stones on thin ice',
    colors: 5,
    moves: 30,
    goals: [{ type: 'stone', count: 8 }, { type: 'ice', count: 9 }],
    items: [
      ...put('stone', 2, [[3, 1], [3, 4], [3, 7], [5, 0], [5, 2], [5, 6], [5, 8], [1, 4]]),
      ...put('ice', 1, rect(8, 0, 8, 8)),
    ],
    stars: [24000, 37000, 46000],
    times: { average: 55, top10: 17, record: 10 },
  }),
  level(17, {
    name: 'Cup Tie',
    intro: 'Get the footballs through the cup',
    shape: 'cup',
    colors: 5,
    moves: 36,
    goals: [{ type: 'balls', count: 3 }],
    ballsOnBoard: 2,
    stars: [20000, 29500, 35500],
    times: { average: 80, top10: 33, record: 21 },
  }),
  level(18, {
    name: 'Cold Snap',
    intro: 'Frozen solid: two layers of ice',
    colors: 5,
    moves: 25,
    goals: [{ type: 'frozen', count: 10 }],
    items: [
      ...put('frozen', 2, [[2, 2], [2, 6], [3, 4], [4, 1], [4, 7], [5, 4], [6, 2], [6, 6], [7, 4], [4, 4]]),
      ...put('ice', 1, [[2, 2], [2, 6], [6, 2], [6, 6]]),
    ],
    stars: [18500, 32000, 42000],
    times: { average: 50, top10: 19, record: 12 },
  }),
  level(19, {
    name: 'Shirt Sponsor',
    intro: 'Break the stones on the sleeves',
    shape: 'shirt',
    colors: 5,
    moves: 28,
    goals: [{ type: 'stone', count: 6 }, { type: 'collect', color: 3, count: 28 }],
    items: put('stone', 2, [[1, 0], [2, 1], [1, 8], [2, 7], [2, 0], [2, 8]]),
    stars: [14500, 23000, 28000],
    times: { average: 60, top10: 26, record: 18 },
  }),
  level(20, {
    name: 'Arrowhead',
    intro: 'Straight down the middle',
    shape: 'arrow',
    colors: 4,
    moves: 26,
    goals: [{ type: 'balls', count: 2 }],
    ballsOnBoard: 1,
    stars: [15000, 25500, 30000],
    times: { average: 45, top10: 13, record: 9 },
  }),
  level(21, {
    name: 'Fortress',
    intro: 'A bus and two boulders in front of goal',
    colors: 5,
    moves: 34,
    goals: [{ type: 'balls', count: 2 }, { type: 'bus', count: 1 }],
    items: [bus(7, 3, 6), ...put('stone', 2, [[6, 1], [6, 7]])],
    ballsOnBoard: 1,
    stars: [26500, 40500, 52500],
    times: { average: 75, top10: 27, record: 17 },
  }),
  level(22, {
    name: 'Final Whistle',
    intro: 'Everything they have, in a heart-shaped box',
    shape: 'heart',
    colors: 5,
    moves: 27,
    goals: [{ type: 'bus', count: 1 }, { type: 'ice', count: 5 }, { type: 'collect', color: 0, count: 30 }],
    items: [bus(4, 3, 5), ...put('ice', 2, rect(6, 2, 6, 6))],
    stars: [10500, 23000, 27500],
    times: { average: 60, top10: 26, record: 19 },
  }),
];

/** The third season, a cup run round other clubs' grounds to the final at the National Stadium. */
export const SEASON_3_LEVELS: LevelDef[] = [
  level(23, {
    name: 'First Round',
    intro: 'Three lanes to the next round',
    shape: 'lanes',
    colors: 5,
    moves: 26,
    goals: [
      { type: 'collect', color: 0, count: 20 },
      { type: 'collect', color: 3, count: 20 },
    ],
    stars: [4000, 10500, 15500],
    times: { average: 70, top10: 33, record: 24 },
  }),
  level(24, {
    name: 'The Bridge',
    intro: 'Clear the ice off the bridge',
    shape: 'bridge',
    colors: 5,
    moves: 27,
    goals: [{ type: 'ice', count: 27 }],
    items: put('ice', 1, rect(3, 0, 5, 8)),
    stars: [12000, 21000, 26500],
    times: { average: 55, top10: 22, record: 16 },
  }),
  level(25, {
    name: 'Corner Kick',
    intro: 'Swing the footballs in from the corner',
    shape: 'corner',
    colors: 4,
    moves: 26,
    goals: [{ type: 'balls', count: 2 }],
    ballsOnBoard: 1,
    stars: [22500, 34000, 44000],
    times: { average: 35, top10: 11, record: 7 },
  }),
  level(26, {
    name: 'Holes in the Net',
    intro: 'Pieces drop through the holes',
    shape: 'net',
    colors: 5,
    moves: 24,
    goals: [{ type: 'stone', count: 6 }, { type: 'collect', color: 2, count: 25 }],
    items: put('stone', 2, [[2, 1], [2, 4], [2, 7], [5, 1], [5, 4], [5, 7]]),
    stars: [8500, 19000, 25500],
    times: { average: 50, top10: 19, record: 13 },
  }),
  level(27, {
    name: 'Window Cleaner',
    intro: 'Thick ice in every window',
    shape: 'window',
    colors: 4,
    moves: 25,
    goals: [{ type: 'ice', count: 16 }],
    items: put('ice', 2, where((r, c) => r % 5 >= 1 && r % 5 <= 2 && c % 5 >= 1 && c % 5 <= 2)),
    stars: [15000, 23000, 28000],
    times: { average: 55, top10: 22, record: 16 },
  }),
  level(28, {
    name: 'Bus Lane',
    intro: 'Two buses parked down the middle',
    colors: 5,
    moves: 20,
    goals: [{ type: 'bus', count: 2 }, { type: 'collect', color: 4, count: 30 }],
    items: [bus(2, 3, 8), bus(6, 3, 8)],
    stars: [13000, 20500, 27500],
    times: { average: 45, top10: 19, record: 14 },
  }),
  level(29, {
    name: 'Boot Room',
    intro: 'Frozen in the boot, stones on the studs',
    shape: 'boot',
    colors: 5,
    moves: 24,
    goals: [{ type: 'frozen', count: 6 }, { type: 'stone', count: 3 }],
    items: [...put('frozen', 1, [[1, 1], [1, 3], [2, 2], [2, 4], [3, 1], [3, 3]]), ...put('stone', 1, [[8, 1], [8, 4], [8, 7]])],
    stars: [9500, 21000, 25500],
    times: { average: 45, top10: 16, record: 10 },
  }),
  level(30, {
    name: 'Snow Day',
    intro: 'Frozen at the ends, ice in the middle',
    shape: 'plus',
    colors: 5,
    moves: 34,
    goals: [{ type: 'frozen', count: 8 }, { type: 'ice', count: 9 }],
    items: [
      ...put('frozen', 1, [[0, 3], [0, 5], [8, 3], [8, 5], [3, 0], [5, 0], [3, 8], [5, 8]]),
      ...put('ice', 2, rect(3, 3, 5, 5)),
    ],
    stars: [15000, 23500, 32000],
    times: { average: 80, top10: 34, record: 23 },
  }),
  level(31, {
    name: 'Semi-Final',
    intro: 'They parked the bus in front of goal again',
    shape: 'ring',
    colors: 4,
    moves: 25,
    goals: [{ type: 'balls', count: 2 }, { type: 'bus', count: 1 }],
    items: [bus(7, 3, 5), ...put('stone', 1, [[2, 1], [2, 7]])],
    ballsOnBoard: 1,
    stars: [25000, 40000, 50500],
    times: { average: 45, top10: 16, record: 11 },
  }),
  level(32, {
    name: 'Cup Final',
    intro: 'Two buses, thick ice and the trophy at stake',
    colors: 5,
    moves: 35,
    goals: [{ type: 'balls', count: 2 }, { type: 'bus', count: 2 }, { type: 'ice', count: 3 }],
    items: [bus(6, 0, 5), bus(6, 6, 5), ...put('ice', 2, [[8, 3], [8, 4], [8, 5]])],
    ballsOnBoard: 1,
    stars: [25000, 43500, 55500],
    times: { average: 80, top10: 31, record: 21 },
  }),
];
