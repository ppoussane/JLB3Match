import { Rng } from './rng';
import type {
  Activation,
  Blast,
  BlastKind,
  Block,
  CreatedSpecial,
  FallMove,
  GoalState,
  HistoryEntry,
  Hit,
  LevelDef,
  MoveResult,
  ObstacleType,
  Pos,
  RemovedTile,
  Spawn,
  Special,
  Step,
  Tile,
  TileKind,
} from './types';

export const POINTS_PER_TILE = 20;
export const POINTS_PER_BALL = 1000;
export const SPECIAL_BONUS: Record<Special, number> = { none: 0, lineH: 60, lineV: 60, bomb: 100, golden: 200 };
/** Points for each layer, hit or defender knocked off an obstacle, and for clearing it completely. */
export const POINTS_PER_HIT = 50;
export const CLEAR_BONUS: Record<ObstacleType, number> = { ice: 100, frozen: 100, stone: 150, bus: 1000 };
/** A bus fills this many cells of a row. */
export const BUS_WIDTH = 3;

/** 'h' is along a row, 'v' down a column. */
type Dir = 'h' | 'v';

interface Run {
  cells: Pos[];
  dir: Dir;
  color: number;
}

interface Group {
  cells: Pos[];
  color: number;
  runs: Run[];
}

interface ClearInfo {
  wave: number;
  dist: number;
  mergeTo?: Pos;
}

interface ResolveOpts {
  /** Blasts to set off in the first clear (special swaps). */
  seeds?: Activation[];
  /** Cells to clear in the first clear even without a match. */
  extra?: Pos[];
  /** Where new specials should appear (the cells the player just swapped). */
  prefer?: Pos[];
  /** Tiles whose own effect is already covered by a seed. */
  preActivated?: number[];
  /** The player's swap. A 4-in-a-line it makes becomes a striker that points the way they swiped. */
  swipe?: Swipe;
}

interface Swipe {
  /** The two cells that were swapped. */
  cells: [Pos, Pos];
  dir: Dir;
}

const INVALID: MoveResult = { valid: false, steps: [] };

export const samePos = (a: Pos, b: Pos): boolean => a.r === b.r && a.c === b.c;
export const manhattan = (a: Pos, b: Pos): number => Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
const isLine = (s: Special): boolean => s === 'lineH' || s === 'lineV';
const isSpecialPiece = (t: Tile): boolean => t.kind === 'piece' && t.special !== 'none';
const NEIGHBOURS: readonly Pos[] = [
  { r: -1, c: 0 },
  { r: 1, c: 0 },
  { r: 0, c: -1 },
  { r: 0, c: 1 },
];

/** Points for each of the level's own moves still unused when the goals are done. Booster moves don't count. */
export const UNUSED_MOVE_POINTS = 1000;

/** Stars for a finished level: at least 1 for a win. */
export function starsFor(level: LevelDef, total: number): number {
  return Math.max(1, level.stars.filter((s) => total >= s).length);
}

/**
 * The match-3 rules. Pure logic with no rendering: every action returns the list of steps
 * (swap, clear, fall, ...) that the view animates, and the board is already in its final state.
 *
 * The board has a shape (cells can be left out) and obstacles: ice under pieces, frozen pieces, stones
 * and buses. Pieces fall straight down through gaps in the shape, slide diagonally around stones, buses
 * and frozen pieces, and new pieces come in at the top cell of each column.
 */
export class Match3 {
  readonly level: LevelDef;
  readonly rows: number;
  readonly cols: number;
  readonly colors: number;
  readonly grid: (Tile | null)[][];
  readonly goals: GoalState[];
  readonly history: HistoryEntry[] = [];
  score = 0;
  /** Swaps the player has left. Boosters don't use them up. */
  movesLeft: number;
  /** Stones and buses still on the board. */
  readonly blocks: Block[] = [];
  /** Moves added by the Extra Moves booster. */
  private extraMoves = 0;

  private readonly rng: Rng;
  private nextId = 1;
  private nextBlockId = 1;
  private ballsSpawned = 0;
  /**
   * After a football goes in, the next one doesn't come down the same column: that column refills first, and
   * the football waits for the second or third column that refills after it (ballSkip of them pass first).
   */
  private ballAvoid = -1;
  private ballSkip = 0;
  /** Cells inside the level's shape. */
  private readonly cell: boolean[][];
  /** Each column's cells, top to bottom (row numbers). */
  private readonly colCells: number[][];
  /** Ice layers under each cell. */
  private readonly ice: number[][];
  private readonly blockGrid: (Block | null)[][];

