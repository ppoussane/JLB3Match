/**
 * Random levels, picked from everything a level can have: the ready-made shapes, obstacles and goals. Used by
 * the admin panel's "Random level" and "Random levels" (a whole season) buttons, and for the bonus levels in each
 * built-in season.
 *
 * randomLevel only draws the level; its moves, stars and times are first guesses. tuneLevel (simulate.ts) plays
 * it with simulated players and sets the moves so the level plays at the difficulty asked for.
 */
import { Rng } from '../core/rng';
import type { BoardItem, Difficulty, Goal, LevelDef, ObstacleType, Pos } from '../core/types';
import { BOARD_SIZES, BUS_WIDTH, DIFFICULTIES, cellsOf, checkLevel, fullShape, isCellIn, itemCells, presetsFor } from './board';
import { type TuneResult, tuneLevel } from './simulate';

export type { Difficulty };
export { DIFFICULTIES };

/** What a random level is mostly about: its first goal. */
export type LevelKind = 'collect' | 'balls' | 'score' | 'ice' | 'frozen' | 'stone' | 'bus';
export const LEVEL_KINDS: readonly LevelKind[] = ['collect', 'balls', 'score', 'ice', 'frozen', 'stone', 'bus'];

export interface RandomLevelOptions {
  seed: number;
  difficulty: Difficulty;
  /** Board size. Default: 9 x 9 three times in four, otherwise the tall 8 x 11. */
  rows?: number;
  cols?: number;
  /** The kind of level. Default: any, the harder kinds more often on harder levels. */
  kind?: LevelKind;
  /** Kinds of goal the level may have at all (default: every kind), e.g. only what players have met so far. */
  allow?: readonly LevelKind[];
}

/**
 * Names and intros random levels get, by kind: one picked at random. Fixed texts, so the game can show them in
 * Persian too (i18n/fa.ts has each one). None is the name of a built-in level, and freshName picks another when a
 * season already has a level with that name.
 */
export const RANDOM_NAMES: Record<LevelKind, readonly string[]> = {
  collect: ['Squad Rotation', 'Team Talk', 'Scouting Trip', 'Transfer Window', 'Pre-Season', 'Youth Academy', 'Training Camp', 'Starting Eleven', 'Warm-Up', 'Line-Up'],
  balls: ['Through Ball', 'Breakaway', 'One-Two', 'Route One', 'Counter Attack', 'Golden Goal', 'Bicycle Kick', 'Solo Run', 'Header', 'Injury Time'],
  score: ['Goal Rush', 'Goal Fest', 'Golden Boot', 'Hat-Trick Hero', 'Big Score', 'Highlights Reel', 'Top Scorer', 'Goal of the Season', 'Man of the Match', 'Record Breaker'],
  ice: ['Winter Break', 'Black Ice', 'Ice Rink', 'Frosty Morning', 'Big Freeze', 'Slippery Pitch', 'Frozen Pitch', 'Blizzard', 'Winter Derby', 'First Frost'],
  frozen: ['Cold Feet', 'Deep Freeze', 'Icebreaker', 'Frozen Bench', 'Chilly Night', 'Ice Cold', 'Thaw Out', 'Snowed In', 'Frostbite', 'Ice Bath'],
  stone: ['Brick Wall', 'Rocky Road', 'Hard Tackle', 'Stonewall', 'Rough Pitch', 'Quarry Ground', 'Concrete Defence', 'Rockslide', 'Gravel Pitch', 'Cobbled Street'],
  bus: ['Rush Hour', 'Last Stop', 'Night Bus', 'Defensive Wall', 'Ten Behind the Ball', 'Traffic Jam', 'Catenaccio', 'Terminal', 'Gridlock', 'Coach Trip'],
};

/**
 * The level's name, or another random name for its main goal (its first) when a level it sits with already has
 * that one. Keeps the name when every name for that goal is taken, or when it isn't a random level's.
 */
export function freshName(level: Pick<LevelDef, 'name' | 'goals'>, taken: ReadonlySet<string>, random: () => number = Math.random): string {
  if (!taken.has(level.name)) return level.name;
  const kind = level.goals[0]?.type;
  const free = kind && RANDOM_NAMES[kind]?.includes(level.name) ? RANDOM_NAMES[kind].filter((n) => !taken.has(n)) : [];
  return free.length ? free[Math.floor(random() * free.length)] : level.name;
}

