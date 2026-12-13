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
// GET  /api/auth/options                   -> AuthOptions      (the ways to sign in this server offers)
// POST /api/auth/register  RegisterRequest -> AuthResponse     (a new account with a username and a password: 201;
//                                                              409 username_taken, 400 invalid)
// POST /api/auth/login     LoginRequest    -> AuthResponse     (username and password; 401 bad_credentials)
// POST /api/auth/forgot    ForgotPasswordRequest -> { ok: true } (a forgotten password: an admin sends a new one; 201;
//                                                              404 no_account, 403 banned, 429 rate_limited)
// POST /api/auth/code      CodeRequest     -> CodeSent         (texts a one-time code; 429 rate_limited; 403 sms_off
//                                                              while SMS_SIGN_IN is off, as for /verify)
// POST /api/auth/verify    VerifyRequest   -> AuthResponse     (signs in, or signs up with `username`: 201; 401 bad_code /
//                                                              code_expired, 409 username_required / username_taken)
// POST /api/auth/google    GoogleSignIn    -> AuthResponse     (signs in with Google, or signs up: 201; 409 username_required:
//                                                              GoogleUsernameRequired, 409 username_taken / email_taken,
//                                                              401 google_rejected / google_expired, 403 google_unverified /
//                                                              banned, 400 invalid, 429 rate_limited, 502 google_unreachable,
//                                                              503 google_unavailable)
// POST /api/auth/logout                    -> { ok: true }
// GET  /api/account                        -> AccountSettings  (the player's own mobile number and password)
// PUT  /api/account/phone  PhoneUpdate     -> AccountSettings  (adds, changes or removes the number)
// PUT  /api/account/password PasswordChange -> AccountSettings (403 bad_credentials: the current one is wrong; signs
//                                                              the account out everywhere else)
// GET  /api/me                             -> MeResponse
// PUT  /api/me             { teamId }      -> { user: UserInfo }
// POST /api/runs           RunStartRequest -> RunStartResponse
// POST /api/runs/:id/finish RunFinishRequest -> RunFinishResponse (422 replay_mismatch; a win's coins go into the account)
// POST /api/coins          CoinsSync       -> CoinsResponse    (the account's coins: the game's changes, gifts it showed)
// GET  /api/seasons/:id/leaderboard?kind=players|teams&limit=50 -> LeaderboardResponse
//
// Signed-in requests send `Authorization: Bearer <token>`. Errors are JSON ApiError with a 4xx/5xx status.

export interface ApiError {
  error: string;
  message: string;
}

/** Signing in with a password. Games from before email sign-in send `username` instead of `login`. */
export interface LoginRequest {
  /** The account's username (an account made with an email address on 2026-12-09 or 10 may use that). */
  login: string;
  password: string;
}

/** The games accounts are made in (the admin panel shows where each player signed up). */
export type SignupGame = 'tarkib' | 'jaddeh';

/** A new account. Only the username has to be unique. */
export interface RegisterRequest {
  /** 3 to 20 English letters, digits or underscores: shown on the tables. */
  username: string;
  /** 8 characters at least. */
  password: string;
  /**
   * A mobile number, if the player gives one, for getting back into the account once the server can send texts.
   * Nothing checks it yet, and another account may have the same one.
   */
  phone?: string | null;
  teamId?: number | null;
  /** The game the account is made in (without it, the server goes by the page the request came from). */
  game?: SignupGame;
}

/**
 * A forgotten password. Until the server can send texts, an admin sets a new password in the admin panel and sends it
 * to `phone` by hand; the player then signs in with it and picks their own (AuthResponse.passwordReset).
 */
export interface ForgotPasswordRequest {
  username: string;
  /** Where to send the new password: Iranian mobile numbers the local way (0912...), others with + and the country. */
  phone: string;
}

/** The signed-in player's account settings (GET /api/account). */
export interface AccountSettings {
  /** Their mobile number as the server keeps it (+98912...), or null. */
  phone: string | null;
  /** Whether a texted code proved the number. Numbers players type in aren't checked yet. */
  phoneVerified: boolean;
  /** False for an account made with a texted code or Google: it sets a password without a current one. */
  hasPassword: boolean;
  /** An admin set the password (after a forgotten-password request): the player should pick their own. */
  passwordReset: boolean;
}

/** PUT /api/account/phone: null or '' removes the number. */
export interface PhoneUpdate {
  phone: string | null;
}

/** PUT /api/account/password. */
export interface PasswordChange {
  /** Needed when the account has a password. */
  currentPassword?: string;
  /** 8 characters at least. */
  newPassword: string;
}

/** Which ways to sign in the server offers (GET /api/auth/options). Username and password are always there. */
export interface AuthOptions {
  /** The OAuth client id for "Continue with Google" (Google Identity Services), or null while it isn't set up. */
  googleClientId: string | null;
  /** Whether codes by text message are on (SMS_SIGN_IN on the server). */
  sms: boolean;
}

/** Signing up and in without a password: a code texted to an Iranian mobile number. */
export type CodeChannel = 'sms';

export interface CodeRequest {
  channel: CodeChannel;
  /** An Iranian mobile number (09121234567, +989121234567; Persian digits are fine). */
  to: string;
}

export interface CodeSent {
  /** The number as the server keeps it (+98912...). */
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
  /** For a new account: the game it's made in (as RegisterRequest's). */
  game?: SignupGame;
}

/**
 * Signing in with Google: first the `code` from Google's sign-in popup (Google Identity Services' code client,
 * which the server exchanges with Google). A Google account with no account here yet gets 409
 * username_required with a ticket; the player then picks a username and sends `{ ticket, username }`.
 */
export type GoogleSignIn = ({ code: string } | { ticket: string; username: string }) & { game?: SignupGame };

/** The 409 username_required answer to a new Google account. */
export interface GoogleUsernameRequired extends ApiError {
  error: 'username_required';
  /** Sent back with the username, within 10 minutes (a taken name can be changed and sent again). */
  ticket: string;
  /** The Google account's email address, to show the player. */
  email: string;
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
  /** Signed in with a password an admin set (POST /api/auth/login): the game asks the player to pick their own. */
  passwordReset?: boolean;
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

/** Coins an admin gave the player, already in their account; the game says so on screen once. */
export interface CoinGift {
  id: number;
  coins: number;
}

/**
 * A change to a signed-in player's coins made in the game (content/coins.ts has the rules), with an id the game makes so
 * the server counts it once however often it is sent: coins spent on boosters (a negative delta, `ref` the offer), coins
 * the device had before they followed the account (moved in once; a guest's when they sign in), and a win whose result
 * didn't reach the server (`ref` run:<id> or level:<id>).
 */
export interface CoinOp {
  id: string;
  kind: 'spend' | 'import' | 'win';
  delta: number;
  ref?: string;
}

/** POST /api/coins (signed in): the game's changes not confirmed yet, and the gifts it has shown since it last asked. */
export interface CoinsSync {
  ops: CoinOp[];
  seen: number[];
}

/** An account's coins, and a number that goes up with every change, so the game can tell a newer balance from an older one. */
export interface CoinBalance {
  coins: number;
  revision: number;
}

export interface CoinsResponse extends CoinBalance {
  /** The ids of the ops sent: the server has them all now (an op it can't take counts as done too, and changes nothing). */
  done: string[];
  /** Gifts from admins the game hasn't shown yet (already in `coins`). */
  gifts: CoinGift[];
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
  /** A win's coins, which the server adds to the account itself, and the account's coins after them; null when lost. */
  coins: (CoinBalance & { earned: number }) | null;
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
