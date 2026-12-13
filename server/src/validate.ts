/**
 * Input checks for request bodies. Each parser returns a clean copy with only the known fields, or throws
 * a 400 `invalid` error whose message says what is wrong.
 */
import { DIFFICULTIES } from '@game/content/board';
import { BEARDS, EYES, HAIR_STYLES, KIT_PATTERNS, MAX_REPORTED_COINS, MOUTHS, POSITIONS, SKIES } from '@game/content/types';
import type { PlayerFace, SignupGame, Venue, WalletReport } from '@game/content/types';
import type { BoardDef, BoardItem, Difficulty, Goal, HistoryEntry, LevelDef, ObstacleType, Pos, SpeedTimes } from '@game/core/types';
import { MAX_GIFT_COINS } from './admin-api';
import { normalizePhone } from './contact';
import { invalid, notFound } from './errors';

export type Obj = Record<string, unknown>;

export function obj(v: unknown, label = 'The request body'): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw invalid(`${label} must be a JSON object.`);
  return v as Obj;
}

export function str(v: unknown, label: string, opts: { min?: number; max?: number; pattern?: RegExp; hint?: string; trim?: boolean } = {}): string {
  if (typeof v !== 'string') throw invalid(`${label} must be text.`);
  const s = opts.trim === false ? v : v.trim();
  const len = [...s].length;
  const min = opts.min ?? 0;
  const max = opts.max ?? 200;
  if (len < min) throw invalid(min === 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`);
  if (len > max) throw invalid(`${label} must be at most ${max} characters.`);
  if (opts.pattern && !opts.pattern.test(s)) throw invalid(opts.hint ?? `${label} has characters that aren't allowed.`);
  return s;
}

export function int(v: unknown, label: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw invalid(`${label} must be a whole number.`);
  if (v < min || v > max) throw invalid(`${label} must be from ${min} to ${max}.`);
  return v;
}

export function num(v: unknown, label: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw invalid(`${label} must be a number.`);
  if (v < min || v > max) throw invalid(`${label} must be from ${min} to ${max}.`);
  return v;
}

export function bool(v: unknown, label: string): boolean {
  if (typeof v !== 'boolean') throw invalid(`${label} must be true or false.`);
  return v;
}

export function oneOf<T extends string>(v: unknown, label: string, values: readonly T[]): T {
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw invalid(`${label} must be one of: ${values.join(', ')}.`);
  return v as T;
}

/** A #rrggbb colour (#rgb is expanded), lower case. */
export function color(v: unknown, label: string): string {
  if (typeof v !== 'string') throw invalid(`${label} must be a colour like #1f8a3e.`);
  let s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + [...s.slice(1)].map((ch) => ch + ch).join('');
  if (!/^#[0-9a-f]{6}$/.test(s)) throw invalid(`${label} must be a colour like #1f8a3e.`);
  return s;
}

/** An uploaded image (/uploads/...) or an http(s) URL; null or '' clears it. */
export function imageUrl(v: unknown, label: string): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > 255) throw invalid(`${label} must be an image URL.`);
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(v) || /^https?:\/\/[^\s"'<>]+$/i.test(v)) return v;
  throw invalid(`${label} must be an uploaded image (/uploads/...) or an http(s) URL.`);
}

/** An ISO 8601 date-time; null or '' means no date. */
export function isoDate(v: unknown, label: string): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string') throw invalid(`${label} must be a date.`);
  const d = new Date(v);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 9999) throw invalid(`${label} must be a valid date.`);
  return d;
}

export function idList(v: unknown, label: string, max = 500): number[] {
  if (!Array.isArray(v)) throw invalid(`${label} must be a list of ids.`);
  if (v.length > max) throw invalid(`${label} has too many entries.`);
  return v.map((x, i) => int(x, `${label} entry ${i + 1}`, 1, 2 ** 31 - 1));
}

/** The same ids in any order, each once. */
export function isPermutation(ids: readonly number[], of: readonly number[]): boolean {
  if (ids.length !== of.length || new Set(ids).size !== ids.length) return false;
  const set = new Set(of);
  return ids.every((id) => set.has(id));
}

/** A route parameter id, or 404. */
export function routeId(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{1,10}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= 2 ** 32 - 1 ? n : null;
}

/** The `id` route parameter, or a 404 naming what wasn't found. */
export function idOf(params: Record<string, string | undefined>, what: string, key = 'id'): number {
  const id = routeId(params[key]);
  if (!id) throw notFound(what);
  return id;
}

// ---------------------------------------------------------------- public API

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

