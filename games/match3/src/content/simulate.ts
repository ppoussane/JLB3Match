/**
 * Simulated players for testing levels: how often a level is won, with how many moves to spare, and what
 * scores and times to expect. The admin panel's level editor runs these to suggest stars and times.
 */
import { Match3, UNUSED_MOVE_POINTS } from '../core/match3';
import { Rng } from '../core/rng';
import type { Difficulty, LevelDef, Pos, SpeedTimes } from '../core/types';

/** random: any swap that works (a careless player). mixed: half careful, half careless (a casual player). greedy: a careful player. */
export type Bot = 'random' | 'mixed' | 'greedy';
export const BOTS: readonly Bot[] = ['random', 'mixed', 'greedy'];

export interface BotGame {
  won: boolean;
  /** Swaps made. */
  used: number;
  /** Match points, and the total with unused moves (no speed rewards); 0 when lost. */
  points: number;
  total: number;
}

function allMoves(m: Match3): [Pos, Pos][] {
  const out: [Pos, Pos][] = [];
  for (let r = 0; r < m.rows; r++)
    for (let c = 0; c < m.cols; c++)
      for (const b of [
        { r, c: c + 1 },
        { r: r + 1, c },
      ])
        if (m.canSwap({ r, c }, b)) out.push([{ r, c }, b]);
  return out;
}

function ballDepth(m: Match3): number {
  let d = 0;
  m.grid.forEach((row, r) =>
    row.forEach((t) => {
      if (t?.kind === 'ball') d += r;
    }),
  );
  return d;
}

/** How much closer a move gets to winning, as a careful player would judge it. */
function value(before: Match3, after: Match3): number {
  let s = after.score - before.score + 3000 * (ballDepth(after) - ballDepth(before));
  after.goals.forEach((g, i) => {
    const gained = Math.min(g.progress, g.target) - Math.min(before.goals[i].progress, g.target);
    const goal = g.goal;
    if (goal.type === 'collect') s += 120 * gained;
    else if (goal.type === 'balls') s += 30000 * gained;
    else if (goal.type !== 'score') {
      s += 1500 * gained;
      if (g.progress < g.target) s += 400 * (before.obstacleHp(goal.type) - after.obstacleHp(goal.type));
    }
  });
  return s;
}

function bestMove(m: Match3): [Pos, Pos] | null {
  let best: [Pos, Pos] | null = null;
  let bestValue = -Infinity;
  for (const mv of allMoves(m)) {
    const copy = m.clone();
    copy.trySwap(mv[0], mv[1]);
    const v = value(m, copy);
    if (v > bestValue) {
      bestValue = v;
      best = mv;
    }
  }
  return best;
}

/** One game by a simulated player. */
export function playBot(level: LevelDef, seed: number, bot: Bot): BotGame {
  const m = new Match3(level, seed);
  const rng = new Rng(Math.imul(seed, 7919) + 1);
  let used = 0;
  while (!m.isComplete() && m.movesLeft > 0) {
    const careful = bot === 'greedy' || (bot === 'mixed' && rng.next() < 0.5);
    const mv = careful ? bestMove(m) : rng.pick(allMoves(m));
    if (!mv) break;
    m.trySwap(mv[0], mv[1]);
    used++;
  }
  const won = m.isComplete();
  return { won, used, points: m.score, total: won ? m.score + m.unusedMoves() * UNUSED_MOVE_POINTS : 0 };
}

export const percentile = (xs: readonly number[], p: number): number =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : 0;

export interface BotStats {
  bot: Bot;
  runs: number;
  wins: number;
  /** Swaps used in winning games: 10th, 50th and 90th percentiles. */
  moves: [number, number, number];
  /** Totals of winning games (match points plus unused moves): 10th, 50th and 90th percentiles. */
  totals: [number, number, number];
}

export interface SimulationReport {
  bots: BotStats[];
  /** Share of wins across a population of players (a quarter careless, half casual, a quarter careful). */
  winRate: number;
  difficulty: Difficulty;
  /** Settings the simulated players suggest. */
  suggested: { stars: [number, number, number]; times: SpeedTimes };
}

