import { describe, expect, it } from 'vitest';
import { replay, scoreRun } from '@game/core/replay';
import type { HistoryEntry } from '@game/core/types';
import { countSwaps, inWindow, mergeBest, plausibleSeconds, verifyRun } from '../src/runs';
import { DEFAULT_LEVELS, easyLevel, playLevel } from './helpers';

const wall = 600;

describe('run verification with the real engine', () => {
  it('replays a played default level to the same board and score', () => {
    const level = DEFAULT_LEVELS[0];
    const seed = 123456789;
    const { game, history } = playLevel(level, seed);
    expect(history.length).toBeGreaterThan(3);

    const again = replay(level, seed, history);
    expect(again.ok).toBe(true);
    expect(again.game.score).toBe(game.score);
    expect(again.game.movesLeft).toBe(game.movesLeft);
    expect(again.game.isComplete()).toBe(game.isComplete());
    expect(again.game.goalValues()).toEqual(game.goalValues());

    const seconds = 3 * history.length;
    const verdict = verifyRun({ level, seed, history, claimedSeconds: seconds, wallSeconds: wall, times: level.times });
    expect(verdict.ok).toBe(true);
    if (!verdict.ok) return;
    expect(verdict.won).toBe(game.isComplete());
    expect(verdict.score).toEqual(scoreRun(game, seconds, level.times));
  });

  it('scores a winning run exactly as the game does, including speed rewards', () => {
    const level = easyLevel();
    for (const seed of [1, 42, 9001, 2 ** 32 - 5]) {
      const { game, history } = playLevel(level, seed);
      expect(game.isComplete()).toBe(true);
      // Fast enough for every speed reward, slow enough to be believable.
      const seconds = Math.max(0.2 * countSwaps(history), 20);
      const verdict = verifyRun({ level, seed, history, claimedSeconds: seconds, wallSeconds: wall, times: level.times });
      expect(verdict).toMatchObject({ ok: true, won: true, seconds });
      if (!verdict.ok) continue;
      const expected = scoreRun(game, seconds, level.times);
      expect(verdict.score.total).toBe(expected.total);
      expect(verdict.score.stars).toBe(expected.stars);
      expect(verdict.score.speed.map((s) => s.tier)).toEqual(['average', 'top10', 'record']);
      expect(verdict.score.total).toBeGreaterThan(game.score);
    }
  });

  it('rejects a history with a changed move', () => {
    const level = DEFAULT_LEVELS[0];
    const seed = 77;
    const { history } = playLevel(level, seed, 12);
    const i = history.findIndex((h) => h.type === 'swap');
    const tampered: HistoryEntry[] = structuredClone(history);
    const h = tampered[i] as Extract<HistoryEntry, { b: unknown }>;
    // Not a neighbour any more: the engine refuses it.
    h.b = { r: h.a.r, c: h.a.c === 0 ? 2 : h.a.c - 2 };
    expect(verifyRun({ level, seed, history: tampered, claimedSeconds: 30, wallSeconds: wall, times: level.times })).toEqual({ ok: false, reason: 'replay_mismatch' });
  });

  it('rejects swaps that make no match and moves after the final whistle', () => {
    const level = easyLevel();
    const seed = 5;
    const { history } = playLevel(level, seed);
    const extra: HistoryEntry[] = [...history, { ...(history[0] as Extract<HistoryEntry, { b: unknown }>) }];
    expect(verifyRun({ level, seed, history: extra, claimedSeconds: 30, wallSeconds: wall, times: level.times }).ok).toBe(false);

    // The same moves rarely fit another board.
    const elsewhere = [2, 3, 4, 6, 7].map((other) => verifyRun({ level, seed: other, history, claimedSeconds: 30, wallSeconds: wall, times: level.times }));
    expect(elsewhere.some((v) => !v.ok)).toBe(true);
  });

  it('rejects booster counts the game never gives', () => {
    const level = easyLevel();
    const history: HistoryEntry[] = [{ type: 'extraMoves', count: 500 }];
    expect(verifyRun({ level, seed: 1, history, claimedSeconds: 1, wallSeconds: wall, times: level.times }).ok).toBe(false);
  });

  it('a run with moves left and goals not done counts as lost with 0 points', () => {
    const level = DEFAULT_LEVELS[0];
    const { history } = playLevel(level, 3, 2);
    const verdict = verifyRun({ level, seed: 3, history, claimedSeconds: 10, wallSeconds: wall, times: level.times });
    expect(verdict).toMatchObject({ ok: true, won: false });
    if (verdict.ok) expect(verdict.score).toMatchObject({ total: 0, stars: 0 });
  });

  it('measures an unbelievable clock by the wall clock instead', () => {
    const level = easyLevel();
    const { history } = playLevel(level, 11);
    const swaps = countSwaps(history);
    const tooFast = verifyRun({ level, seed: 11, history, claimedSeconds: 0.05 * swaps, wallSeconds: 95, times: level.times });
    expect(tooFast).toMatchObject({ ok: true, seconds: 95 });
    if (tooFast.ok) expect(tooFast.score.speed).toEqual([]);
  });
});

