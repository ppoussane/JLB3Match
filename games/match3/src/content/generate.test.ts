import { describe, expect, it } from 'vitest';
import { checkLevel } from './board';
import { BONUS_LEVELS, withBonusLevels, withoutBonusLevels } from './bonus-levels';
import { DEFAULT_SEASONS } from './defaults';
import { DIFFICULTIES, LEVEL_KINDS, RANDOM_MOVES, randomLevel, randomTunedLevel } from './generate';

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
