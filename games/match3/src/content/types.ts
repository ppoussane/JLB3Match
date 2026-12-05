/**
 * Game content (teams, players, stadiums, seasons and levels) and the game server's public API.
 * Shared by the game, the server and the admin panel, so all three agree on the shapes.
 */
import type { HistoryEntry, LevelDef, SpeedTimes } from '../core/types';

export type KitPattern = 'plain' | 'stripes' | 'hoops' | 'sash' | 'halves';
export type HairStyle = 'short' | 'buzz' | 'curly' | 'afro' | 'long' | 'mohawk' | 'spiky' | 'bald' | 'bun';
export type Beard = 'none' | 'stubble' | 'full' | 'goatee' | 'mustache';
export type Mouth = 'smile' | 'grin' | 'determined';
export type Eyes = 'open' | 'happy';
export type Position = 'GK' | 'DF' | 'MF' | 'FW';

export const KIT_PATTERNS: readonly KitPattern[] = ['plain', 'stripes', 'hoops', 'sash', 'halves'];
export const HAIR_STYLES: readonly HairStyle[] = ['short', 'buzz', 'curly', 'afro', 'long', 'mohawk', 'spiky', 'bald', 'bun'];
export const BEARDS: readonly Beard[] = ['none', 'stubble', 'full', 'goatee', 'mustache'];
export const MOUTHS: readonly Mouth[] = ['smile', 'grin', 'determined'];
export const EYES: readonly Eyes[] = ['open', 'happy'];
export const POSITIONS: readonly Position[] = ['GK', 'DF', 'MF', 'FW'];
/** Suggested skin and hair colours for the face editor (any #rrggbb colour works). */
export const SKIN_TONES: readonly string[] = ['#f7d7bd', '#eec09a', '#d9a273', '#b97b4b', '#8d5634', '#5e3721'];
export const HAIR_COLORS: readonly string[] = ['#1c130e', '#3b2416', '#6b4423', '#c99a45', '#a8432a', '#e9e1d3'];

/** How a cartoon player is drawn when there is no photo. */
export interface PlayerFace {
  skin: string;
  hair: HairStyle;
  hairColor: string;
  beard: Beard;
  mouth: Mouth;
  eyes: Eyes;
  headband: boolean;
  /** Eyebrow tilt, -1 (worried) to 1 (fierce). */
  brow: number;
}

export interface PlayerDef {
  id: number;
  name: string;
  /** Shirt number. */
  number: number;
  position: Position;
  face: PlayerFace;
  /**
   * URL of an uploaded picture, which replaces the drawn player. With a transparent background (PNG or WebP), or
   * a plain one, which is taken out, the player goes on the tile's colour, zoomed in on the head. Any other photo
   * (face near the top middle) is shown smaller, with the colour round it. See art/cutout.ts.
   */
  photo?: string | null;
}

/** The kit colours, used for shirts, crests and the crowd. */
export interface Kit {
  primary: string;
  secondary: string;
  trim: string;
  pattern: KitPattern;
}

export interface TeamDef extends Kit {
  id: number;
  /** Short stable code ('crimson'). Old saves stored this instead of the id. */
  slug: string;
  name: string;
  /** Two or three letters for the crest. */
  short: string;
  /** URL of an uploaded crest. When unset the game draws one from the kit. */
  badge?: string | null;
  /** The club's home stadium. Seasons with venue 'home' are played there. */
  stadiumId: number;
  /** The squad, in display order. A level uses 4 to 6 of them, chosen by the player before kick-off. */
  players: PlayerDef[];
}

export type Sky = 'night' | 'dusk' | 'day';
export const SKIES: readonly Sky[] = ['night', 'dusk', 'day'];

export interface StadiumDef {
  id: number;
  name: string;
  city: string;
  capacity: number;
  sky: Sky;
  /** Main seat colour. */
  seats: string;
  /** Second colour: seat patterns, the roof edge and advertising boards. */
  accent: string;
  /** Pitch colour; the mown stripes are drawn a little lighter and darker. */
  grass: string;
  /** URL of an uploaded photo, used as the background instead of the drawn stands. */
  image?: string | null;
}

/**
 * Where a season's levels are played:
 * - 'home': every level at the player's own club's home stadium (the first season).
 * - 'list': the levels go round `stadiums` in order: level 1 at stadiums[0], level 2 at stadiums[1], and so
 *   on, starting again from the first when the list runs out. One stadium means the whole season is there.
 */
export type Venue = 'home' | 'list';

/** Suggested pitch colours: a slightly different green for each season. The built-in seasons use them in order. */
export const PITCH_COLORS: readonly string[] = ['#2f9f4d', '#289562', '#4a9537', '#26783a', '#40a547', '#258367'];
/** The pitch colour when a season has none. */
export const DEFAULT_PITCH = PITCH_COLORS[0];

