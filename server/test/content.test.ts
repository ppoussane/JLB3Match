import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { ContentCache, MIN_SQUAD, buildContent } from '../src/content';
import { MIN_WINS, type LiveStat, currentTimes, liveTimes, percentileIndex, statFromSeconds } from '../src/livetimes';
import { definitionOf, stableStringify } from '../src/model';
import { rowsFrom } from './helpers';

describe('content built from the database', () => {
  it('round-trips the built-in content through the seed rows', () => {
    const { content } = buildContent(rowsFrom(DEFAULT_CONTENT));
    expect(content.teams).toEqual(DEFAULT_CONTENT.teams);
    expect(content.stadiums).toEqual(DEFAULT_CONTENT.stadiums);
    expect(content.seasons).toEqual(DEFAULT_CONTENT.seasons);
    expect(content.version).toMatch(/^[0-9a-f]{16}$/);
  });

  it('shows only teams with a full squad, players in order', () => {
    const rows = rowsFrom(DEFAULT_CONTENT);
    rows.players = rows.players.filter((p) => p.team_id !== 2 || p.sort_order < MIN_SQUAD - 1);
    const team3 = rows.players.filter((p) => p.team_id === 3);
    team3[0].sort_order = 99;
    const { content } = buildContent(rows);
    expect(content.teams.map((t) => t.id)).toEqual([1, 3, 4, 5, 6, 7, 8]);
    const t3 = content.teams.find((t) => t.id === 3)!;
    expect(t3.players.at(-1)!.id).toBe(team3[0].id);
  });

  it('sends only published seasons and levels, in order', () => {
    const rows = rowsFrom(DEFAULT_CONTENT);
    rows.levels.find((l) => l.id === 2)!.status = 'draft';
    rows.levels.find((l) => l.id === 1)!.sort_order = 50;
    rows.seasons[0].sort_order = 5;
    const { content, levels } = buildContent(rows);
    expect(content.seasons.map((s) => s.id)).toEqual([2, 3, 4, 1]);
    const ids = content.seasons[3].levels.map((l) => l.id);
    expect(ids).not.toContain(2);
    expect(ids.at(-1)).toBe(1);
    expect(levels.has(2)).toBe(false);
    expect(levels.get(1)).toMatchObject({ version: 1, seasonId: 1 });

    rows.seasons[1].status = 'draft';
    rows.seasons[2].status = 'draft';
    rows.seasons[3].status = 'draft';
    expect(buildContent(rows).content.seasons.map((s) => s.id)).toEqual([1]);
    // A published season with nothing published in it is left out.
    for (const l of rows.levels) if (l.season_id === 1) l.status = 'draft';
    expect(buildContent(rows).content.seasons).toEqual([]);
  });

  it('uses live times once a level has enough verified wins', () => {
    const rows = rowsFrom(DEFAULT_CONTENT);
    const own = DEFAULT_CONTENT.seasons[0].levels[0].times;
    const few: LiveStat = { levelId: 1, wins: MIN_WINS - 1, mean: 30, fastest: 7, p10: 12 };
    rows.stats = new Map([[1, few]]);
    const before = buildContent(rows);
    expect(before.content.seasons[0].levels[0].times).toEqual(own);
    rows.stats = new Map([[1, { ...few, wins: MIN_WINS }]]);
    const after = buildContent(rows);
    expect(after.content.seasons[0].levels[0].times).toEqual({ average: 30, top10: 12, record: 7 });
    expect(after.levels.get(1)!.times).toEqual({ average: 30, top10: 12, record: 7 });
    expect(after.content.version).not.toBe(before.content.version);
  });

  it('changes the version whenever the content changes', () => {
    const rows = rowsFrom(DEFAULT_CONTENT);
    const a = buildContent(rows).content.version;
    expect(buildContent(rowsFrom(DEFAULT_CONTENT)).content.version).toBe(a);
    rows.stadiums[0].name = 'New Den';
    expect(buildContent(rows).content.version).not.toBe(a);
  });
});

