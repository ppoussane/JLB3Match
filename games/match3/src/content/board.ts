/**
 * Board shapes, obstacles and level checks. Pure functions, shared by the game, the server and the
 * admin panel's level editor.
 */
import { BUS_WIDTH } from '../core/match3';
import type { BoardDef, BoardItem, Difficulty, Goal, LevelDef, ObstacleType, Pos } from '../core/types';

export { BUS_WIDTH };
/** The usual board is 9 x 9; its shape can leave cells out. */
export const BOARD_SIZE = 9;

export interface BoardSize {
  rows: number;
  cols: number;
  name: string;
}

/** The sizes the level editor offers. A board fills the screen's width, so fewer columns mean bigger pieces. */
export const BOARD_SIZES: readonly BoardSize[] = [
  { rows: BOARD_SIZE, cols: BOARD_SIZE, name: '9 x 9' },
  { rows: 11, cols: 8, name: '8 x 11 (tall, bigger pieces)' },
];

/** The smallest and biggest boards that play well on a phone. */
export const SIZE_LIMITS = { rows: [5, 12], cols: [5, 9] } as const;

/** The difficulty labels a level can have, easiest first. */
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'very hard'];

/** Limits on obstacle strength. */
export const MAX_HP: Record<ObstacleType, number> = { ice: 2, frozen: 2, stone: 2, bus: 9 };

export const OBSTACLE_INFO: Record<ObstacleType, { name: string; hpName: string; about: string }> = {
  ice: { name: 'Ice', hpName: 'layers', about: 'Sits under a piece. Clear the piece on top to crack it.' },
  frozen: { name: 'Frozen player', hpName: 'layers', about: "The piece can't move. Match it or blast it to crack the ice." },
  stone: { name: 'Stone', hpName: 'hits', about: 'Fills a cell. Match next to it or blast it to break it.' },
  bus: { name: 'Team bus', hpName: 'defenders', about: `Parked across ${BUS_WIDTH} cells. Every match next to it or blast knocks a defender off.` },
};

const rows9 = (f: (r: number, c: number) => boolean): string[] =>
  Array.from({ length: BOARD_SIZE }, (_, r) => Array.from({ length: BOARD_SIZE }, (_, c) => (f(r, c) ? '#' : '.')).join(''));

const mid = (BOARD_SIZE - 1) / 2;