  /**
   * @param layout optional fixed pieces for tests: rows of space-separated tokens.
   *   `0`-`5` colour, suffix `h`/`v`/`x` for row/column/bomb specials, `G` golden ball,
   *   `B` football, `.` empty. Cells outside the shape or under a stone or bus are left empty whatever the token.
   */
  constructor(level: LevelDef, seed: number, layout?: string[]) {
    this.level = level;
    this.rows = level.rows;
    this.cols = level.cols;
    this.colors = level.colors;
    this.movesLeft = level.moves;
    this.rng = new Rng(seed);
    this.grid = Array.from({ length: this.rows }, () => Array<Tile | null>(this.cols).fill(null));
    this.goals = level.goals.map((goal) => ({
      goal,
      progress: 0,
      target: goal.type === 'score' ? goal.target : goal.count,
    }));
    const shape = level.board?.shape;
    this.cell = Array.from({ length: this.rows }, (_, r) => Array.from({ length: this.cols }, (_, c) => !shape || shape[r]?.[c] === '#'));
    this.colCells = Array.from({ length: this.cols }, (_, c) => [...Array(this.rows).keys()].filter((r) => this.cell[r][c]));
    this.ice = Array.from({ length: this.rows }, () => Array<number>(this.cols).fill(0));
    this.blockGrid = Array.from({ length: this.rows }, () => Array<Block | null>(this.cols).fill(null));
    const frozen: { p: Pos; hp: number }[] = [];
    for (const it of level.board?.items ?? []) {
      if (!this.isCell(it)) continue;
      if (it.type === 'ice') this.ice[it.r][it.c] = it.hp;
      else if (it.type === 'frozen') frozen.push({ p: { r: it.r, c: it.c }, hp: it.hp });
      else {
        const w = it.type === 'bus' ? BUS_WIDTH : 1;
        const cells = Array.from({ length: w }, (_, i) => ({ r: it.r, c: it.c + i }));
        if (!cells.every((p) => this.isCell(p) && !this.blockGrid[p.r][p.c])) continue;
        const b: Block = { id: this.nextBlockId++, type: it.type, r: it.r, c: it.c, w, hp: it.hp, maxHp: it.hp };
        this.blocks.push(b);
        for (const p of cells) this.blockGrid[p.r][p.c] = b;
      }
    }
    if (layout) this.load(layout);
    else this.generate(frozen);
    if (layout) this.freeze(frozen);
  }

  // ---------------------------------------------------------------- queries

  inBounds(p: Pos): boolean {
    return p.r >= 0 && p.r < this.rows && p.c >= 0 && p.c < this.cols;
  }

  /** Inside the level's shape (stones and buses sit on cells too). */
  isCell(p: Pos): boolean {
    return this.inBounds(p) && this.cell[p.r][p.c];
  }

  at(p: Pos): Tile | null {
    return this.inBounds(p) ? this.grid[p.r][p.c] : null;
  }

  /** The stone or bus covering a cell. */
  blockAt(p: Pos): Block | null {
    return this.inBounds(p) ? this.blockGrid[p.r][p.c] : null;
  }

  /** Ice layers under a cell. */
  iceAt(p: Pos): number {
    return this.inBounds(p) ? this.ice[p.r][p.c] : 0;
  }

  /** The top cell of a column, where new pieces come in, or -1 if the column has no cells. */
  topRow(c: number): number {
    return this.colCells[c]?.[0] ?? -1;
  }

  /** The bottom cell of a column: the goal line footballs must reach. -1 if the column has no cells. */
  exitRow(c: number): number {
    return this.colCells[c]?.at(-1) ?? -1;
  }

  /** Layers, hits and defenders left on all obstacles of a type. */
  obstacleHp(type: ObstacleType): number {
    let n = 0;
    if (type === 'stone' || type === 'bus') {
      for (const b of this.blocks) if (b.type === type) n += b.hp;
    } else
      for (let r = 0; r < this.rows; r++)
        for (let c = 0; c < this.cols; c++) n += type === 'ice' ? this.ice[r][c] : (this.grid[r][c]?.frozen ?? 0);
    return n;
  }

  isComplete(): boolean {
    return this.goals.every((g) => g.progress >= g.target);
  }

  /** No moves left and goals still to do: the level is lost. */
  isOutOfMoves(): boolean {
    return this.movesLeft <= 0 && !this.isComplete();
  }

  goalValues(): number[] {
    return this.goals.map((g) => Math.min(g.progress, g.target));
  }

  hasMatches(): boolean {
    return this.findGroups().length > 0;
  }

  /** Would swapping these two cells do anything? */
  canSwap(a: Pos, b: Pos): boolean {
    if (!this.isCell(a) || !this.isCell(b) || manhattan(a, b) !== 1) return false;
    const ta = this.at(a);
    const tb = this.at(b);
    if (!ta || !tb || ta.frozen || tb.frozen) return false;
    if (ta.special === 'golden' || tb.special === 'golden') return ta.kind !== 'ball' && tb.kind !== 'ball';
    if (isSpecialPiece(ta) && isSpecialPiece(tb)) return true;
    this.swapCells(a, b);
    const ok = this.hasMatchAt(a) || this.hasMatchAt(b);
    this.swapCells(a, b);
    return ok;
  }