describe('plausible seconds', () => {
  it('keeps a believable clock (rounded to ms)', () => {
    expect(plausibleSeconds(30.12345, 10, 60)).toBe(30.123);
    expect(plausibleSeconds(2, 10, 60)).toBe(2);
    expect(plausibleSeconds(70, 10, 60)).toBe(70);
  });

  it('uses the wall clock when the claim is too fast or longer than the run', () => {
    expect(plausibleSeconds(1.9, 10, 60)).toBe(60);
    expect(plausibleSeconds(70.5, 10, 60)).toBe(60);
    expect(plausibleSeconds(Number.NaN, 0, 12.3456)).toBe(12.346);
    expect(plausibleSeconds(5, 0, -3)).toBe(5);
  });

  it('counts swaps and substitutions, not other boosters', () => {
    expect(
      countSwaps([
        { type: 'swap', a: { r: 0, c: 0 }, b: { r: 0, c: 1 } },
        { type: 'force', a: { r: 0, c: 0 }, b: { r: 1, c: 0 } },
        { type: 'smash', a: { r: 2, c: 2 } },
        { type: 'extraMoves', count: 5 },
      ]),
    ).toBe(2);
  });
});

describe('bests and season windows', () => {
  it('keeps the best score, the most stars and the fastest win', () => {
    expect(mergeBest(null, { total: 5000, stars: 1, seconds: 50 })).toEqual({ best: { bestScore: 5000, stars: 1, bestSeconds: 50 }, newBest: true });
    const prev = { bestScore: 9000, stars: 2, bestSeconds: 40 };
    expect(mergeBest(prev, { total: 7000, stars: 3, seconds: 35 })).toEqual({ best: { bestScore: 9000, stars: 3, bestSeconds: 35 }, newBest: false });
    expect(mergeBest(prev, { total: 9000, stars: 2, seconds: 45 })).toEqual({ best: prev, newBest: false });
    expect(mergeBest(prev, { total: 9500, stars: 2, seconds: 60 })).toEqual({ best: { bestScore: 9500, stars: 2, bestSeconds: 40 }, newBest: true });
    expect(mergeBest({ ...prev, bestSeconds: null }, { total: 1, stars: 1, seconds: 60 }).best.bestSeconds).toBe(60);
  });

  it('treats missing dates as no limit, with an exclusive end', () => {
    const d = (s: string) => new Date(s);
    expect(inWindow(d('2026-06-01'), null, null)).toBe(true);
    expect(inWindow(d('2026-06-01'), d('2026-05-01'), null)).toBe(true);
    expect(inWindow(d('2026-04-30'), d('2026-05-01'), null)).toBe(false);
    expect(inWindow(d('2026-05-01'), d('2026-05-01'), d('2026-06-01'))).toBe(true);
    expect(inWindow(d('2026-06-01'), d('2026-05-01'), d('2026-06-01'))).toBe(false);
    expect(inWindow(d('2026-05-31T23:59:59Z'), null, d('2026-06-01T00:00:00Z'))).toBe(true);
  });
});