export const RANDOM_INTROS: Record<LevelKind, readonly string[]> = {
  collect: ['Collect the players you need', 'Get the whole squad together'],
  balls: ['Get the footballs down to the goal line', 'Bring the footballs down through the defence'],
  score: ['Rack up the points', 'Score as many points as you can'],
  ice: ['Crack the ice under the players', 'Clear every sheet of ice'],
  frozen: ['Set the frozen players free', 'Thaw out the frozen players'],
  stone: ['Break through the stones', 'Match next to the stones to smash them'],
  bus: ['Knock every defender off the bus', 'Break down the bus they parked'],
};

/** How often each kind comes up, by difficulty. */
const KIND_ODDS: Record<Difficulty, Record<LevelKind, number>> = {
  easy: { collect: 3, balls: 2, score: 1.5, ice: 2, frozen: 1, stone: 1, bus: 0.6 },
  medium: { collect: 2, balls: 2, score: 1, ice: 2, frozen: 1.5, stone: 1.5, bus: 1.2 },
  hard: { collect: 1.2, balls: 2, score: 0.6, ice: 1.5, frozen: 1.5, stone: 1.5, bus: 1.8 },
  'very hard': { collect: 1, balls: 2, score: 0.4, ice: 1.5, frozen: 1.5, stone: 1.5, bus: 2 },
};

/** Goals on a level, by difficulty: [chance of a second goal, chance of a third]. */
const MORE_GOALS: Record<Difficulty, [number, number]> = {
  easy: [0.3, 0],
  medium: [0.75, 0],
  hard: [0.9, 0.35],
  'very hard': [1, 0.6],
};

/** Strength of obstacles, by difficulty: [chance of a second ice or frozen layer, of a stone needing 2 hits]. */
const TOUGH: Record<Difficulty, [number, number]> = { easy: [0, 0], medium: [0.25, 0.15], hard: [0.5, 0.4], 'very hard': [0.75, 0.6] };

/** Defenders on a bus, by difficulty. */
const BUS_HP: Record<Difficulty, [number, number]> = { easy: [4, 5], medium: [5, 6], hard: [6, 8], 'very hard': [7, 9] };

const between = (rng: Rng, lo: number, hi: number): number => lo + rng.int(hi - lo + 1);

function weighted<T extends string>(rng: Rng, odds: Partial<Record<T, number>>): T {
  const entries = Object.entries(odds) as [T, number][];
  let u = rng.next() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((u -= w) < 0) return k;
  return entries[entries.length - 1][0];
}

/** A new number for each attempt from the same seed. */
const mix = (seed: number, attempt: number): number => (Math.imul(seed ^ 0x9e3779b9, 2654435761) + Math.imul(attempt + 1, 40503)) >>> 0;

/**
 * A random level for a difficulty, without an id. The same options always give the same level. Its moves are a
 * guess: run tuneLevel (simulate.ts) to set them, and the stars and times, from simulated players.
 */
export function randomLevel(o: RandomLevelOptions): Omit<LevelDef, 'id'> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const level = draw(new Rng(mix(o.seed, attempt)), o);
    if (level && checkLevel({ id: 0, ...level }).errors.length === 0) return level;
  }
  // Very unlikely: a plain level that always works.
  const rows = o.rows ?? 9;
  const cols = o.cols ?? 9;
  return {
    name: RANDOM_NAMES.collect[0],
    intro: RANDOM_INTROS.collect[0],
    rows,
    cols,
    colors: 5,
    moves: 25,
    times: { average: 60, top10: 22, record: 14 },
    goals: [{ type: 'collect', color: 0, count: 25 }],
    stars: [5000, 15000, 20000],
    difficulty: o.difficulty,
    board: { shape: fullShape(rows, cols), items: [] },
  };
}

/** How a season made at random gets harder: from easy to very hard through the season, or one difficulty for all. */
export type SeasonDifficulty = 'rising' | Difficulty;

export interface RandomSeasonOptions {
  /** How many levels. */
  count: number;
  seed: number;
  difficulty: SeasonDifficulty;
  /** Board size for every level. Default: any, as for one random level. */
  rows?: number;
  cols?: number;
}

/**
 * What to draw for each level of a season made at random: its difficulty (rising, or the same for all) and its main
 * goal, picked by the difficulty's odds but never the same as the level before, so the season keeps changing. Each
 * level is then drawn and tuned on its own (randomTunedLevel). The same options always give the same plan.
 */
