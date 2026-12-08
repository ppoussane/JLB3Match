import { describe, expect, it } from 'vitest';
import { checkLevel } from './board';
import { BONUS_LEVELS, withBonusLevels, withoutBonusLevels } from './bonus-levels';
import { DEFAULT_SEASONS } from './defaults';
import { DIFFICULTIES, LEVEL_KINDS, RANDOM_MOVES, RANDOM_NAMES, freshName, randomLevel, randomSeasonPlan, randomTunedLevel, risingDifficulty } from './generate';

describe('random levels', () => {
  it('always draws a level that passes the checks, of the kind asked for', () => {
    for (const difficulty of DIFFICULTIES) {
      for (const kind of LEVEL_KINDS) {
        for (let seed = 1; seed <= 4; seed++) {
          const level = randomLevel({ seed, difficulty, kind });
          expect(checkLevel({ id: 0, ...level }).errors, `${difficulty} ${kind} ${seed}`).toEqual([]);
          expect(level.difficulty).toBe(difficulty);
          const first = level.goals[0].type;
          const want = { collect: 'collect', balls: 'balls', score: 'score', ice: 'ice', frozen: 'frozen', stone: 'stone', bus: 'bus' }[kind];
          expect(first).toBe(want);
        }
      }
    }
  });

  it('gives the same level for the same seed, and others for other seeds', () => {
    const a = randomLevel({ seed: 7, difficulty: 'hard' });
    expect(randomLevel({ seed: 7, difficulty: 'hard' })).toEqual(a);
    const others = [8, 9, 10, 11].map((seed) => JSON.stringify(randomLevel({ seed, difficulty: 'hard' })));
    expect(new Set([JSON.stringify(a), ...others]).size).toBe(5);
  });

  it('keeps to the kinds allowed and the board size asked for', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const level = randomLevel({ seed, difficulty: 'medium', allow: ['collect', 'score'], rows: 11, cols: 8 });
      expect(level.goals.every((g) => g.type === 'collect' || g.type === 'score')).toBe(true);
      expect([level.rows, level.cols]).toEqual([11, 8]);
    }
  });

  it('sets the moves from simulated players, within the limits', () => {
    const { level, report } = randomTunedLevel({ seed: 3, difficulty: 'easy', kind: 'collect' }, { runs: 4, tries: 1 });
    expect(level.moves).toBeGreaterThanOrEqual(RANDOM_MOVES.min);
    expect(level.moves).toBeLessThanOrEqual(RANDOM_MOVES.max);
    expect(level.stars[0]).toBeLessThan(level.stars[1]);
    expect(level.difficulty).toBe(report.difficulty);
  });
});

describe('random seasons', () => {
  it('get harder level by level, and never have the same main goal twice in a row', () => {
    const plan = randomSeasonPlan({ count: 15, seed: 5, difficulty: 'rising' });
    expect(plan).toHaveLength(15);
    const steps = plan.map((o) => DIFFICULTIES.indexOf(o.difficulty));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect([plan[0].difficulty, plan[14].difficulty]).toEqual(['easy', 'very hard']);
    for (let i = 1; i < plan.length; i++) expect(plan[i].kind, `level ${i + 1}`).not.toBe(plan[i - 1].kind);
    expect(new Set(plan.map((o) => o.seed)).size).toBe(15);
    expect(randomSeasonPlan({ count: 15, seed: 5, difficulty: 'rising' })).toEqual(plan);
    expect(randomSeasonPlan({ count: 15, seed: 6, difficulty: 'rising' })).not.toEqual(plan);
  });

  it('can give every level the same difficulty and board size', () => {
    const plan = randomSeasonPlan({ count: 6, seed: 9, difficulty: 'hard', rows: 11, cols: 8 });
    expect(plan.every((o) => o.difficulty === 'hard' && o.rows === 11 && o.cols === 8)).toBe(true);
  });

  it('spread the difficulties through the season', () => {
    expect([0, 1, 2, 3].map((i) => risingDifficulty(i, 4))).toEqual(['easy', 'medium', 'hard', 'very hard']);
    expect(risingDifficulty(0, 1)).toBe('easy');
    const counts = Object.fromEntries(DIFFICULTIES.map((d) => [d, 0]));
    for (let i = 0; i < 20; i++) counts[risingDifficulty(i, 20)]++;
    expect(counts).toEqual({ easy: 6, medium: 6, hard: 5, 'very hard': 3 });
  });

  it('give each level a name of its own while its goal has names left', () => {
    const level = { name: RANDOM_NAMES.ice[0], goals: [{ type: 'ice' as const, count: 10 }] };
    expect(freshName(level, new Set(['Header']))).toBe(RANDOM_NAMES.ice[0]);
    const other = freshName(level, new Set([RANDOM_NAMES.ice[0]]));
    expect(RANDOM_NAMES.ice.filter((n) => n !== RANDOM_NAMES.ice[0])).toContain(other);
    expect(freshName(level, new Set(RANDOM_NAMES.ice))).toBe(RANDOM_NAMES.ice[0]);
    // A name typed in the editor stays as it is.
    expect(freshName({ ...level, name: 'My Level' }, new Set(['My Level']))).toBe('My Level');
  });

  it('have names that are all different, and none a built-in level has', () => {
    const names = Object.values(RANDOM_NAMES).flat();
    expect(new Set(names).size).toBe(names.length);
    const bonus = new Set(BONUS_LEVELS.map((b) => b.level.id));
    const builtIn = new Set(DEFAULT_SEASONS.flatMap((s) => s.levels.filter((l) => !bonus.has(l.id)).map((l) => l.name)));
    expect(names.filter((n) => builtIn.has(n))).toEqual([]);
  });
});

describe('bonus levels', () => {
  it('pass the checks and each has a difficulty', () => {
    for (const b of BONUS_LEVELS) {
      expect(checkLevel(b.level).errors, b.level.name).toEqual([]);
      expect(DIFFICULTIES).toContain(b.level.difficulty);
    }
  });

  it('sit in their season after the level they follow, and come out again', () => {
    const ids = new Set(BONUS_LEVELS.map((b) => b.level.id));
    for (const season of DEFAULT_SEASONS) {
      const mine = BONUS_LEVELS.filter((b) => b.seasonId === season.id);
      for (const b of mine) {
        const at = season.levels.findIndex((l) => l.id === b.level.id);
        expect(at, b.level.name).toBeGreaterThan(0);
        // After its level, or after other bonus levels that follow the same one.
        const before = season.levels.slice(0, at).reverse().find((l) => !ids.has(l.id));
        expect(before?.id).toBe(b.after);
      }
      const plain = withoutBonusLevels(season, ids);
      expect(plain.levels.some((l) => ids.has(l.id))).toBe(false);
      expect(withBonusLevels(plain)).toEqual(season);
    }
  });
});