describe('live times', () => {
  it('uses the mean, the 10th percentile and the fastest win', () => {
    const seconds = Array.from({ length: 20 }, (_, i) => 10 + i * 2); // 10, 12, ..., 48
    const stat = statFromSeconds(1, seconds)!;
    expect(stat).toMatchObject({ wins: 20, fastest: 10, p10: 14, mean: 29 });
    expect(liveTimes(stat)).toEqual({ average: 29, top10: 14, record: 10 });
    expect(percentileIndex(20, 0.1)).toBe(2);
    expect(percentileIndex(9, 0.1)).toBe(0);
    expect(percentileIndex(1, 0.5)).toBe(0);
    expect(statFromSeconds(1, [])).toBeNull();
  });

  it('keeps record <= top 10% <= average even for odd data', () => {
    const t = liveTimes({ mean: 9.04, p10: 10, fastest: 10 });
    expect(t).toEqual({ average: 9, top10: 9, record: 9 });
    expect(t.record).toBeLessThanOrEqual(t.top10);
    expect(t.top10).toBeLessThanOrEqual(t.average);
  });

  it('falls back to the estimate below the threshold', () => {
    const own = { average: 60, top10: 20, record: 10 };
    expect(currentTimes(own, undefined)).toBe(own);
    expect(currentTimes(own, { levelId: 1, wins: 5, mean: 1, fastest: 1, p10: 1 })).toBe(own);
    expect(currentTimes(own, { levelId: 1, wins: 25, mean: 50.04, fastest: 9.5, p10: 18.26 })).toEqual({ average: 50, top10: 18.3, record: 9.5 });
  });
});

describe('content cache', () => {
  it('builds once for concurrent requests and again after a write', async () => {
    let loads = 0;
    const cache = new ContentCache(async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 5));
      return rowsFrom(DEFAULT_CONTENT);
    });
    const [a, b] = await Promise.all([cache.get(), cache.get()]);
    expect(loads).toBe(1);
    expect(a).toBe(b);
    await cache.get();
    expect(loads).toBe(1);
    cache.invalidate();
    await cache.get();
    expect(loads).toBe(2);
  });

  it('serves the old copy while refreshing a stale one', async () => {
    let now = 0;
    let loads = 0;
    const cache = new ContentCache(
      async () => {
        loads++;
        return rowsFrom(DEFAULT_CONTENT);
      },
      1000,
      () => undefined,
      () => now,
    );
    const first = await cache.get();
    now = 5000;
    expect(await cache.get()).toBe(first);
    await new Promise((r) => setTimeout(r, 0));
    expect(loads).toBe(2);
  });

  it('drops a rebuild that was overtaken by a write', async () => {
    let release!: () => void;
    let version = 'old';
    const cache = new ContentCache(async () => {
      const v = version;
      if (v === 'old') await new Promise<void>((r) => (release = r));
      const rows = rowsFrom(DEFAULT_CONTENT);
      rows.stadiums[0].name = v;
      return rows;
    });
    const stale = cache.get();
    await new Promise((r) => setTimeout(r, 0));
    version = 'new';
    cache.invalidate();
    const fresh = await cache.get();
    release();
    await stale;
    expect(fresh.content.stadiums[0].name).toBe('new');
    expect((await cache.get()).content.stadiums[0].name).toBe('new');
  });
});

describe('stable JSON', () => {
  it('ignores key order and undefined fields', () => {
    const def = definitionOf(DEFAULT_CONTENT.seasons[0].levels[3]);
    const shuffled = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(def))).reverse());
    expect(stableStringify(shuffled)).toBe(stableStringify(def));
    expect(stableStringify({ a: 1, b: undefined })).toBe(stableStringify({ a: 1 }));
    expect(stableStringify({ a: [1, { y: 2, x: 1 }] })).toBe('{"a":[1,{"x":1,"y":2}]}');
    expect(stableStringify({ ...def, moves: def.moves + 1 })).not.toBe(stableStringify(def));
  });
});