export function randomSeasonPlan(o: RandomSeasonOptions): RandomLevelOptions[] {
  const rng = new Rng(mix(o.seed, 5000));
  const board = o.rows && o.cols ? { rows: o.rows, cols: o.cols } : {};
  const plan: RandomLevelOptions[] = [];
  for (let i = 0; i < o.count; i++) {
    const difficulty = o.difficulty === 'rising' ? risingDifficulty(i, o.count) : o.difficulty;
    const odds: Partial<Record<LevelKind, number>> = { ...KIND_ODDS[difficulty] };
    const last = plan[i - 1]?.kind;
    if (last) delete odds[last];
    plan.push({ seed: mix(o.seed, i), difficulty, kind: weighted(rng, odds), ...board });
  }
  return plan;
}

/** Level `i` (from 0) of `count` in a season that gets harder: easy for the first 30%, then medium, hard from 60% and very hard from 85%. */
export function risingDifficulty(i: number, count: number): Difficulty {
  const at = count > 1 ? i / (count - 1) : 0;
  return at < 0.3 ? 'easy' : at < 0.6 ? 'medium' : at < 0.85 ? 'hard' : 'very hard';
}

/** Moves a tuned random level may have: fewer is over too soon, more drags on. */
export const RANDOM_MOVES = { min: 12, max: 45 } as const;

export interface TunedOptions {
  /** Games per simulated player for each try (default 20). */
  runs?: number;
  /** Levels to try before settling for the closest one (default 10). */
  tries?: number;
  /** Progress through the current try, for a progress bar. */
  onProgress?: (tryNo: number, done: number, total: number) => void;
}

/**
 * A random level that plays at the difficulty asked for, its moves set by simulated players: random levels are
 * drawn and tuned until one lands in the difficulty's band with a move limit between RANDOM_MOVES. When none does
 * in `tries`, the closest one comes back with `hit` false (its own difficulty set).
 */
export function randomTunedLevel(o: RandomLevelOptions, opts: TunedOptions = {}): TuneResult {
  const tries = opts.tries ?? 10;
  let closest: { result: TuneResult; gap: number } | null = null;
  for (let i = 0; i < tries; i++) {
    const level = { id: 0, ...randomLevel({ ...o, seed: mix(o.seed, 1000 + i) }) };
    const result = tuneLevel(level, o.difficulty, {
      runs: opts.runs ?? 20,
      seed: 1000,
      minMoves: RANDOM_MOVES.min,
      maxMoves: RANDOM_MOVES.max,
      onProgress: (done, total) => opts.onProgress?.(i + 1, done, total),
    });
    if (result.hit) return result;
    const gap = Math.abs(DIFFICULTIES.indexOf(result.level.difficulty!) - DIFFICULTIES.indexOf(o.difficulty));
    if (!closest || gap < closest.gap) closest = { result, gap };
  }
  return closest!.result;
}