export interface SeasonDef {
  id: number;
  name: string;
  venue: Venue;
  /** The grass under the pieces in this season's levels, '#rrggbb'. The mown stripes are drawn a little darker. */
  pitch: string;
  /** Stadium ids in playing order, for venue 'list'. */
  stadiums: number[];
  /** Competition window as ISO 8601 dates. Only runs started inside it count for the season tables. Null: no limit. */
  startsAt: string | null;
  endsAt: string | null;
  /** Levels in playing order. Level ids are unique across all seasons. */
  levels: LevelDef[];
}

/** Everything the game shows. The server sends only published seasons, and only their published levels. */
export interface Content {
  /** Changes whenever the content changes, so the game can cache it. */
  version: string;
  teams: TeamDef[];
  stadiums: StadiumDef[];
  seasons: SeasonDef[];
}

export type Status = 'draft' | 'published';

// ------------------------------------------------------------------ public API (prefix /api)
//
// GET  /api/health                         -> { ok: true }
// GET  /api/content                        -> Content
// POST /api/auth/register  RegisterRequest -> AuthResponse     (409 username_taken, 400 invalid)
// POST /api/auth/login     LoginRequest    -> AuthResponse     (401 bad_credentials, 403 banned)
// POST /api/auth/code      CodeRequest     -> CodeSent         (sends a one-time code by email or SMS; 429 rate_limited)
// POST /api/auth/verify    VerifyRequest   -> AuthResponse     (signs in, or signs up with `username`: 201; 401 bad_code /
//                                                              code_expired, 409 username_required / username_taken)
// POST /api/auth/logout                    -> { ok: true }
// GET  /api/me                             -> MeResponse
// PUT  /api/me             { teamId }      -> { user: UserInfo }
// POST /api/runs           RunStartRequest -> RunStartResponse
// POST /api/runs/:id/finish RunFinishRequest -> RunFinishResponse (422 replay_mismatch)
// GET  /api/seasons/:id/leaderboard?kind=players|teams&limit=50 -> LeaderboardResponse
//
// Signed-in requests send `Authorization: Bearer <token>`. Errors are JSON ApiError with a 4xx/5xx status.

export interface ApiError {
  error: string;
  message: string;
}

export interface RegisterRequest {
  /** 3 to 20 letters, digits or underscores. Unique, ignoring case. */
  username: string;
  /** At least 6 characters. */
  password: string;
  /** The player's club. Optional: accounts made in another game of the series (Road Atlas) pick one later. */
  teamId?: number;
}

export interface LoginRequest {
  username: string;
  password: string;
}

/** Signing up and in without a password: a code sent to an email address or a phone (SMS). */
export type CodeChannel = 'email' | 'sms';

export interface CodeRequest {
  channel: CodeChannel;
  /** An email address, or an Iranian mobile number for SMS (09121234567, +989121234567; Persian digits are fine). */
  to: string;
}

export interface CodeSent {
  /** The address or number as the server keeps it (lower case; phones as +98912...). */
  to: string;
  /** Sent back with the code to verify it: only the device that asked for the code has it. */
  challenge: string;
  /** Seconds the code works for, and before another one can be sent. */
  expiresIn: number;
  resendIn: number;
}

export interface VerifyRequest {
  channel: CodeChannel;
  to: string;
  code: string;
  /** CodeSent's challenge for this code. */
  challenge: string;
  /** For a new account: answered with 409 username_required when it's missing (the code still works). */
  username?: string;
}

export interface UserInfo {
  id: number;
  username: string;
  /** null until the player picks a club (accounts made in Road Atlas start without one). */
  teamId: number | null;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: UserInfo;
}

export interface LevelProgress {
  levelId: number;
  bestScore: number;
  stars: number;
  /** Fastest win, in seconds. */
  bestSeconds: number | null;
}

export interface MeResponse {
  user: UserInfo;
  progress: LevelProgress[];
}

export interface RunStartRequest {
  levelId: number;
}

/** The server picks the board (seed) and the speed times, so every player is measured the same way. */
export interface RunStartResponse {
  runId: number;
  seed: number;
  times: SpeedTimes;
}

export interface RunFinishRequest {
  /** Every action, as Match3.history recorded it. */
  history: HistoryEntry[];
  /** The clock: seconds the player spent on their turns. */
  seconds: number;
}

/** The server replays the run from its seed and history, and these are its numbers. */
export interface RunFinishResponse {
  won: boolean;
  /** Verified total (match points, unused moves and speed rewards); 0 when lost. */
  total: number;
  stars: number;
  newBest: boolean;
  bestScore: number;
  /** The player's standing in the season competition after this run, or null when it isn't open. */
  season: { id: number; points: number; rank: number } | null;
}

export type LeaderboardKind = 'players' | 'teams';

export interface LeaderboardRow {
  rank: number;
  /** User id, or team id for team tables. */
  id: number;
  /** Username, or team name. */
  name: string;
  teamId: number;
  /** Season points: the sum of the best total on each of the season's levels (for teams, of all their fans). */
  points: number;
  /** Team tables: how many fans scored. */
  fans?: number;
}

export interface LeaderboardResponse {
  seasonId: number;
  kind: LeaderboardKind;
  rows: LeaderboardRow[];
  /** The signed-in player's own row (or their team's), even if it is outside `rows`. */
  me: LeaderboardRow | null;
}
