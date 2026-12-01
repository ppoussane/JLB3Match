import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { HttpError } from '../src/errors';
import { definitionOf } from '../src/model';
import {
  color,
  imageUrl,
  isPermutation,
  parseFinish,
  parseHistory,
  parseLevelDef,
  parseLogin,
  parsePlayer,
  parseRegister,
  parseSeason,
  parseStadium,
  parseTeam,
  routeId,
} from '../src/validate';

/** The 400 message a parser throws. */
function rejects(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError);
    expect((e as HttpError).status).toBe(400);
    expect((e as HttpError).code).toBe('invalid');
    return (e as HttpError).message;
  }
  throw new Error('expected the input to be rejected');
}

const level = DEFAULT_CONTENT.seasons[0].levels[0];
const team = DEFAULT_CONTENT.teams[0];

describe('register and login', () => {
  it('accepts a good registration and trims the username', () => {
    expect(parseRegister({ username: ' Kim_99 ', password: 'secret1', teamId: 3 })).toEqual({ username: 'Kim_99', password: 'secret1', teamId: 3 });
  });

  it('rejects bad usernames, short passwords and missing teams', () => {
    expect(rejects(() => parseRegister({ username: 'ab', password: 'secret1', teamId: 1 }))).toMatch(/3 to 20/);
    expect(rejects(() => parseRegister({ username: 'a'.repeat(21), password: 'secret1', teamId: 1 }))).toMatch(/3 to 20/);
    expect(rejects(() => parseRegister({ username: 'kim smith', password: 'secret1', teamId: 1 }))).toMatch(/letters, digits or underscores/);
    expect(rejects(() => parseRegister({ username: 'kimé', password: 'secret1', teamId: 1 }))).toMatch(/letters/);
    expect(rejects(() => parseRegister({ username: 'kim', password: '12345', teamId: 1 }))).toMatch(/at least 6/);
    // No club: accounts made in Road Atlas pick one later.
    expect(parseRegister({ username: 'kim', password: 'secret1' })).toEqual({ username: 'kim', password: 'secret1', teamId: null });
    expect(rejects(() => parseRegister({ username: 'kim', password: 'secret1', teamId: 0 }))).toMatch(/Team/);
    expect(rejects(() => parseRegister({ username: 'kim', password: 'secret1', teamId: '1' }))).toMatch(/whole number/);
    expect(rejects(() => parseRegister(null))).toMatch(/JSON object/);
    expect(rejects(() => parseRegister([1]))).toMatch(/JSON object/);
  });

  it('keeps passwords exactly as typed', () => {
    expect(parseLogin({ username: 'kim', password: '  spaced  ' }).password).toBe('  spaced  ');
    expect(rejects(() => parseLogin({ username: 'kim', password: '' }))).toMatch(/required/);
  });
});

describe('run history', () => {
  it('keeps only the known fields of each action', () => {
    const h = parseHistory([
      { type: 'swap', a: { r: 1, c: 2, x: 9 }, b: { r: 1, c: 3 }, extra: true },
      { type: 'force', a: { r: 0, c: 0 }, b: { r: 1, c: 0 } },
      { type: 'smash', a: { r: 4, c: 4 } },
      { type: 'extraMoves', count: 5 },
    ]);
    expect(h).toEqual([
      { type: 'swap', a: { r: 1, c: 2 }, b: { r: 1, c: 3 } },
      { type: 'force', a: { r: 0, c: 0 }, b: { r: 1, c: 0 } },
      { type: 'smash', a: { r: 4, c: 4 } },
      { type: 'extraMoves', count: 5 },
    ]);
  });

  it('rejects malformed actions', () => {
    rejects(() => parseHistory('swap'));
    rejects(() => parseHistory([{ type: 'teleport' }]));
    rejects(() => parseHistory([{ type: 'swap', a: { r: 1, c: 2 } }]));
    rejects(() => parseHistory([{ type: 'swap', a: { r: -1, c: 2 }, b: { r: 0, c: 2 } }]));
    rejects(() => parseHistory([{ type: 'swap', a: { r: 1.5, c: 2 }, b: { r: 0, c: 2 } }]));
    rejects(() => parseHistory([{ type: 'smash', a: 'here' }]));
    rejects(() => parseHistory(Array.from({ length: 5000 }, () => ({ type: 'smash', a: { r: 0, c: 0 } }))));
  });

  it('checks the clock', () => {
    expect(parseFinish({ history: [], seconds: 12.5 })).toEqual({ history: [], seconds: 12.5 });
    rejects(() => parseFinish({ history: [], seconds: -1 }));
    rejects(() => parseFinish({ history: [], seconds: '10' }));
    rejects(() => parseFinish({ history: [] }));
  });
});