/** One try at a level; null when the pieces didn't fit (randomLevel tries again). */
function draw(rng: Rng, o: RandomLevelOptions): Omit<LevelDef, 'id'> | null {
  const d = o.difficulty;
  const size = o.rows && o.cols ? { rows: o.rows, cols: o.cols } : rng.next() < 0.75 ? BOARD_SIZES[0] : BOARD_SIZES[1];
  const { rows, cols } = size;
  const presets = presetsFor(rows, cols).filter(([, p]) => cellsOf(p.shape).length >= 45);
  const shape = presets.length ? [...rng.pick(presets)[1].shape] : fullShape(rows, cols);
  const allowed = (k: LevelKind): boolean => !o.allow || o.allow.includes(k);
  const kindOdds = Object.fromEntries(Object.entries(KIND_ODDS[d]).filter(([k]) => allowed(k as LevelKind))) as Partial<Record<LevelKind, number>>;
  const kind = o.kind ?? (Object.keys(kindOdds).length ? weighted(rng, kindOdds) : 'collect');
  const colors = d === 'easy' ? (rng.next() < 0.35 ? 4 : 5) : d === 'very hard' ? (rng.next() < 0.4 ? 6 : 5) : d === 'hard' && rng.next() < 0.2 ? 6 : 5;

  const b = new BoardBuilder(rng, shape);
  const goals: Goal[] = [];
  let ballsOnBoard: number | undefined;

  const add = (k: LevelKind): boolean => {
    switch (k) {
      case 'collect': {
        const used = new Set(goals.flatMap((g) => (g.type === 'collect' ? [g.color] : [])));
        const color = rng.pick([...Array(colors).keys()].filter((c) => !used.has(c)));
        const cells = b.pieceCells();
        // A share of the board's pieces (for each colour there are cells / colours on the board at a time).
        const share = ({ easy: 1.7, medium: 2.1, hard: 2.4, 'very hard': 2.6 } as const)[d] * (goals.length ? 0.8 : 1);
        goals.push({ type: 'collect', color, count: Math.max(12, Math.round((cells / colors) * share) + between(rng, -2, 2)) });
        return true;
      }
      case 'score':
        goals.push({ type: 'score', target: 500 * Math.round((({ easy: 6000, medium: 8000, hard: 10000, 'very hard': 12000 } as const)[d] + rng.int(4000)) / 500) });
        return true;
      case 'balls': {
        const count = d === 'easy' ? between(rng, 1, 2) : d === 'medium' ? 2 : d === 'hard' ? between(rng, 2, 3) : 3;
        goals.push({ type: 'balls', count });
        ballsOnBoard = count >= 3 && rng.next() < 0.4 ? 2 : 1;
        return true;
      }
      case 'ice':
      case 'frozen':
      case 'stone': {
        const n = b.place(k, d, goals.some((g) => g.type === 'balls'));
        if (n < 4) return false;
        goals.push({ type: k, count: n });
        return true;
      }
      case 'bus': {
        const n = b.buses(d);
        if (n < 1) return false;
        goals.push({ type: 'bus', count: n });
        return true;
      }
    }
  };

  if (!add(kind)) return null;
  // More goals that go with the first: nothing that blocks footballs on their way down, one of each obstacle.
  const [second, third] = MORE_GOALS[d];
  const extra = (rng.next() < second ? 1 : 0) + (rng.next() < third ? 1 : 0);
  for (let i = 0; i < extra; i++) {
    const have = new Set(goals.map((g) => g.type));
    const balls = have.has('balls');
    const options: Partial<Record<LevelKind, number>> = {};
    if (goals.filter((g) => g.type === 'collect').length < 2) options.collect = 3;
    if (!have.has('ice')) options.ice = 2;
    if (!balls && !have.has('frozen')) options.frozen = 1.5;
    if (!balls && !have.has('stone')) options.stone = 1.5;
    if (!balls && !have.has('bus') && d !== 'easy') options.bus = 1;
    if (!have.has('balls') && !have.has('stone') && !have.has('bus') && !have.has('frozen')) options.balls = 1;
    for (const k of Object.keys(options) as LevelKind[]) if (!allowed(k)) delete options[k];
    if (Object.keys(options).length === 0) break;
    add(weighted(rng, options));
  }

  const name = rng.pick(RANDOM_NAMES[kind]);
  const intro = rng.pick(RANDOM_INTROS[kind]);
  return {
    name,
    intro,
    rows,
    cols,
    colors,
    moves: 25 + 4 * goals.length,
    times: { average: 60, top10: 22, record: 14 },
    goals,
    stars: [5000, 15000, 20000],
    ...(ballsOnBoard ? { ballsOnBoard } : {}),
    difficulty: d,
    board: { shape, items: b.items },
  };
}

/** Places obstacles on a shape, mirrored left to right so random boards still look designed. */
class BoardBuilder {
  readonly items: BoardItem[] = [];
  private readonly rows: number;
  private readonly cols: number;

  constructor(
    private readonly rng: Rng,
    private readonly shape: string[],
  ) {
    this.rows = shape.length;
    this.cols = shape[0].length;
  }

  /** Cells left for pieces (not under a stone or bus). */
  pieceCells(): number {
    const solid = new Set(this.items.filter((it) => it.type === 'stone' || it.type === 'bus').flatMap((it) => itemCells(it).map((p) => `${p.r},${p.c}`)));
    return cellsOf(this.shape).filter((p) => !solid.has(`${p.r},${p.c}`)).length;
  }

  private on(p: Pos): boolean {
    return isCellIn(this.shape, p.r, p.c);
  }

  /** Whether an item of this type can go on a cell (ice can share with a frozen player, nothing else shares). */
  private fits(type: ObstacleType, p: Pos): boolean {
    if (!this.on(p)) return false;
    return !this.items.some((it) => {
      if (!itemCells(it).some((q) => q.r === p.r && q.c === p.c)) return false;
      return it.type === type || type === 'stone' || type === 'bus' || it.type === 'stone' || it.type === 'bus';
    });
  }