/** The population of players: a quarter careless, half casual, a quarter careful. */
const MIX: readonly [Bot, number][] = [
  ['random', 0.25],
  ['mixed', 0.5],
  ['greedy', 0.25],
];

export interface SimulateOptions {
  /** Games per bot (default 30). */
  runs?: number;
  /** First board seed (default 1000). The same seeds give the same report. */
  seed?: number;
  /** Called after each game, for a progress bar. */
  onProgress?: (done: number, total: number) => void;
}

const round = (n: number, to: number): number => Math.max(to, Math.round(n / to) * to);

/** Population win rate each difficulty aims for (tuneLevel). */
export const DIFFICULTY_WIN_RATE: Record<Difficulty, number> = { easy: 0.88, medium: 0.7, hard: 0.5, 'very hard': 0.34 };

/** How far from its difficulty's win rate a tuned level may land. */
export const TUNE_TOLERANCE = 0.08;

/** The difficulty a population win rate stands for: the bands round DIFFICULTY_WIN_RATE. */
export function difficultyOf(winRate: number): Difficulty {
  return winRate >= 0.79 ? 'easy' : winRate >= 0.6 ? 'medium' : winRate >= 0.42 ? 'hard' : 'very hard';
}

/** Every simulated game, by bot. */
function playAll(level: LevelDef, runs: number, seed0: number, onProgress?: (done: number, total: number) => void): Map<Bot, BotGame[]> {
  const total = runs * BOTS.length;
  let done = 0;
  const games = new Map<Bot, BotGame[]>();
  for (const bot of BOTS) {
    const list: BotGame[] = [];
    for (let i = 0; i < runs; i++) {
      list.push(playBot(level, seed0 + i, bot));
      onProgress?.(++done, total);
    }
    games.set(bot, list);
  }
  return games;
}

/** Plays the level with simulated players and suggests star scores and speed times. */
export function simulateLevel(level: LevelDef, opts: SimulateOptions = {}): SimulationReport {
  const runs = opts.runs ?? 30;
  const seed0 = opts.seed ?? 1000;
  return summarize(level, playAll(level, runs, seed0, opts.onProgress), runs, seed0);
}

function summarize(level: LevelDef, games: Map<Bot, BotGame[]>, runs: number, seed0: number): SimulationReport {
  const bots: BotStats[] = BOTS.map((bot) => {
    const wins = games.get(bot)!.filter((g) => g.won);
    const moves = wins.map((g) => g.used);
    const totals = wins.map((g) => g.total);
    return {
      bot,
      runs,
      wins: wins.length,
      moves: [percentile(moves, 0.1), percentile(moves, 0.5), percentile(moves, 0.9)],
      totals: [percentile(totals, 0.1), percentile(totals, 0.5), percentile(totals, 0.9)],
    };
  });
  const winRate = MIX.reduce((sum, [bot, w]) => sum + (w * bots.find((b) => b.bot === bot)!.wins) / runs, 0);
  const difficulty = difficultyOf(winRate);

  // Star scores from the population's winning totals: a typical win earns 2 stars, a fine one 3.
  const rng = new Rng(seed0 * 31 + level.colors);
  const population: BotGame[] = [];
  for (let i = 0; i < 4000; i++) {
    let u = rng.next();
    const bot = MIX.find(([, w]) => (u -= w) < 0)?.[0] ?? 'mixed';
    const g = rng.pick(games.get(bot)!);
    if (g.won) population.push(g);
  }
  const totals = population.map((g) => g.total);
  const scoreGoal = level.goals.find((g) => g.type === 'score');
  const one = Math.max(scoreGoal?.type === 'score' ? scoreGoal.target : 0, round(percentile(totals, 0.05), 500));
  const two = Math.max(one + 500, round(percentile(totals, 0.5), 500));
  const three = Math.max(two + 500, round(percentile(totals, 0.85), 500));
  return { bots, winRate, difficulty, suggested: { stars: [one, two, three], times: suggestTimes(population, rng) } };
}