describe('level definitions', () => {
  it('accepts every built-in level unchanged', () => {
    for (const season of DEFAULT_CONTENT.seasons)
      for (const l of season.levels) {
        const def = definitionOf(l);
        expect(parseLevelDef(JSON.parse(JSON.stringify(def)))).toEqual(def);
      }
  });

  it('allows drafts that break the level rules, but not wrong types', () => {
    const def = { ...definitionOf(level), name: '', moves: 0, goals: [] };
    expect(parseLevelDef(def).name).toBe('');
    rejects(() => parseLevelDef({ ...def, moves: '20' }));
    rejects(() => parseLevelDef({ ...def, goals: 'none' }));
    rejects(() => parseLevelDef({ ...def, stars: [1, 2] }));
    rejects(() => parseLevelDef({ ...def, goals: [{ type: 'dance', count: 2 }] }));
    rejects(() => parseLevelDef({ ...def, board: { shape: ['#x#'], items: [] } }));
    rejects(() => parseLevelDef({ ...def, board: { shape: level.board!.shape, items: [{ type: 'lava', r: 0, c: 0, hp: 1 }] } }));
    rejects(() => parseLevelDef({ ...def, times: { average: 10, top10: 5 } }));
  });

  it('drops unknown fields and an empty intro', () => {
    const parsed = parseLevelDef({ ...definitionOf(level), intro: '  ', id: 99, secret: 'x' });
    expect(parsed).not.toHaveProperty('intro');
    expect(parsed).not.toHaveProperty('id');
    expect(parsed).not.toHaveProperty('secret');
  });
});

describe('admin content', () => {
  it('normalises colours', () => {
    expect(color('#ABC', 'c')).toBe('#aabbcc');
    expect(color(' #1F8A3E ', 'c')).toBe('#1f8a3e');
    rejects(() => color('green', 'c'));
    rejects(() => color('#12345', 'c'));
  });

  it('only allows uploaded or http(s) images', () => {
    expect(imageUrl('/uploads/ab12.png', 'p')).toBe('/uploads/ab12.png');
    expect(imageUrl('https://cdn.example.com/a.png', 'p')).toBe('https://cdn.example.com/a.png');
    expect(imageUrl('', 'p')).toBeNull();
    expect(imageUrl(null, 'p')).toBeNull();
    rejects(() => imageUrl('javascript:alert(1)', 'p'));
    rejects(() => imageUrl('/uploads/../secret', 'p'));
    rejects(() => imageUrl('https://x.com/a b.png', 'p'));
  });

  it('parses stadiums, teams and players', () => {
    const s = DEFAULT_CONTENT.stadiums[0];
    expect(parseStadium({ ...s, id: 5 })).toEqual({ name: s.name, city: s.city, capacity: s.capacity, sky: s.sky, seats: s.seats, accent: s.accent, grass: s.grass, image: null });
    rejects(() => parseStadium({ ...s, sky: 'noon' }));
    rejects(() => parseStadium({ ...s, capacity: -5 }));

    const t = parseTeam({ ...team, players: [] });
    expect(t).toMatchObject({ name: team.name, short: team.short, slug: team.slug, pattern: team.pattern, stadiumId: team.stadiumId, badge: null });
    rejects(() => parseTeam({ ...team, slug: 'Has Spaces' }));
    rejects(() => parseTeam({ ...team, short: 'ABCD' }));
    rejects(() => parseTeam({ ...team, pattern: 'dots' }));

    const p = team.players[0];
    expect(parsePlayer(p)).toEqual({ name: p.name, number: p.number, position: p.position, face: p.face, photo: null });
    rejects(() => parsePlayer({ ...p, number: 100 }));
    rejects(() => parsePlayer({ ...p, face: { ...p.face, hair: 'purple' } }));
    rejects(() => parsePlayer({ ...p, face: { ...p.face, brow: 2 } }));
  });

  it('parses seasons and their dates', () => {
    const s = parseSeason({ name: 'Cup', venue: 'list', stadiums: [9, 10], startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00.000Z' });
    expect(s.startsAt?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(s.stadiums).toEqual([9, 10]);
    expect(parseSeason({ name: 'Home', venue: 'home', startsAt: null, endsAt: '' })).toMatchObject({ stadiums: [], startsAt: null, endsAt: null });
    expect(rejects(() => parseSeason({ name: 'Cup', venue: 'list', startsAt: '2027-01-02', endsAt: '2027-01-01' }))).toMatch(/after the start/);
    rejects(() => parseSeason({ name: 'Cup', venue: 'away' }));
    rejects(() => parseSeason({ name: 'Cup', venue: 'list', startsAt: 'soon' }));
    expect(parseSeason({ name: 'Cup', venue: 'home' }).pitch).toBeNull();
    expect(parseSeason({ name: 'Cup', venue: 'home', pitch: '#4A9537' }).pitch).toBe('#4a9537');
    expect(rejects(() => parseSeason({ name: 'Cup', venue: 'home', pitch: 'green' }))).toMatch(/Pitch colour/);
  });

  it('checks reorder lists and route ids', () => {
    expect(isPermutation([3, 1, 2], [1, 2, 3])).toBe(true);
    expect(isPermutation([1, 1, 2], [1, 2, 3])).toBe(false);
    expect(isPermutation([1, 2], [1, 2, 3])).toBe(false);
    expect(isPermutation([1, 2, 4], [1, 2, 3])).toBe(false);
    expect(routeId('12')).toBe(12);
    expect(routeId('0')).toBeNull();
    expect(routeId('1e3')).toBeNull();
    expect(routeId('order')).toBeNull();
  });
});