  /** The cell and its mirror image. */
  private pair(p: Pos): Pos[] {
    const m = { r: p.r, c: this.cols - 1 - p.c };
    return m.c === p.c ? [p] : [p, m];
  }

  /** Ice, frozen players or stones in one of a few patterns. Returns how many were placed. */
  place(type: 'ice' | 'frozen' | 'stone', d: Difficulty, balls: boolean): number {
    const [layer2, hit2] = TOUGH[d];
    const hp = (): number => (type === 'stone' ? (this.rng.next() < hit2 ? 2 : 1) : this.rng.next() < layer2 ? 2 : 1);
    const want =
      type === 'ice'
        ? ({ easy: [8, 14], medium: [10, 18], hard: [12, 22], 'very hard': [14, 26] } as const)[d]
        : ({ easy: [4, 6], medium: [6, 8], hard: [6, 10], 'very hard': [8, 12] } as const)[d];
    const target = between(this.rng, want[0], want[1]);
    // Frozen players and stones stay off the top row (new pieces come in there) and, on football levels, off the
    // bottom row (the goal line).
    const rowOk = (r: number): boolean => type === 'ice' || (r > 0 && r < this.rows - (balls ? 1 : 0));
    const candidates = cellsOf(this.shape).filter((p) => rowOk(p.r) && p.c <= (this.cols - 1) / 2 && this.fits(type, p));
    const pattern = this.rng.int(type === 'ice' ? 4 : 3);
    const midR = (this.rows - 1) / 2;
    const midC = (this.cols - 1) / 2;
    let picks: Pos[];
    if (pattern === 0) {
      // Round the middle of the board, nearest first.
      picks = candidates.sort((a, b) => Math.abs(a.r - midR) + Math.abs(a.c - midC) - (Math.abs(b.r - midR) + Math.abs(b.c - midC)) || a.r - b.r || a.c - b.c);
    } else if (pattern === 1) {
      // A chequered spread.
      const parity = this.rng.int(2);
      picks = this.rng.shuffle(candidates.filter((p) => (p.r + p.c) % 2 === parity));
    } else if (pattern === 2) {
      // Along a few rows.
      const lines = this.rng.shuffle([...new Set(candidates.map((p) => p.r))]).slice(0, type === 'ice' ? 3 : 2);
      picks = this.rng.shuffle(candidates.filter((p) => lines.includes(p.r)));
    } else {
      // A band across the lower half (ice only).
      const top = Math.floor(this.rows / 2) + this.rng.int(Math.max(1, Math.floor(this.rows / 2) - 2));
      picks = candidates.filter((p) => p.r >= top && p.r <= top + 2).sort((a, b) => a.r - b.r || a.c - b.c);
    }
    let placed = 0;
    for (const p of picks) {
      if (placed >= target) break;
      const cells = this.pair(p);
      if (!cells.every((q) => this.fits(type, q))) continue;
      // A stone right above or below another stone walls a cell in: skip it.
      if (type === 'stone' && cells.some((q) => this.items.some((it) => it.type === 'stone' && it.c === q.c && Math.abs(it.r - q.r) === 1))) continue;
      const strength = hp();
      for (const q of cells) this.items.push({ type, r: q.r, c: q.c, hp: strength });
      placed += cells.length;
    }
    return placed;
  }

  /** One bus, or two on harder levels with room for them. Returns how many were parked. */
  buses(d: Difficulty): number {
    const [lo, hi] = BUS_HP[d];
    const want = (d === 'hard' || d === 'very hard') && this.rng.next() < 0.5 ? 2 : 1;
    const rowsOk = this.rng.shuffle([...Array(this.rows).keys()].filter((r) => r >= 2 && r <= this.rows - 3));
    let parked = 0;
    const used: number[] = [];
    for (const r of rowsOk) {
      if (parked >= want) break;
      if (used.some((u) => Math.abs(u - r) < 2)) continue;
      // Centred if it fits, otherwise anywhere along the row.
      const centre = Math.floor((this.cols - BUS_WIDTH) / 2);
      const starts = [centre, ...this.rng.shuffle([...Array(this.cols - BUS_WIDTH + 1).keys()].filter((c) => c !== centre))];
      const c = starts.find((s) => Array.from({ length: BUS_WIDTH }, (_, i) => ({ r, c: s + i })).every((p) => this.fits('bus', p)));
      if (c === undefined) continue;
      this.items.push({ type: 'bus', r, c, hp: between(this.rng, lo, hi) });
      used.push(r);
      parked++;
    }
    return parked;
  }
}