export interface TuneOptions extends SimulateOptions {
  /** The most moves the level may get (default 70). */
  maxMoves?: number;
  /** The fewest (default 10). */
  minMoves?: number;
}

export interface TuneResult {
  /** The level with its moves, stars, times and difficulty set. */
  level: LevelDef;
  report: SimulationReport;
  /**
   * Whether it landed in the difficulty asked for, within TUNE_TOLERANCE of its win rate (otherwise
   * `level.difficulty` says where it did land).
   */
  hit: boolean;
}

/**
 * Sets a level's moves so it plays at a difficulty, with stars and times to match. The simulated players play
 * each board once with plenty of moves: a game won in n swaps is won with any move limit of n or more (they
 * don't play differently with fewer moves left), so one round of games gives the win rate for every limit.
 * The limit closest to the difficulty's win rate wins; `hit` is false when even that one is outside the
 * difficulty's band (try another level).
 */
export function tuneLevel(level: LevelDef, difficulty: Difficulty, opts: TuneOptions = {}): TuneResult {
  const runs = opts.runs ?? 30;
  const seed0 = opts.seed ?? 1000;
  const max = opts.maxMoves ?? 70;
  const min = Math.min(max, opts.minMoves ?? 10);
  const games = playAll({ ...level, moves: max }, runs, seed0, opts.onProgress);
  const rateAt = (moves: number): number =>
    MIX.reduce((sum, [bot, w]) => sum + (w * games.get(bot)!.filter((g) => g.won && g.used <= moves).length) / runs, 0);
  const target = DIFFICULTY_WIN_RATE[difficulty];
  let best = -1;
  let bestGap = Infinity;
  for (let m = min; m <= max; m++) {
    const gap = Math.abs(rateAt(m) - target);
    // Ties go to more moves: kinder to players.
    if (gap <= bestGap) {
      best = m;
      bestGap = gap;
    }
  }
  // The same games with `best` moves: wins that needed more are losses, and the others keep fewer moves spare.
  const rescored = new Map<Bot, BotGame[]>(
    [...games].map(([bot, list]) => [
      bot,
      list.map((g) => {
        const won = g.won && g.used <= best;
        return { ...g, won, total: won ? g.points + (best - g.used) * UNUSED_MOVE_POINTS : 0 };
      }),
    ]),
  );
  const tuned = { ...level, moves: best };
  const report = summarize(tuned, rescored, runs, seed0);
  return { level: { ...tuned, stars: report.suggested.stars, times: report.suggested.times, difficulty: report.difficulty }, report, hit: report.difficulty === difficulty && Math.abs(report.winRate - target) <= TUNE_TOLERANCE };
}

/**
 * Winning times for a population of wins. Each simulated player thinks at their own speed (median 3.3 s a
 * move, the quickest 10% under about 2 s) and each move varies around it. Animations don't count, as in
 * the game. Average is the mean, top 10% the 10th percentile and the record the 3rd percentile.
 */
export function suggestTimes(wins: readonly BotGame[], rng = new Rng(7)): SpeedTimes {
  if (wins.length === 0) return { average: 120, top10: 60, record: 40 };
  const MEDIAN_S = 3.3;
  const PLAYER_SPREAD = 0.4;
  const MOVE_SPREAD = 0.5;
  const normal = (): number => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
  const times: number[] = [];
  for (let i = 0; i < 20000; i++) {
    const g = rng.pick(wins);
    const speed = MEDIAN_S * Math.exp(PLAYER_SPREAD * normal());
    let t = 0;
    for (let k = 0; k < g.used; k++) t += speed * Math.exp(MOVE_SPREAD * normal() - (MOVE_SPREAD * MOVE_SPREAD) / 2);
    times.push(t);
  }
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const average = round(mean, 5);
  const top10 = Math.min(average - 1, Math.max(2, Math.round(percentile(times, 0.1))));
  const record = Math.min(top10 - 1, Math.max(1, Math.round(percentile(times, 0.03))));
  return { average, top10, record };
}