/** `teamId` is optional: accounts made in Road Atlas pick a club later, in Matchday. */
/** A new account's username (unique, ignoring case; the database checks that). */
export const parseUsername = (v: unknown): string => str(v, 'Username', { pattern: USERNAME_RE, hint: 'Usernames are 3 to 20 letters, digits or underscores.' });

/** An admin signing in. */
export function parseLogin(body: unknown): { username: string; password: string } {
  const b = obj(body);
  return { username: str(b.username, 'Username', { min: 1, max: 40 }), password: str(b.password, 'Password', { min: 1, max: 200, trim: false }) };
}

/**
 * A player signing in with a password: their username, or the email address of an account made with one (sign-up
 * asked for an email address on 2026-12-09 and 10). Games from before email sign-in send `username`.
 */
export function parseSignIn(body: unknown): { login: string; password: string } {
  const b = obj(body);
  return {
    login: str(b.login ?? b.username, 'Username', { min: 1, max: 190 }),
    password: str(b.password, 'Password', { min: 1, max: 200, trim: false }),
  };
}

/** The shortest password an account may have. */
export const PASSWORD_MIN = 8;

/** A password a player (or an admin, for a player) picks. */
export const parseNewPassword = (v: unknown): string => str(v, 'Password', { min: PASSWORD_MIN, max: 200, trim: false });

/**
 * A mobile number a player gives, as +98912... (or another country's +...). Optional unless `required`: nothing, or an
 * empty box, is null. Nothing checks yet that the number is theirs.
 */
export function parsePhone(v: unknown, required = false): string | null {
  if (!required && (v === undefined || v === null || (typeof v === 'string' && v.trim() === ''))) return null;
  const phone = normalizePhone(v);
  if (!phone) throw invalid('Enter a valid mobile number, like 0912 345 6789.');
  return phone;
}

/**
 * The game an account is being made in: the one the request names (`game`), else the game's page it was sent from
 * (this server serves both games, so browsers send it as the referrer), else null.
 */
