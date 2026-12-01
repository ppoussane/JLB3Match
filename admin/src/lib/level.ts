/**
 * Level editing helpers with no DOM: painting the board, new levels, goals and the play-test link.
 * The board rules come from the game's own board.ts, so the editor and the game always agree.
 */
import { BOARD_SIZE, SHAPES, boardOf, countItems, placeItem, removeItemsAt, withShape } from '@game/content/board';
import type { BoardDef, Goal, LevelDef, ObstacleType, Pos } from '@game/core/types';

export type Tool = { kind: 'cells' } | { kind: 'erase' } | { kind: 'item'; type: ObstacleType; hp: number };

export const isOn = (board: BoardDef, p: Pos): boolean => board.shape[p.r]?.[p.c] === '#';

/** Turns one cell on or off. Items that end up outside the shape are dropped (withShape). */
export function setCell(board: BoardDef, p: Pos, on: boolean): BoardDef {
  if (isOn(board, p) === on || !board.shape[p.r] || p.c < 0 || p.c >= board.shape[p.r].length) return board;
  const shape = board.shape.map((row, r) => (r === p.r ? row.slice(0, p.c) + (on ? '#' : '.') + row.slice(p.c + 1) : row));
  return withShape(board, shape);
}

/**
 * One cell of a paint stroke. `on` is the cell mode for the whole stroke (decided by the first cell).
 * Returns the same board object when nothing changes.
 */
export function paint(board: BoardDef, tool: Tool, p: Pos, on = true): BoardDef {
  if (tool.kind === 'cells') return setCell(board, p, on);
  if (tool.kind === 'erase') {
    const items = removeItemsAt(board, p);
    return items.length === board.items.length ? board : { shape: board.shape, items };
  }
  const items = placeItem(board, { type: tool.type, r: p.r, c: p.c, hp: tool.hp });
  if (!items) return board;
  const same = items.length === board.items.length && items.every((it) => board.items.some((old) => sameItem(it, old)));
  return same ? board : { shape: board.shape, items };
}

const sameItem = (a: { type: string; r: number; c: number; hp: number }, b: { type: string; r: number; c: number; hp: number } | undefined): boolean =>
  !!b && a.type === b.type && a.r === b.r && a.c === b.c && a.hp === b.hp;

/**
 * The cells on a straight line from `a` to `b`, without `a` and ending at `b`. Pointer events arrive
 * sparsely during a fast drag, so a stroke paints every cell in between.
 */
export function lineCells(a: Pos, b: Pos): Pos[] {
  const steps = Math.max(Math.abs(b.r - a.r), Math.abs(b.c - a.c));
  const out: Pos[] = [];
  for (let i = 1; i <= steps; i++) out.push({ r: Math.round(a.r + ((b.r - a.r) * i) / steps), c: Math.round(a.c + ((b.c - a.c) * i) / steps) });
  return out;
}

export const withBoard = (level: LevelDef, board: BoardDef): LevelDef => ({ ...level, rows: board.shape.length, cols: board.shape[0]?.length ?? level.cols, board });

/** A fresh draft on a preset shape (the server gives it its id). */
export function newLevel(shapeKey: keyof typeof SHAPES | string = 'full'): Omit<LevelDef, 'id'> {
  const preset = SHAPES[shapeKey] ?? SHAPES.full;
  return {
    name: 'New level',
    intro: '',
    rows: BOARD_SIZE,
    cols: BOARD_SIZE,
    colors: 5,
    moves: 25,
    times: { average: 60, top10: 22, record: 14 },
    goals: [{ type: 'score', target: 5000 }],
    stars: [5000, 18000, 24000],
    board: { shape: [...preset.shape], items: [] },
  };
}

export const GOAL_LABELS: Record<Goal['type'], string> = {
  collect: 'Collect players',
  balls: 'Footballs to the goal',
  score: 'Reach a score',
  ice: 'Clear ice',
  frozen: 'Free frozen players',
  stone: 'Break stones',
  bus: 'Drive off buses',
};

export const GOAL_TYPES = Object.keys(GOAL_LABELS) as Goal['type'][];

/** A sensible goal of a type for this level (obstacle goals ask for everything on the board). */
export function defaultGoal(type: Goal['type'], level: LevelDef): Goal {
  const counts = countItems(boardOf(level));
  switch (type) {
    case 'collect':
      return { type, color: 0, count: 15 };
    case 'balls':
      return { type, count: 2 };
    case 'score':
      return { type, target: 5000 };
    default:
      return { type, count: Math.max(1, counts[type]) };
  }
}

/** One line per goal, for lists. */
export function goalText(g: Goal, pieceNames: readonly string[] = []): string {
  switch (g.type) {
    case 'collect':
      return `Collect ${g.count} ${pieceNames[g.color] ?? `type ${g.color + 1}`}`;
    case 'balls':
      return `${g.count} football${g.count === 1 ? '' : 's'}`;
    case 'score':
      return `Score ${g.target.toLocaleString('en-US')}`;
    case 'ice':
      return `${g.count} ice`;
    case 'frozen':
      return `${g.count} frozen`;
    case 'stone':
      return `${g.count} stone${g.count === 1 ? '' : 's'}`;
    case 'bus':
      return `${g.count} bus${g.count === 1 ? '' : 'es'}`;
  }
}

/** base64url of UTF-8 text (for the #playtest= link). */
export function base64url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(b64: string): string {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

/** Where the game runs: the same origin in production, the game's dev server (port 5180) in development. */
export function gameUrl(dev: boolean, loc: { protocol: string; hostname: string; origin: string }): string {
  return dev ? `${loc.protocol}//${loc.hostname}:5180/` : `${loc.origin}/`;
}

/** The game's play test link for a level, on its season's pitch colour. */
export const playtestUrl = (game: string, level: LevelDef, pitch?: string): string =>
  `${game}#playtest=${base64url(JSON.stringify(level))}${pitch && /^#[0-9a-f]{6}$/i.test(pitch) ? `&pitch=${pitch.slice(1)}` : ''}`;

/** JSON with sorted keys, to tell whether an edited level differs from the saved one. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * Which stadium each level of a season is played at, for venue 'list': level i at stadiums[i % n].
 * Returns, per stadium in the list, the 1-based level numbers.
 */
export function levelsPerStadium(stadiums: readonly number[], levelCount: number): number[][] {
  return stadiums.map((_, s) => Array.from({ length: levelCount }, (_, i) => i).filter((i) => i % stadiums.length === s).map((i) => i + 1));
}