/** Ready-made shapes for the level editor, for each of BOARD_SIZES. '#' is a cell, '.' is outside the shape. */
export const SHAPES: Record<string, { name: string; shape: string[] }> = {
  full: { name: 'Full pitch', shape: rows9(() => true) },
  plus: { name: 'Plus', shape: rows9((r, c) => Math.abs(r - mid) <= 1.5 || Math.abs(c - mid) <= 1.5) },
  cross: { name: 'Multiply (X)', shape: rows9((r, c) => Math.abs(r - c) <= 1 || Math.abs(r + c - 2 * mid) <= 1) },
  diamond: { name: 'Diamond', shape: rows9((r, c) => Math.abs(r - mid) + Math.abs(c - mid) <= 5) },
  circle: { name: 'Football', shape: rows9((r, c) => (r - mid) ** 2 + (c - mid) ** 2 <= 4.6 ** 2) },
  ring: { name: 'Centre circle', shape: rows9((r, c) => !(Math.abs(r - mid) <= 1 && Math.abs(c - mid) <= 1)) },
  hourglass: { name: 'Hourglass', shape: rows9((r, c) => Math.abs(c - mid) <= Math.abs(r - mid) + 1) },
  heart: {
    name: 'Heart',
    shape: ['.##...##.', '####.####', '#########', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....'],
  },
  goal: { name: 'Goalmouth', shape: ['#########', '#########', '#########', '###...###', '###...###', '###...###', '###...###', '###...###', '###...###'] },
  arrow: { name: 'Arrow', shape: ['....#....', '...###...', '..#####..', '.#######.', '#########', '...###...', '...###...', '...###...', '...###...'] },
  wings: { name: 'Two wings', shape: rows9((_, c) => c !== 4) },
  shirt: { name: 'Shirt', shape: ['###...###', '#########', '#########', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..'] },
  cup: { name: 'Cup', shape: ['#########', '#########', '.#######.', '..#####..', '...###...', '...###...', '..#####..', '.#######.', '.#######.'] },
  lanes: { name: 'Three lanes', shape: rows9((_, c) => c !== 2 && c !== 6) },
  bridge: { name: 'Bridge (H)', shape: rows9((r, c) => Math.abs(r - mid) <= 1 || Math.abs(c - mid) >= 2) },
  net: { name: 'Goal net', shape: rows9((r, c) => !(r % 3 === 1 && c % 3 === 1)) },
  corner: { name: 'Corner', shape: rows9((r, c) => c <= r + 1) },
  window: { name: 'Four windows', shape: rows9((r, c) => r !== mid && c !== mid) },
  boot: {
    name: 'Football boot',
    shape: ['.####....', '.####....', '.####....', '.####....', '.######..', '.########', '#########', '#########', '.##.##.##'],
  },
  tall: { name: 'Tall pitch', shape: fullShape(11, 8) },
  tunnel: {
    name: "Players' tunnel",
    shape: ['########', '########', '########', '########', '..####..', '..####..', '..####..', '########', '########', '########', '########'],
  },
  badge: {
    name: 'Club badge',
    shape: ['.######.', '########', '########', '########', '########', '########', '########', '.######.', '.######.', '..####..', '...##...'],
  },
  ladder: {
    name: 'Ladder',
    shape: ['########', '########', '########', '##....##', '########', '########', '########', '##....##', '########', '########', '########'],
  },
  terrace: {
    name: 'Terrace',
    shape: ['##......', '###.....', '####....', '#####...', '######..', '#######.', '########', '########', '########', '########', '########'],
  },
  posts: {
    name: 'Goalposts',
    shape: ['########', '########', '########', '########', '###..###', '###..###', '###..###', '###..###', '###..###', '###..###', '###..###'],
  },
  bottle: {
    name: 'Water bottle',
    shape: ['..####..', '..####..', '.######.', '########', '########', '########', '########', '########', '########', '########', '########'],
  },
  spot: {
    name: 'Centre spot',
    shape: ['########', '########', '########', '########', '###..###', '###..###', '###..###', '########', '########', '########', '########'],
  },
  gem: {
    name: 'Tall diamond',
    shape: ['...##...', '..####..', '.######.', '########', '########', '########', '########', '########', '.######.', '..####..', '...##...'],
  },
  trophy: {
    name: 'Trophy',
    shape: ['########', '########', '########', '########', '.######.', '.######.', '..####..', '...##...', '..####..', '.######.', '.######.'],
  },
};

/** The size a shape is drawn for. */
export const shapeSize = (shape: readonly string[]): { rows: number; cols: number } => ({ rows: shape.length, cols: shape[0]?.length ?? 0 });

/** The ready-made shapes for a board size. */
export const presetsFor = (rows: number, cols: number): [string, { name: string; shape: string[] }][] =>
  Object.entries(SHAPES).filter(([, p]) => p.shape.length === rows && p.shape[0].length === cols);

/** Changes a board's size: what fits stays, new cells are on, and items left outside are dropped. */
export function resizeBoard(board: BoardDef, rows: number, cols: number): BoardDef {
  const shape = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => board.shape[r]?.[c] ?? '#').join(''));
  return withShape(board, shape);
}

export function fullShape(rows = BOARD_SIZE, cols = BOARD_SIZE): string[] {
  return Array.from({ length: rows }, () => '#'.repeat(cols));
}

/** The level's board, filled in: a full rectangle when the level has none. */
export function boardOf(level: Pick<LevelDef, 'rows' | 'cols' | 'board'>): BoardDef {
  return level.board ?? { shape: fullShape(level.rows, level.cols), items: [] };
}

export const isCellIn = (shape: string[], r: number, c: number): boolean => shape[r]?.[c] === '#';

export function cellsOf(shape: string[]): Pos[] {
  const out: Pos[] = [];
  shape.forEach((row, r) => [...row].forEach((ch, c) => ch === '#' && out.push({ r, c })));
  return out;
}

/** Cells an item covers: a bus covers BUS_WIDTH cells of its row, everything else one. */
export function itemCells(item: Pick<BoardItem, 'type' | 'r' | 'c'>): Pos[] {
  const w = item.type === 'bus' ? BUS_WIDTH : 1;
  return Array.from({ length: w }, (_, i) => ({ r: item.r, c: item.c + i }));
}

/** Items of each type on a board. */
export function countItems(board: BoardDef): Record<ObstacleType, number> {
  const n: Record<ObstacleType, number> = { ice: 0, frozen: 0, stone: 0, bus: 0 };
  for (const it of board.items) n[it.type]++;
  return n;
}

const OBSTACLE_GOALS: ObstacleType[] = ['ice', 'frozen', 'stone', 'bus'];
export const isObstacleGoal = (g: Goal): g is Extract<Goal, { type: ObstacleType }> => (OBSTACLE_GOALS as string[]).includes(g.type);

/**
 * Places an item, replacing whatever it would clash with. Ice and a frozen player can share a cell;
 * stones and buses need cells of their own. Returns the new item list, or null if it doesn't fit.
 */
export function placeItem(board: BoardDef, item: BoardItem): BoardItem[] | null {
  const cells = itemCells(item);
  if (!cells.every((p) => isCellIn(board.shape, p.r, p.c))) return null;
  const solid = item.type === 'stone' || item.type === 'bus';
  const clash = (other: BoardItem): boolean => {
    const overlaps = itemCells(other).some((p) => cells.some((q) => q.r === p.r && q.c === p.c));
    if (!overlaps) return false;
    if (other.type === item.type) return true;
    const otherSolid = other.type === 'stone' || other.type === 'bus';
    return solid || otherSolid;
  };
  return [...board.items.filter((it) => !clash(it)), item];
}

/** Removes every item covering a cell. */
export function removeItemsAt(board: BoardDef, p: Pos): BoardItem[] {
  return board.items.filter((it) => !itemCells(it).some((q) => q.r === p.r && q.c === p.c));
}

/** Turns cells on or off; items left outside the shape are dropped. */
export function withShape(board: BoardDef, shape: string[]): BoardDef {
  return { shape, items: board.items.filter((it) => itemCells(it).every((p) => isCellIn(shape, p.r, p.c))) };
}

export interface LevelCheck {
  /** Problems that make the level unplayable or broken: don't publish. */
  errors: string[];
  /** Worth a look, but the level works. */
  warnings: string[];
}

/** Checks a level definition: the board, goals, stars and times. */
export function checkLevel(level: LevelDef): LevelCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const board = boardOf(level);
  if (!level.name?.trim()) errors.push('The level needs a name.');
  const { rows, cols } = SIZE_LIMITS;
  if (!(level.rows >= rows[0] && level.rows <= rows[1] && level.cols >= cols[0] && level.cols <= cols[1]))
    errors.push(`Boards can be ${cols[0]} to ${cols[1]} cells wide and ${rows[0]} to ${rows[1]} tall.`);
  if (board.shape.length !== level.rows || board.shape.some((row) => row.length !== level.cols || /[^#.]/.test(row)))
    errors.push(`The shape must be ${level.rows} rows of ${level.cols} characters, each '#' or '.'.`);
  if (!Number.isInteger(level.colors) || level.colors < 3 || level.colors > 6) errors.push('Player types must be 3 to 6.');
  if (!Number.isInteger(level.moves) || level.moves < 1) errors.push('Moves must be at least 1.');
  if (level.difficulty !== undefined && !DIFFICULTIES.includes(level.difficulty)) errors.push(`Unknown difficulty '${level.difficulty}'.`);

  const cells = cellsOf(board.shape);
  if (cells.length < 20) errors.push(`The shape has only ${cells.length} cells; it needs at least 20.`);
  else if (cells.length < 35) warnings.push(`Small board (${cells.length} cells): check it doesn't run out of moves too often.`);

  const solid = new Set<string>();
  const seen = new Map<string, ObstacleType[]>();
  for (const it of board.items) {
    const name = OBSTACLE_INFO[it.type]?.name ?? it.type;
    if (!OBSTACLE_INFO[it.type]) {
      errors.push(`Unknown item type '${it.type}'.`);
      continue;
    }
    if (!Number.isInteger(it.hp) || it.hp < 1 || it.hp > MAX_HP[it.type]) errors.push(`${name} at row ${it.r + 1}, column ${it.c + 1} needs 1 to ${MAX_HP[it.type]} ${OBSTACLE_INFO[it.type].hpName}.`);
    for (const p of itemCells(it)) {
      const k = `${p.r},${p.c}`;
      if (!isCellIn(board.shape, p.r, p.c)) errors.push(`${name} at row ${it.r + 1}, column ${it.c + 1} is outside the shape.`);
      const here = seen.get(k) ?? [];
      if (here.includes(it.type) || ((it.type === 'stone' || it.type === 'bus') && here.length > 0) || (here.length > 0 && solid.has(k)))
        errors.push(`Two items overlap at row ${p.r + 1}, column ${p.c + 1}.`);
      here.push(it.type);
      seen.set(k, here);
      if (it.type === 'stone' || it.type === 'bus') solid.add(k);
    }
  }
  const pieces = cells.length - solid.size;
  if (pieces < 15) errors.push('Too few cells are left for pieces once stones and buses are placed.');

  const counts = countItems(board);
  if (!Array.isArray(level.goals) || level.goals.length === 0) errors.push('Add at least one goal.');
  else if (level.goals.length > 4) errors.push('At most 4 goals fit on the screen.');
  for (const g of level.goals ?? []) {
    if (g.type === 'collect') {
      if (!(g.color >= 0 && g.color < level.colors)) errors.push(`A collect goal uses player type ${g.color + 1}, but the level has ${level.colors}.`);
      if (!(g.count > 0)) errors.push('Collect goals need a count.');
    } else if (g.type === 'score') {
      if (!(g.target > 0)) errors.push('The score goal needs a target.');
    } else if (g.type === 'balls') {
      if (!(g.count > 0)) errors.push('The football goal needs a count.');
    } else if (isObstacleGoal(g)) {
      if (!(g.count > 0)) errors.push(`The ${OBSTACLE_INFO[g.type].name.toLowerCase()} goal needs a count.`);
      if (g.count > counts[g.type]) errors.push(`The goal asks for ${g.count} ${OBSTACLE_INFO[g.type].name.toLowerCase()}, but the board has ${counts[g.type]}.`);
    } else errors.push(`Unknown goal type '${(g as { type: string }).type}'.`);
  }
  if (level.goals?.some((g) => g.type === 'balls') && (level.ballsOnBoard ?? 1) < 1) errors.push('Footballs on the board must be at least 1.');

  const s = level.stars;
  if (!Array.isArray(s) || s.length !== 3 || !(s[0] > 0 && s[0] <= s[1] && s[1] <= s[2])) errors.push('Star scores must be 3 rising numbers.');
  const t = level.times;
  if (!t || !(t.record > 0 && t.record <= t.top10 && t.top10 <= t.average)) errors.push('Times must rise: record, then top 10%, then average.');
  return { errors, warnings };
}