  /** A swap that works, or null if the board is stuck. */
  findHint(): [Pos, Pos] | null {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const a = { r, c };
        for (const b of [
          { r, c: c + 1 },
          { r: r + 1, c },
        ]) {
          if (this.canSwap(a, b)) return [a, b];
        }
      }
    }
    return null;
  }

  /** An independent copy of the whole game, for trying moves out (simulated players). */
  clone(): Match3 {
    const m = Object.create(Match3.prototype) as Match3;
    const blocks = this.blocks.map((b) => ({ ...b }));
    const byId = new Map(blocks.map((b) => [b.id, b]));
    Object.assign(m, {
      level: this.level,
      rows: this.rows,
      cols: this.cols,
      colors: this.colors,
      grid: this.grid.map((row) => row.map((t) => (t ? { ...t } : null))),
      goals: this.goals.map((g) => ({ ...g })),
      history: [...this.history],
      score: this.score,
      movesLeft: this.movesLeft,
      blocks,
      extraMoves: this.extraMoves,
      rng: this.rng.clone(),
      nextId: this.nextId,
      nextBlockId: this.nextBlockId,
      ballsSpawned: this.ballsSpawned,
      ballAvoid: this.ballAvoid,
      ballSkip: this.ballSkip,
      cell: this.cell,
      colCells: this.colCells,
      ice: this.ice.map((row) => [...row]),
      blockGrid: this.blockGrid.map((row) => row.map((b) => (b ? byId.get(b.id)! : null))),
    });
    return m;
  }

  /**
   * Board as layout tokens (see constructor), handy for tests and debugging: `_` is outside the shape,
   * `#` a stone or bus, and a `*` suffix marks a frozen piece.
   */
  toString(): string {
    return this.grid
      .map((row, r) =>
        row
          .map((t, c) => {
            if (!this.cell[r][c]) return '_';
            if (this.blockGrid[r][c]) return '#';
            if (!t) return '.';
            if (t.kind === 'ball') return 'B';
            if (t.special === 'golden') return 'G';
            const suffix = { none: '', lineH: 'h', lineV: 'v', bomb: 'x', golden: '' }[t.special];
            return `${t.color}${suffix}${t.frozen ? '*' : ''}`;
          })
          .join(' '),
      )
      .join('\n');
  }

  // ---------------------------------------------------------------- actions

  /** Player swipe: uses up a move. Invalid swaps change nothing and cost nothing. */
  trySwap(a: Pos, b: Pos): MoveResult {
    if (this.movesLeft <= 0 || !this.canSwap(a, b)) return INVALID;
    this.movesLeft--;
    return this.performSwap(a, b, 'swap');
  }

  /** "Substitution" booster: swap any two neighbours, even without a match. Doesn't use up a move. */
  forceSwap(a: Pos, b: Pos): MoveResult {
    if (!this.isCell(a) || !this.isCell(b) || manhattan(a, b) !== 1) return INVALID;
    const ta = this.at(a);
    const tb = this.at(b);
    if (!ta || !tb || ta.frozen || tb.frozen) return INVALID;
    return this.performSwap(a, b, 'force');
  }

  /** "Red Card" booster: send one piece off, crack a frozen piece's ice or hit a stone or bus. Doesn't use up a move. */
  smash(p: Pos): MoveResult {
    const t = this.at(p);
    if (!this.blockAt(p) && (!t || t.kind === 'ball')) return INVALID;
    this.history.push({ type: 'smash', a: p });
    return { valid: true, steps: this.resolve({ extra: [p] }) };
  }

  /** "Free Kick" booster: a shot across the whole row of a cell, which clears it like a striker. Doesn't use up a move. */
  freeKick(p: Pos): MoveResult {
    if (!this.isCell(p)) return INVALID;
    this.history.push({ type: 'kick', a: p });
    return { valid: true, steps: this.resolve({ seeds: [{ kind: 'row', pos: p, wave: 0 }] }) };
  }

  /** "Extra Moves" booster. Recorded so a replay knows about it. */
  addMoves(count: number): void {
    this.movesLeft += count;
    this.extraMoves += count;
    this.history.push({ type: 'extraMoves', count });
  }

  /** The level's own moves still unused. Booster moves count as spent first, so they never earn the bonus. */
  unusedMoves(): number {
    return Math.max(0, this.movesLeft - this.extraMoves);
  }

  // ---------------------------------------------------------------- swap handling

  private performSwap(a: Pos, b: Pos, type: 'swap' | 'force'): MoveResult {
    const ta = this.at(a)!;
    const tb = this.at(b)!;
    this.swapCells(a, b);
    this.history.push({ type, a, b });
    const steps: Step[] = [{ kind: 'swap', a, b, ids: [ta.id, tb.id] }];
    const swipe: Swipe = { cells: [a, b], dir: a.r === b.r ? 'h' : 'v' };

    // After the swap ta sits at b and tb at a.
    const golden = ta.special === 'golden' ? ta : tb.special === 'golden' ? tb : null;
    const other = golden === ta ? tb : ta;
    if (golden && other.kind !== 'ball') {
      const gp = golden === ta ? b : a;
      const op = golden === ta ? a : b;
      steps.push(...this.goldenCombo(gp, golden, other, op, swipe));
    } else if (isSpecialPiece(ta) && isSpecialPiece(tb)) {
      const lines = [ta.special, tb.special].filter(isLine).length;
      const kind: BlastKind = lines === 2 ? 'cross' : lines === 1 ? 'bigCross' : 'bigBomb';
      steps.push(
        ...this.resolve({
          seeds: [{ kind, pos: b, wave: 0 }],
          extra: [a, b],
          preActivated: [ta.id, tb.id],
          swipe,
        }),
      );
    } else {
      steps.push(...this.resolve({ prefer: [b, a], swipe }));
    }
    return { valid: true, steps };
  }

  private goldenCombo(gp: Pos, golden: Tile, other: Tile, op: Pos, swipe: Swipe): Step[] {
    if (other.special === 'golden') {
      return this.resolve({
        seeds: [{ kind: 'all', pos: gp, wave: 0 }],
        extra: [gp, op],
        preActivated: [golden.id, other.id],
        swipe,
      });
    }
    const color = other.color;
    if (other.special === 'none') {
      return this.resolve({
        seeds: [{ kind: 'color', pos: gp, wave: 0, color }],
        extra: [gp],
        preActivated: [golden.id],
        swipe,
      });
    }
    // Golden + line/bomb: every free piece of that colour becomes that special, then they all go off.
    const transformed: { id: number; pos: Pos; special: Special }[] = [];
    const seeds: Activation[] = [{ kind: 'color', pos: gp, wave: 0, color }];
    const pre = [golden.id];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const t = this.grid[r][c];
        if (!t || t.kind !== 'piece' || t.special === 'golden' || t.color !== color || t.frozen) continue;
        if (t.special === 'none') {
          t.special = other.special === 'bomb' ? 'bomb' : this.rng.next() < 0.5 ? 'lineH' : 'lineV';
          transformed.push({ id: t.id, pos: { r, c }, special: t.special });
        }
        pre.push(t.id);
        seeds.push(this.activationFor(t, { r, c }, 1));
      }
    }
    return [
      { kind: 'transform', tiles: transformed },
      ...this.resolve({ seeds, extra: [gp], preActivated: pre, swipe }),
    ];
  }

  // ---------------------------------------------------------------- resolution loop

  private resolve(opts: ResolveOpts = {}): Step[] {
    const steps: Step[] = [];
    let combo = 0;
    let first = true;
    let shuffled = false;
    for (let guard = 0; guard < 100; guard++) {
      const groups = this.findGroups();
      const forced = first && ((opts.seeds?.length ?? 0) > 0 || (opts.extra?.length ?? 0) > 0);
      if (groups.length > 0 || forced) {
        combo++;
        steps.push(this.doClear(groups, combo, first ? opts : {}));
        first = false;
        steps.push(this.gravity());
        continue;
      }
      first = false;
      const goal = this.collectBalls();
      if (goal) {
        steps.push(goal, this.gravity());
        continue;
      }
      // A board with no move gets one shuffle per resolution. If even that can't make one, give up
      // rather than shuffle forever (the level is then stuck: see isStuck).
      if (!this.isComplete() && !shuffled && !this.findHint()) {
        shuffled = true;
        steps.push(this.shuffle());
        continue;
      }
      break;
    }
    return steps;
  }

  /** No swap works even after shuffling. Very rare; the game ends the level. */
  isStuck(): boolean {
    return !this.isComplete() && !this.findHint();
  }

  private doClear(groups: Group[], combo: number, opts: ResolveOpts): Step {
    const clear = new Map<number, ClearInfo>();
    const immune = new Set<number>();
    const created: CreatedSpecial[] = [];
    const blasts: Blast[] = [];
    const activated = new Set<number>(opts.preActivated ?? []);
    const queue: Activation[] = [];
    /** Hits each stone or bus takes: one per match next to it, one per blast that reaches it. */
    const blockHits = new Map<Block, { n: number; wave: number; dist: number }>();
    const hitBlock = (b: Block, wave: number, dist: number): void => {
      const h = blockHits.get(b);
      if (h) h.n++;
      else blockHits.set(b, { n: 1, wave, dist });
    };
    /** Cells whose ice cracks (once per clear). */
    const iceHits = new Map<number, { wave: number; dist: number }>();

    const swipe = opts.swipe;
    for (const g of groups) {
      // Only a match that the swap itself made follows the swipe.
      const dir = swipe && g.cells.some((p) => swipe.cells.some((s) => samePos(p, s))) ? swipe.dir : undefined;
      const special = this.specialFor(g, dir);
      let at: Pos | undefined;
      if (special !== 'none') {
        at = this.specialPos(g, special, opts.prefer ?? []) ?? undefined;
        if (at) {
          immune.add(this.key(at));
          created.push({ pos: at, tile: this.makeTile('piece', special === 'golden' ? -1 : g.color, special) });
        }
      }
      for (const p of g.cells) clear.set(this.key(p), { wave: 0, dist: 0, mergeTo: at });
      const near = new Set<Block>();
      for (const p of g.cells)
        for (const d of NEIGHBOURS) {
          const b = this.blockAt({ r: p.r + d.r, c: p.c + d.c });
          if (b) near.add(b);
        }
      for (const b of near) hitBlock(b, 0, 0);
    }
    for (const p of opts.extra ?? []) {
      const b = this.blockAt(p);
      if (b) hitBlock(b, 0, 0);
      else if (!clear.has(this.key(p))) clear.set(this.key(p), { wave: 0, dist: 0 });
    }

    // Specials caught in a match go off.
    for (const [k, info] of clear) {
      const p = this.posOf(k);
      const t = this.at(p);
      if (t && t.special !== 'none' && !activated.has(t.id)) {
        activated.add(t.id);
        queue.push(this.activationFor(t, p, info.wave));
      }
    }
    queue.push(...(opts.seeds ?? []));

    // Blasts can set off more specials (chain reactions) and damage obstacles.
    while (queue.length > 0) {
      const act = queue.shift()!;
      const targets = this.blastTargets(act);
      blasts.push({ ...act, targets });
      const struck = new Set<Block>();
      for (const p of targets) {
        const k = this.key(p);
        const dist = manhattan(act.pos, p);
        const b = this.blockAt(p);
        if (b) {
          if (!struck.has(b)) {
            struck.add(b);
            hitBlock(b, act.wave + 1, dist);
          }
          continue;
        }
        if (immune.has(k)) continue;
        const t = this.at(p);
        if (!t) {
          if (this.ice[p.r][p.c] > 0 && !iceHits.has(k)) iceHits.set(k, { wave: act.wave + 1, dist });
          continue;
        }
        if (t.kind === 'ball') continue;
        if (!clear.has(k)) clear.set(k, { wave: act.wave + 1, dist });
        if (t.special !== 'none' && !activated.has(t.id)) {
          activated.add(t.id);
          queue.push(this.activationFor(t, p, act.wave + 1));
        }
      }
    }

    let points = 0;
    const removed: RemovedTile[] = [];
    const hits: Hit[] = [];
    for (const [k, info] of clear) {
      const p = this.posOf(k);
      const t = this.at(p);
      if (!t) continue;
      if (t.frozen) {
        // The ice takes the hit and the piece stays.
        t.frozen--;
        hits.push({ type: 'frozen', id: t.id, pos: p, hp: t.frozen, wave: info.wave, dist: info.dist });
        points += POINTS_PER_HIT;
        if (t.frozen === 0) points += this.cleared('frozen');
        continue;
      }
      removed.push({ ...this.removedInfo(t, p), wave: info.wave, dist: info.dist, mergeTo: info.mergeTo });
      this.collect(t);
      points += POINTS_PER_TILE * combo;
      this.grid[p.r][p.c] = null;
      if (this.ice[p.r][p.c] > 0 && !iceHits.has(k)) iceHits.set(k, { wave: info.wave, dist: info.dist });
    }
    for (const [k, info] of iceHits) {
      const p = this.posOf(k);
      this.ice[p.r][p.c]--;
      hits.push({ type: 'ice', id: 0, pos: p, hp: this.ice[p.r][p.c], wave: info.wave, dist: info.dist });
      points += POINTS_PER_HIT;
      if (this.ice[p.r][p.c] === 0) points += this.cleared('ice');
    }
    for (const [b, h] of blockHits) {
      const dmg = Math.min(h.n, b.hp);
      b.hp -= dmg;
      hits.push({ type: b.type, id: b.id, pos: { r: b.r, c: b.c }, hp: b.hp, wave: h.wave, dist: h.dist });
      points += POINTS_PER_HIT * dmg;
      if (b.hp === 0) {
        this.removeBlock(b);
        points += this.cleared(b.type);
      }
    }
    for (const cs of created) {
      this.grid[cs.pos.r][cs.pos.c] = cs.tile;
      points += SPECIAL_BONUS[cs.tile.special] * combo;
    }
    this.addScore(points);
    return { kind: 'clear', combo, removed, created, blasts, hits, points, score: this.score, goals: this.goalValues() };
  }

  /** An obstacle was cleared completely: counts towards its goal. Returns the bonus points. */
  private cleared(type: ObstacleType): number {
    for (const g of this.goals) if (g.goal.type === type) g.progress++;
    return CLEAR_BONUS[type];
  }

  private removeBlock(b: Block): void {
    for (let i = 0; i < b.w; i++) this.blockGrid[b.r][b.c + i] = null;
    this.blocks.splice(this.blocks.indexOf(b), 1);
  }

  private activationFor(t: Tile, pos: Pos, wave: number): Activation {
    switch (t.special) {
      case 'lineH':
        return { kind: 'row', pos, wave, color: t.color };
      case 'lineV':
        return { kind: 'col', pos, wave, color: t.color };
      case 'bomb':
        return { kind: 'bomb', pos, wave, color: t.color };
      default:
        return { kind: 'color', pos, wave, color: this.mostCommonColor() };
    }
  }

  private blastTargets(a: Activation): Pos[] {
    const seen = new Set<number>();
    const out: Pos[] = [];
    const add = (r: number, c: number): void => {
      if (r < 0 || r >= this.rows || c < 0 || c >= this.cols || !this.cell[r][c]) return;
      const k = r * this.cols + c;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ r, c });
    };
    const { r, c } = a.pos;
    const square = (radius: number): void => {
      for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) add(r + dr, c + dc);
    };
    const row = (rr: number): void => {
      for (let i = 0; i < this.cols; i++) add(rr, i);
    };
    const col = (cc: number): void => {
      for (let i = 0; i < this.rows; i++) add(i, cc);
    };
    switch (a.kind) {
      case 'row':
        row(r);
        break;
      case 'col':
        col(c);
        break;
      case 'cross':
        row(r);
        col(c);
        break;
      case 'bigCross':
        for (let d = -1; d <= 1; d++) {
          row(r + d);
          col(c + d);
        }
        break;
      case 'bomb':
        square(1);
        break;
      case 'bigBomb':
        square(2);
        break;
      case 'color':
        for (let rr = 0; rr < this.rows; rr++)
          for (let cc = 0; cc < this.cols; cc++) if (this.matchColor(rr, cc) === a.color) add(rr, cc);
        break;
      case 'all':
        for (let rr = 0; rr < this.rows; rr++) row(rr);
        break;
    }
    return out;
  }

  private mostCommonColor(): number {
    const counts = new Array<number>(this.colors).fill(0);
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const col = this.matchColor(r, c);
        if (col >= 0) counts[col]++;
      }
    let best = 0;
    for (let i = 1; i < counts.length; i++) if (counts[i] > counts[best]) best = i;
    return best;
  }

  /** Footballs resting on the bottom cell of their column go in. */
  private collectBalls(): Step | null {
    const removed: RemovedTile[] = [];
    for (let c = 0; c < this.cols; c++) {
      const r = this.exitRow(c);
      const t = r >= 0 ? this.grid[r][c] : null;
      if (t?.kind !== 'ball') continue;
      removed.push({ ...this.removedInfo(t, { r, c }), wave: 0, dist: 0 });
      this.collect(t);
      this.grid[r][c] = null;
      this.ballAvoid = c;
      this.ballSkip = this.rng.int(2);
    }
    if (removed.length === 0) return null;
    const points = POINTS_PER_BALL * removed.length;
    this.addScore(points);
    return { kind: 'goal', removed, points, score: this.score, goals: this.goalValues() };
  }

  // ---------------------------------------------------------------- gravity

  private solid(r: number, c: number): boolean {
    if (this.blockGrid[r][c]) return true;
    const t = this.grid[r][c];
    return !!t && !!t.frozen;
  }

  /**
   * Fills empty cells, one cell per tick for every falling piece, so the steps can be animated in sync:
   * 1. Each empty cell takes the piece in the cell above it (skipping gaps in the shape), and the top cell
   *    of each column takes a new piece.
   * 2. A cell under a stone, bus or frozen piece takes a piece sliding in diagonally from above-left or
   *    above-right, if that piece can't fall straight down.
   */
  private gravity(): Step {
    const moves = new Map<number, FallMove>();
    const spawned = new Map<number, Spawn>();
    const spawns: Spawn[] = [];
    const track = (t: Tile, from: Pos, to: Pos, tick: number): void => {
      const point = { r: to.r, c: to.c, t: tick };
      const s = spawned.get(t.id);
      if (s) {
        s.path!.push(point);
        s.to = to;
        return;
      }
      let m = moves.get(t.id);
      if (!m) {
        m = { id: t.id, from, to, path: [] };
        moves.set(t.id, m);
      }
      m.path!.push(point);
      m.to = to;
    };

    for (let tick = 1; tick < 1000; tick++) {
      const moved = new Set<number>();
      const diagonal: Pos[] = [];
      let any = false;
      for (let c = 0; c < this.cols; c++) {
        const cells = this.colCells[c];
        for (let i = cells.length - 1; i >= 0; i--) {
          const r = cells[i];
          if (this.grid[r][c] || this.blockGrid[r][c]) continue;
          if (i === 0) {
            const tile = this.makeTile('piece', this.rng.int(this.colors), 'none');
            this.grid[r][c] = tile;
            const s: Spawn = { tile, to: { r, c }, fromRow: r - 1, path: [{ r, c, t: tick }] };
            spawned.set(tile.id, s);
            spawns.push(s);
            moved.add(tile.id);
            any = true;
            continue;
          }
          const ar = cells[i - 1];
          const above = this.grid[ar][c];
          if (this.solid(ar, c)) diagonal.push({ r, c });
          else if (above && !moved.has(above.id)) {
            this.grid[r][c] = above;
            this.grid[ar][c] = null;
            track(above, { r: ar, c }, { r, c }, tick);
            moved.add(above.id);
            any = true;
          }
        }
      }
      diagonal.sort((p, q) => q.r - p.r || p.c - q.c);
      for (const p of diagonal) {
        if (this.grid[p.r][p.c]) continue;
        const sides = (tick + p.c) % 2 === 0 ? [-1, 1] : [1, -1];
        for (const d of sides) {
          const src = { r: p.r - 1, c: p.c + d };
          if (!this.isCell(src)) continue;
          const t = this.grid[src.r][src.c];
          if (!t || t.frozen || moved.has(t.id)) continue;
          // Only a piece that can't fall straight down slides sideways.
          const below = this.colCells[src.c].find((r) => r > src.r);
          if (below !== undefined && !this.grid[below][src.c] && !this.blockGrid[below][src.c]) continue;
          this.grid[p.r][p.c] = t;
          this.grid[src.r][src.c] = null;
          track(t, src, p, tick);
          moved.add(t.id);
          any = true;
          break;
        }
      }
      if (!any) break;
    }
    this.maybeSpawnBall(spawns);
    return { kind: 'fall', moves: [...moves.values()], spawns };
  }

  /** Columns tall enough for a football to start in: at least three cells, so it can't score straight away. */
  private ballColumn(c: number): boolean {
    return this.exitRow(c) - this.topRow(c) >= 2;
  }

  /**
   * Turns one of the pieces that just came in at the top of a column into a football, when the level needs
   * another. Columns that already hold a football are left out, and so is the column the last football went in
   * by: it refills first, and the new football comes down the second or third column that refills after it
   * (columns that refill together count in a random order). Only tall columns take one, if the level has any.
   */
  private maybeSpawnBall(spawns: Spawn[]): void {
    if (this.ballsSpawned >= this.ballsTarget() || this.countBalls() >= this.ballsMaxOnBoard()) return;
    const anyTall = this.colCells.some((_, c) => this.ballColumn(c));
    const withBall = new Set<number>();
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) if (this.grid[r][c]?.kind === 'ball') withBall.add(c);
    // Only avoid the last column when there is somewhere else for a football to go.
    const avoid = this.colCells.some((_, c) => c !== this.ballAvoid && !withBall.has(c) && (!anyTall || this.ballColumn(c))) ? this.ballAvoid : -1;
    const atTop = spawns.filter((s) => s.to.r === this.topRow(s.to.c) && s.to.c !== avoid);
    if (atTop.length === 0) return;
    for (const s of this.rng.shuffle(atTop)) {
      const c = s.to.c;
      if (withBall.has(c) || (anyTall && !this.ballColumn(c))) continue;
      if (this.ballSkip > 0) {
        this.ballSkip--;
        continue;
      }
      s.tile.kind = 'ball';
      s.tile.color = -1;
      this.ballsSpawned++;
      this.ballAvoid = -1;
      return;
    }
  }

  /**
   * A board with no move: the free pieces swap places until there is a move (and no ready-made match). If no
   * arrangement of these pieces has a move (too few of each player), some of them change into other players too.
   */
  private shuffle(): Step {
    const positions: Pos[] = [];
    const tiles: Tile[] = [];
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const t = this.grid[r][c];
        if (t && t.kind === 'piece' && !t.frozen) {
          positions.push({ r, c });
          tiles.push(t);
        }
      }
    const from = new Map(tiles.map((t, i) => [t.id, positions[i]]));
    const place = (): void =>
      tiles.forEach((t, i) => {
        this.grid[positions[i].r][positions[i].c] = t;
      });
    const good = (): boolean => this.findGroups().length === 0 && !!this.findHint();
    let ok = false;
    for (let attempt = 0; attempt < 200 && !ok; attempt++) {
      this.rng.shuffle(tiles);
      place();
      ok = good();
    }
    const recolor: { id: number; color: number }[] = [];
    if (!ok) {
      // Plain players get new colours (specials keep theirs), each one that doesn't line up three.
      const plain = tiles.filter((t) => t.special === 'none');
      const before = new Map(plain.map((t) => [t.id, t.color]));
      for (let attempt = 0; attempt < 200 && !ok; attempt++) {
        for (const t of plain) t.color = -1;
        tiles.forEach((t, i) => {
          if (t.special === 'none') t.color = this.safeColor(positions[i].r, positions[i].c);
        });
        ok = good();
      }
      if (!ok) for (const t of plain) t.color = before.get(t.id)!;
      else for (const t of plain) if (t.color !== before.get(t.id)) recolor.push({ id: t.id, color: t.color });
    }
    const moves = tiles
      .map((t, i) => ({ id: t.id, from: from.get(t.id)!, to: positions[i] }))
      .filter((m) => !samePos(m.from, m.to));
    return recolor.length ? { kind: 'shuffle', moves, recolor } : { kind: 'shuffle', moves };
  }

  /** Shuffles the board if no move is possible. Returns the steps to animate (usually none). */
  shuffleIfStuck(): Step[] {
    return this.findHint() ? [] : this.resolve();
  }

  // ---------------------------------------------------------------- matching

  private findRuns(): Run[] {
    const runs: Run[] = [];
    for (let r = 0; r < this.rows; r++) {
      let c = 0;
      while (c < this.cols) {
        const color = this.matchColor(r, c);
        let e = c + 1;
        if (color >= 0) while (e < this.cols && this.matchColor(r, e) === color) e++;
        if (color >= 0 && e - c >= 3) {
          const cells: Pos[] = [];
          for (let i = c; i < e; i++) cells.push({ r, c: i });
          runs.push({ dir: 'h', color, cells });
        }
        c = e;
      }
    }
    for (let c = 0; c < this.cols; c++) {
      let r = 0;
      while (r < this.rows) {
        const color = this.matchColor(r, c);
        let e = r + 1;
        if (color >= 0) while (e < this.rows && this.matchColor(e, c) === color) e++;
        if (color >= 0 && e - r >= 3) {
          const cells: Pos[] = [];
          for (let i = r; i < e; i++) cells.push({ r: i, c });
          runs.push({ dir: 'v', color, cells });
        }
        r = e;
      }
    }
    return runs;
  }

  /** Runs that share a cell (L, T and + shapes) form one group. */
  private findGroups(): Group[] {
    const runs = this.findRuns();
    const parent = runs.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map<number, number>();
    runs.forEach((run, i) => {
      for (const p of run.cells) {
        const k = this.key(p);
        const o = owner.get(k);
        if (o === undefined) owner.set(k, i);
        else parent[find(i)] = find(o);
      }
    });
    const byRoot = new Map<number, Group>();
    runs.forEach((run, i) => {
      const root = find(i);
      let g = byRoot.get(root);
      if (!g) {
        g = { cells: [], color: run.color, runs: [] };
        byRoot.set(root, g);
      }
      g.runs.push(run);
    });
    for (const g of byRoot.values()) {
      const seen = new Set<number>();
      for (const run of g.runs)
        for (const p of run.cells) {
          const k = this.key(p);
          if (!seen.has(k)) {
            seen.add(k);
            g.cells.push(p);
          }
        }
    }
    return [...byRoot.values()];
  }

  /** @param swipe which way the player swiped, when their swap made this group. */
  private specialFor(g: Group, swipe?: Dir): Special {
    const longest = g.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
    if (longest.cells.length >= 5) return 'golden';
    const hasH = g.runs.some((r) => r.dir === 'h');
    const hasV = g.runs.some((r) => r.dir === 'v');
    if (hasH && hasV) return 'bomb';
    // Four in a line: the striker points the way the player swiped. One made by falling pieces points along its line.
    if (longest.cells.length === 4) return (swipe ?? longest.dir) === 'h' ? 'lineH' : 'lineV';
    return 'none';
  }

  /** Where a new special goes: a cell of the group whose piece is cleared (not a frozen one), or null if there is none. */
  private specialPos(g: Group, special: Special, prefer: Pos[]): Pos | null {
    const free = (p: Pos): boolean => !this.at(p)?.frozen;
    for (const p of prefer) if (free(p) && g.cells.some((c) => samePos(c, p))) return p;
    if (special === 'bomb') {
      const inH = new Set(g.runs.filter((r) => r.dir === 'h').flatMap((r) => r.cells.map((p) => this.key(p))));
      for (const run of g.runs) {
        if (run.dir !== 'v') continue;
        for (const p of run.cells) if (inH.has(this.key(p)) && free(p)) return p;
      }
    }
    const longest = g.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
    const middle = longest.cells[Math.floor((longest.cells.length - 1) / 2)];
    if (free(middle)) return middle;
    return g.cells.find(free) ?? null;
  }

  private hasMatchAt(p: Pos): boolean {
    const color = this.matchColor(p.r, p.c);
    if (color < 0) return false;
    let h = 1;
    for (let c = p.c - 1; c >= 0 && this.matchColor(p.r, c) === color; c--) h++;
    for (let c = p.c + 1; c < this.cols && this.matchColor(p.r, c) === color; c++) h++;
    if (h >= 3) return true;
    let v = 1;
    for (let r = p.r - 1; r >= 0 && this.matchColor(r, p.c) === color; r--) v++;
    for (let r = p.r + 1; r < this.rows && this.matchColor(r, p.c) === color; r++) v++;
    return v >= 3;
  }

  /** Colour used for matching, or -1 for things that never match (footballs, golden balls, gaps). */
  private matchColor(r: number, c: number): number {
    const t = this.grid[r]?.[c];
    return t && t.kind === 'piece' && t.special !== 'golden' ? t.color : -1;
  }

  // ---------------------------------------------------------------- setup and helpers

  private generate(frozen: { p: Pos; hp: number }[]): void {
    const open = (r: number, c: number): boolean => this.cell[r][c] && !this.blockGrid[r][c];
    for (let attempt = 0; attempt < 500; attempt++) {
      for (let r = 0; r < this.rows; r++)
        for (let c = 0; c < this.cols; c++) this.grid[r][c] = open(r, c) ? this.makeTile('piece', this.safeColor(r, c), 'none') : null;
      this.freeze(frozen);
      this.ballsSpawned = 0;
      const balls = Math.min(this.ballsMaxOnBoard(), this.ballsTarget());
      // Footballs start in the top cell of some columns (tall ones, so they don't score straight away).
      const free = [...Array(this.cols).keys()].filter((c) => {
        const r = this.topRow(c);
        return r >= 0 && open(r, c) && !this.grid[r][c]?.frozen;
      });
      const tall = free.filter((c) => this.ballColumn(c));
      const tops = tall.length >= balls ? tall : free;
      for (const c of this.rng.shuffle(tops).slice(0, balls)) {
        this.grid[this.topRow(c)][c] = this.makeTile('ball', -1, 'none');
        this.ballsSpawned++;
      }
      if (this.findHint()) return;
    }
  }

  private freeze(frozen: { p: Pos; hp: number }[]): void {
    for (const { p, hp } of frozen) {
      const t = this.grid[p.r][p.c];
      if (t && t.kind === 'piece' && t.special === 'none') t.frozen = hp;
    }
  }

  /** A colour that does not complete a run with the two tiles to the left or above. */
  private safeColor(r: number, c: number): number {
    const banned = new Set<number>();
    const left = this.matchColor(r, c - 1);
    if (c >= 2 && left >= 0 && left === this.matchColor(r, c - 2)) banned.add(left);
    const up = this.matchColor(r - 1, c);
    if (r >= 2 && up >= 0 && up === this.matchColor(r - 2, c)) banned.add(up);
    const options: number[] = [];
    for (let i = 0; i < this.colors; i++) if (!banned.has(i)) options.push(i);
    return this.rng.pick(options);
  }

  private load(layout: string[]): void {
    layout.forEach((line, r) => {
      line
        .trim()
        .split(/\s+/)
        .forEach((tok, c) => {
          this.grid[r][c] = this.cell[r][c] && !this.blockGrid[r][c] ? this.parseToken(tok) : null;
        });
    });
  }

  private parseToken(tok: string): Tile | null {
    if (tok === '.' || tok === '_' || tok === '#') return null;
    if (tok === 'B') {
      this.ballsSpawned++;
      return this.makeTile('ball', -1, 'none');
    }
    if (tok === 'G') return this.makeTile('piece', -1, 'golden');
    const suffix = tok.slice(1).replace('*', '');
    const special: Special = suffix === 'h' ? 'lineH' : suffix === 'v' ? 'lineV' : suffix === 'x' ? 'bomb' : 'none';
    const t = this.makeTile('piece', Number(tok[0]), special);
    if (tok.endsWith('*')) t.frozen = 1;
    return t;
  }

  private makeTile(kind: TileKind, color: number, special: Special): Tile {
    return { id: this.nextId++, kind, color, special };
  }

  private removedInfo(t: Tile, pos: Pos): Omit<RemovedTile, 'wave' | 'dist'> {
    return { id: t.id, pos, color: t.color, special: t.special, kind: t.kind };
  }

  private collect(t: Tile): void {
    for (const g of this.goals) {
      if (g.goal.type === 'collect' && t.kind === 'piece' && t.color === g.goal.color) g.progress++;
      if (g.goal.type === 'balls' && t.kind === 'ball') g.progress++;
    }
  }

  private addScore(points: number): void {
    this.score += points;
    for (const g of this.goals) if (g.goal.type === 'score') g.progress = this.score;
  }

  private ballsTarget(): number {
    return this.level.goals.reduce((n, g) => n + (g.type === 'balls' ? g.count : 0), 0);
  }

  private ballsMaxOnBoard(): number {
    return this.level.ballsOnBoard ?? 1;
  }

  private countBalls(): number {
    let n = 0;
    for (const row of this.grid) for (const t of row) if (t?.kind === 'ball') n++;
    return n;
  }

  private swapCells(a: Pos, b: Pos): void {
    const t = this.grid[a.r][a.c];
    this.grid[a.r][a.c] = this.grid[b.r][b.c];
    this.grid[b.r][b.c] = t;
  }

  private key(p: Pos): number {
    return p.r * this.cols + p.c;
  }

  private posOf(k: number): Pos {
    return { r: Math.floor(k / this.cols), c: k % this.cols };
  }
}
