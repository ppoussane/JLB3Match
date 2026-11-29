import { describe, expect, it } from 'vitest';
import { MAX_LIMIT, parseKind, parseLimit, rankFor, rankRows } from '../src/leaderboard';

describe('rank logic', () => {
  it('ranks by points with shared ranks for ties (1, 2, 2, 4)', () => {
    const rows = rankRows([
      { id: 1, points: 900 },
      { id: 2, points: 700 },
      { id: 3, points: 700 },
      { id: 4, points: 500 },
      { id: 5, points: 500 },
      { id: 6, points: 500 },
      { id: 7, points: 100 },
    ]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 2, 4, 4, 4, 7]);
  });

  it('sorts unsorted input and keeps the order of tied rows', () => {
    const rows = rankRows([
      { id: 'late', points: 10 },
      { id: 'top', points: 50 },
      { id: 'early', points: 10 },
    ]);
    expect(rows.map((r) => [r.id, r.rank])).toEqual([
      ['top', 1],
      ['late', 2],
      ['early', 2],
    ]);
  });

  it('agrees with "1 + the number of players with more points" for everyone', () => {
    const points = [5, 3, 9, 9, 1, 3, 3, 0, 12, 5];
    const ranked = rankRows(points.map((p, i) => ({ id: i, points: p })));
    for (const r of ranked) expect(r.rank).toBe(rankFor(points.filter((p) => p > r.points).length));
  });

  it('handles empty tables and a single player', () => {
    expect(rankRows([])).toEqual([]);
    expect(rankRows([{ points: 0 }])).toEqual([{ points: 0, rank: 1 }]);
    expect(rankFor(0)).toBe(1);
    expect(rankFor(41)).toBe(42);
  });

  it('reads the limit and kind query parameters', () => {
    expect(parseLimit(undefined)).toBe(50);
    expect(parseLimit('10')).toBe(10);
    expect(parseLimit('1000')).toBe(MAX_LIMIT);
    expect(parseLimit('0')).toBe(50);
    expect(parseLimit('-3')).toBe(50);
    expect(parseLimit(['5', '6'])).toBe(50);
    expect(parseKind(undefined)).toBe('players');
    expect(parseKind('teams')).toBe('teams');
    expect(parseKind('clubs')).toBeNull();
  });
});