export function signupGame(body: Record<string, unknown>, referer: string | undefined): SignupGame | null {
  if (body.game === 'tarkib' || body.game === 'jaddeh') return body.game;
  const path = /^https?:\/\/[^/]+(\/[^?#]*)/.exec(referer ?? '')?.[1] ?? '';
  if (/^\/tarkib(\/|$)/.test(path)) return 'tarkib';
  if (/^\/(jaddeh|race)(\/|$)/.test(path)) return 'jaddeh';
  return null;
}

/** A new account (POST /api/auth/register): a username and a password, and a mobile number if the player gives one. */
export function parseRegister(body: unknown): { username: string; password: string; phone: string | null; teamId: number | null } {
  const b = obj(body);
  return {
    username: parseUsername(b.username),
    password: parseNewPassword(b.password),
    phone: parsePhone(b.phone),
    teamId: b.teamId === undefined || b.teamId === null ? null : int(b.teamId, 'Team', 1, 2 ** 31 - 1),
  };
}

function pos(v: unknown, label: string): Pos {
  const p = obj(v, label);
  return { r: int(p.r, `${label} row`, 0, 31), c: int(p.c, `${label} column`, 0, 31) };
}

/** A run's actions, as Match3.history records them. */
export function parseHistory(v: unknown, max = 3000): HistoryEntry[] {
  if (!Array.isArray(v)) throw invalid('history must be a list of actions.');
  if (v.length > max) throw invalid(`history has more than ${max} actions.`);
  return v.map((e, i): HistoryEntry => {
    const h = obj(e, `Action ${i + 1}`);
    switch (h.type) {
      case 'swap':
      case 'force':
        return { type: h.type, a: pos(h.a, `Action ${i + 1} a`), b: pos(h.b, `Action ${i + 1} b`) };
      case 'smash':
      case 'kick':
        return { type: h.type, a: pos(h.a, `Action ${i + 1} a`) };
      case 'extraMoves':
        return { type: 'extraMoves', count: int(h.count, `Action ${i + 1} count`, 0, 1000) };
      default:
        throw invalid(`Action ${i + 1} has an unknown type.`);
    }
  });
}

export function parseFinish(body: unknown): { history: HistoryEntry[]; seconds: number } {
  const b = obj(body);
  return { history: parseHistory(b.history), seconds: num(b.seconds, 'seconds', 0, 7 * 24 * 3600) };
}

/** What Tarkib's game says about its coins (POST /api/wallet). */
export function parseWalletReport(body: unknown): WalletReport {
  const b = obj(body);
  if (!Array.isArray(b.taken) || b.taken.length > 200) throw invalid('Taken must be a list of up to 200 gift ids.');
  return { coins: int(b.coins, 'Coins', 0, MAX_REPORTED_COINS), taken: [...new Set(b.taken.map((id) => int(id, 'A gift id', 1, Number.MAX_SAFE_INTEGER)))] };
}

// ---------------------------------------------------------------- admin content

export interface StadiumInput {
  name: string;
  city: string;
  capacity: number;
  sky: (typeof SKIES)[number];
  seats: string;
  accent: string;
  grass: string;
  image: string | null;
}

export function parseStadium(body: unknown): StadiumInput {
  const b = obj(body);
  return {
    name: str(b.name, 'Name', { min: 1, max: 80 }),
    city: str(b.city ?? '', 'City', { max: 80 }),
    capacity: int(b.capacity, 'Capacity', 0, 500_000),
    sky: oneOf(b.sky, 'Sky', SKIES),
    seats: color(b.seats, 'Seat colour'),
    accent: color(b.accent, 'Accent colour'),
    grass: color(b.grass, 'Grass colour'),
    image: imageUrl(b.image, 'Photo'),
  };
}

export interface TeamInput {
  name: string;
  short: string;
  slug: string;
  primary: string;
  secondary: string;
  trim: string;
  pattern: (typeof KIT_PATTERNS)[number];
  stadiumId: number;
  badge: string | null;
}

export function parseTeam(body: unknown): TeamInput {
  const b = obj(body);
  return {
    name: str(b.name, 'Name', { min: 1, max: 80 }),
    short: str(b.short, 'Short name', { min: 1, max: 3, pattern: /^\S+$/u, hint: 'The short name is 1 to 3 letters, without spaces.' }),
    slug: str(b.slug, 'Slug', { pattern: /^[a-z0-9][a-z0-9-]{0,39}$/, hint: 'The slug is 1 to 40 lower-case letters, digits or dashes.' }),
    primary: color(b.primary, 'Primary colour'),
    secondary: color(b.secondary, 'Secondary colour'),
    trim: color(b.trim, 'Trim colour'),
    pattern: oneOf(b.pattern, 'Pattern', KIT_PATTERNS),
    stadiumId: int(b.stadiumId, 'Home stadium', 1, 2 ** 31 - 1),
    badge: imageUrl(b.badge, 'Crest'),
  };
}

export function parseFace(v: unknown): PlayerFace {
  const f = obj(v, 'Face');
  return {
    skin: color(f.skin, 'Skin colour'),
    hair: oneOf(f.hair, 'Hair style', HAIR_STYLES),
    hairColor: color(f.hairColor, 'Hair colour'),
    beard: oneOf(f.beard, 'Beard', BEARDS),
    mouth: oneOf(f.mouth, 'Mouth', MOUTHS),
    eyes: oneOf(f.eyes, 'Eyes', EYES),
    headband: bool(f.headband, 'Headband'),
    brow: Math.round(num(f.brow, 'Brow', -1, 1) * 100) / 100,
  };
}

export interface PlayerInput {
  name: string;
  number: number;
  position: (typeof POSITIONS)[number];
  face: PlayerFace;
  photo: string | null;
}

export function parsePlayer(body: unknown): PlayerInput {
  const b = obj(body);
  return {
    name: str(b.name, 'Name', { min: 1, max: 80 }),
    number: int(b.number, 'Shirt number', 0, 99),
    position: oneOf(b.position, 'Position', POSITIONS),
    face: parseFace(b.face),
    photo: imageUrl(b.photo, 'Photo'),
  };
}

export interface SeasonInput {
  name: string;
  venue: Venue;
  stadiums: number[];
  /** Null when not sent: a new season then gets the next unused green, an edited one keeps its own. */
  pitch: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

export function parseSeason(body: unknown): SeasonInput {
  const b = obj(body);
  const venue = oneOf<Venue>(b.venue, 'Venue', ['home', 'list']);
  const startsAt = isoDate(b.startsAt, 'Start date');
  const endsAt = isoDate(b.endsAt, 'End date');
  if (startsAt && endsAt && endsAt <= startsAt) throw invalid('The end date must be after the start date.');
  const pitch = b.pitch === undefined || b.pitch === null || b.pitch === '' ? null : color(b.pitch, 'Pitch colour');
  return { name: str(b.name, 'Name', { min: 1, max: 80 }), venue, stadiums: idList(b.stadiums ?? [], 'Stadiums', 50), pitch, startsAt, endsAt };
}

const GOAL_TYPES = ['collect', 'balls', 'score', 'ice', 'frozen', 'stone', 'bus'] as const;
const ITEM_TYPES: readonly ObstacleType[] = ['ice', 'frozen', 'stone', 'bus'];

function parseGoal(v: unknown, i: number): Goal {
  const g = obj(v, `Goal ${i + 1}`);
  const type = oneOf(g.type, `Goal ${i + 1} type`, GOAL_TYPES);
  if (type === 'collect') return { type, color: int(g.color, `Goal ${i + 1} player type`, 0, 9), count: int(g.count, `Goal ${i + 1} count`, 0, 9999) };
  if (type === 'score') return { type, target: int(g.target, `Goal ${i + 1} target`, 0, 1_000_000_000) };
  return { type, count: int(g.count, `Goal ${i + 1} count`, 0, 9999) };
}

function parseBoard(v: unknown, rows: number, cols: number): BoardDef {
  const b = obj(v, 'Board');
  if (!Array.isArray(b.shape) || b.shape.length > 16) throw invalid('The board shape must be a list of rows.');
  const shape = b.shape.map((row, r) => str(row, `Board row ${r + 1}`, { max: 16, trim: false, pattern: /^[#.]*$/, hint: `Board row ${r + 1} may only use '#' and '.'.` }));
  if (!Array.isArray(b.items ?? [])) throw invalid('Board items must be a list.');
  const list = (b.items ?? []) as unknown[];
  if (list.length > 200) throw invalid('The board has too many items.');
  const items = list.map((x, i): BoardItem => {
    const it = obj(x, `Item ${i + 1}`);
    return {
      type: oneOf(it.type, `Item ${i + 1} type`, ITEM_TYPES),
      r: int(it.r, `Item ${i + 1} row`, 0, Math.max(rows, 16) - 1),
      c: int(it.c, `Item ${i + 1} column`, 0, Math.max(cols, 16) - 1),
      hp: int(it.hp, `Item ${i + 1} strength`, 0, 99),
    };
  });
  return { shape, items };
}

function parseTimes(v: unknown): SpeedTimes {
  const t = obj(v, 'Times');
  return {
    average: num(t.average, 'Average time', 0, 86400),
    top10: num(t.top10, 'Top 10% time', 0, 86400),
    record: num(t.record, 'Record time', 0, 86400),
  };
}

/**
 * A level definition (without its id), checked for shape only: wrong types are refused, but a draft may
 * still break the level rules (checkLevel reports those).
 */
export function parseLevelDef(v: unknown): Omit<LevelDef, 'id'> {
  const l = obj(v, 'The level');
  const rows = int(l.rows, 'Rows', 3, 16);
  const cols = int(l.cols, 'Columns', 3, 16);
  if (!Array.isArray(l.goals) || l.goals.length > 8) throw invalid('Goals must be a list of at most 8.');
  if (!Array.isArray(l.stars) || l.stars.length !== 3) throw invalid('Stars must be 3 scores.');
  const def: Omit<LevelDef, 'id'> = {
    name: str(l.name ?? '', 'Name', { max: 60 }),
    rows,
    cols,
    colors: int(l.colors, 'Player types', 1, 9),
    moves: int(l.moves, 'Moves', 0, 999),
    times: parseTimes(l.times),
    goals: l.goals.map(parseGoal),
    stars: l.stars.map((s, i) => int(s, `Star ${i + 1} score`, 0, 1_000_000_000)) as [number, number, number],
  };
  if (l.ballsOnBoard !== undefined && l.ballsOnBoard !== null) def.ballsOnBoard = int(l.ballsOnBoard, 'Footballs on the board', 0, 20);
  const intro = l.intro === undefined || l.intro === null ? '' : str(l.intro, 'Intro', { max: 200 });
  if (intro) def.intro = intro;
  if (l.difficulty !== undefined && l.difficulty !== null && l.difficulty !== '') def.difficulty = oneOf<Difficulty>(l.difficulty, 'Difficulty', DIFFICULTIES);
  if (l.board !== undefined && l.board !== null) def.board = parseBoard(l.board, rows, cols);
  return def;
}

export function parseAdminCreate(body: unknown): { username: string; password: string } {
  const b = obj(body);
  return {
    username: str(b.username, 'Username', { pattern: /^[A-Za-z0-9_.-]{3,40}$/, hint: 'Admin usernames are 3 to 40 letters, digits, dots, dashes or underscores.' }),
    password: str(b.password, 'Password', { min: 8, max: 200, trim: false }),
  };
}

/** Coins an admin gives a player in one game (POST /api/admin/users/:id/coins). */
export function parseCoinGift(body: unknown): { game: SignupGame; coins: number; note: string | null } {
  const b = obj(body);
  if (b.game !== 'tarkib' && b.game !== 'jaddeh') throw invalid('Pick the game: tarkib or jaddeh.');
  const coins = int(b.coins, 'Coins', 1, MAX_GIFT_COINS);
  const note = b.note === undefined || b.note === null ? '' : str(b.note, 'The note', { max: 200 });
  return { game: b.game, coins, note: note || null };
}
