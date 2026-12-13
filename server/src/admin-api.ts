/**
 * Admin API (prefix /api/admin), shared with the admin panel. Types, and the limits on coin gifts.
 *
 * POST   /login {username, password}          -> AdminLoginResponse
 * GET    /me                                  -> { admin }
 * POST   /logout                              -> { ok }
 * PUT    /password {currentPassword, newPassword} -> { ok }
 * GET    /admins                              -> { admins }
 * POST   /admins {username, password}         -> { admin }
 * DELETE /admins/:id                          -> { ok }        (not yourself)
 * GET    /dashboard                           -> DashboardResponse
 * GET    /stadiums                            -> { stadiums: AdminStadium[] }
 * POST   /stadiums  StadiumInput              -> { stadium }
 * PUT    /stadiums/:id StadiumInput           -> { stadium }
 * DELETE /stadiums/:id                        -> { ok }        (409 stadium_in_use)
 * GET    /teams                               -> { teams: AdminTeam[] }
 * GET    /teams/:id                           -> { team }
 * POST   /teams  TeamInput                    -> { team }
 * PUT    /teams/:id TeamInput                 -> { team }
 * DELETE /teams/:id                           -> { ok }        (409 team_has_fans)
 * PUT    /teams/order {ids}                   -> { ok }
 * POST   /teams/:id/players PlayerInput       -> { player }
 * PUT    /teams/:id/players/order {ids}       -> { ok }
 * PUT    /players/:id PlayerInput             -> { player }
 * DELETE /players/:id                         -> { ok }
 * GET    /seasons                             -> { seasons: AdminSeason[] }
 * GET    /seasons/:id                         -> { season }
 * POST   /seasons SeasonInput                 -> { season }
 * PUT    /seasons/:id SeasonInput             -> { season }
 * POST   /seasons/:id/publish | /unpublish    -> { season }
 * PUT    /seasons/order {ids}                 -> { ok }
 * DELETE /seasons/:id[?force=1]               -> { ok }        (409 season_has_runs without force)
 * POST   /seasons/:id/levels {definition}     -> { level }
 * PUT    /seasons/:id/levels/order {ids}      -> { ok }
 * GET    /seasons/:id/leaderboard?kind&limit  -> LeaderboardResponse
 * GET    /levels/:id                          -> { level }
 * PUT    /levels/:id {definition}             -> { level }     (422 level_invalid when published)
 * POST   /levels/:id/publish | /unpublish     -> { level }     (422 level_invalid)
 * POST   /levels/:id/duplicate                -> { level }
 * DELETE /levels/:id[?force=1]                -> { ok }        (409 level_has_runs without force)
 * GET    /users?search=&offset=&limit=        -> UsersResponse
 * POST   /users/:id/ban | /unban              -> { user }
 * PUT    /users/:id/password {password}       -> { user }        (signs them out; closes their open password requests)
 * POST   /users/:id/coins CoinGiftRequest     -> { user }        (into their account at once; 400 past what the game holds)
 * DELETE /users/:id                           -> { ok }
 * GET    /password-requests                   -> PasswordRequestsResponse (forgotten passwords still open, newest first)
 * POST   /password-requests/:id/dismiss       -> { ok }          (closed without a new password)
 * POST   /uploads (raw image body)            -> { url }
 *
 * Road Atlas:
 * GET    /race/levels?status=&search=&offset=&limit= -> AdminRaceLevelsResponse   (players' levels, newest first)
 * PUT    /race/levels/:id {status}            -> { level: AdminRaceLevel }   (removed: gone for everyone)
 * GET    /race/purchases?store=&offset=&limit= -> AdminPurchasesResponse      (coins bought, newest first)
 */
import type { LeaderboardResponse, PlayerDef, SeasonDef, SignupGame, StadiumDef, Status, TeamDef } from '@game/content/types';
import type { LevelDef, SpeedTimes } from '@game/core/types';
import type { UserLevelSettings } from '@race/game/userLevels';
import type { CoinStore } from '@race/net/store';
import type { RaceLevelStatus } from '@race/net/types';

export type { LeaderboardResponse, SignupGame };

export interface AdminInfo {
  id: number;
  username: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AdminLoginResponse {
  token: string;
  admin: AdminInfo;
}

export interface LevelStats {
  levelId: number;
  seasonId: number;
  name: string;
  status: Status;
  /** Runs started (rejected ones excluded). */
  plays: number;
  wins: number;
  /** wins / plays, or null with no plays. */
  winRate: number | null;
}

export interface DashboardResponse {
  users: number;
  newUsers7d: number;
  /** Since midnight UTC. */
  runsToday: number;
  winsToday: number;
  levels: LevelStats[];
}

export interface AdminStadium extends StadiumDef {
  /** Teams whose home it is, and seasons that list it. */
  teams: number[];
  seasons: number[];
}

export interface AdminTeam extends TeamDef {
  sortOrder: number;
  /** Players whose current club it is. */
  fans: number;
}

export interface LevelCheck {
  errors: string[];
  warnings: string[];
}

export interface AdminLevel {
  id: number;
  seasonId: number;
  status: Status;
  sortOrder: number;
  version: number;
  /** The stored definition, with `id` set to the level id. */
  definition: LevelDef;
  check: LevelCheck;
  plays: number;
  wins: number;
  /** Real players' times on the current version (used by the game once wins >= minWins). */
  live: { wins: number; minWins: number; times: SpeedTimes } | null;
  updatedAt: string;
  /** Its season's pitch colour, on single-level responses (GET /levels/:id and the level writes). */
  pitch?: string;
}

export interface AdminSeason extends Omit<SeasonDef, 'levels'> {
  status: Status;
  sortOrder: number;
  levels: AdminLevel[];
}

export interface AdminUser {
  id: number;
  username: string;
  /** Accounts made on 2026-12-09 and 10 have an email address (nothing checked it), and Google accounts their Google one. */
  email: string | null;
  /** The mobile number the player gave, if any (for a new password when they forget theirs). */
  phone: string | null;
  /** Whether a texted code proved `phone`. Numbers players type in aren't checked yet. */
  phoneVerified: boolean;
  /** False for an account made with a texted code or Google, until an admin sets a password. */
  hasPassword: boolean;
  /** An admin set the password and the player hasn't picked their own since. */
  passwordReset: boolean;
  /** Tarkib's club. null: no club yet (an account made in Jaddeh that hasn't played Tarkib). */
  teamId: number | null;
  /** The game the account was made in (accounts from before 2026-12-11: the one they played first). */
  signupGame: SignupGame | null;
  banned: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  /** Tarkib's runs, and the ones won. */
  runs: number;
  wins: number;
  /**
   * Tarkib's coins, which follow the account since 2026-12-13, and when their game last synced them. Until it has (null),
   * coins it kept on the player's device before aren't in `coins` yet: it moves them in at its first sync.
   */
  tarkibCoins: { coins: number; syncedAt: string | null };
  /** Jaddeh: whether they have played it (a save or a run), their finished runs, the levels they made, and their coins. */
  jaddeh: { played: boolean; runs: number; levels: number; coins: number };
}

/** The most coins an admin can give at once (an account holds no more than MAX_JADDEH_COINS or MAX_TARKIB_COINS in all). */
export const MAX_GIFT_COINS = 100_000_000;
/** The most coins a Jaddeh account holds (the game's MAX_BANK). */
export const MAX_JADDEH_COINS = 100_000_000;
/** The most coins a Tarkib account holds. */
export { MAX_TARKIB_COINS } from '@game/content/coins';

/** POST /users/:id/coins: coins for a player in one game. */
export interface CoinGiftRequest {
  game: SignupGame;
  /** 1 to MAX_GIFT_COINS. */
  coins: number;
  /** Why, for the admins (kept with the gift; the player doesn't see it). */
  note?: string;
}

export interface UsersResponse {
  users: AdminUser[];
  total: number;
}

/** A player who has forgotten their password and asked for a new one in a game. */
export interface AdminPasswordRequest {
  id: number;
  userId: number;
  username: string;
  /** Where they asked for the new password to go. */
  phone: string;
  /** The number on their account, if any. The same as `phone`: most likely the player. Different: check first. */
  accountPhone: string | null;
  banned: boolean;
  createdAt: string;
}

export interface PasswordRequestsResponse {
  requests: AdminPasswordRequest[];
}

export type StadiumInput = Omit<StadiumDef, 'id'>;
export type TeamInput = Omit<TeamDef, 'id' | 'players'>;
export type PlayerInput = Omit<PlayerDef, 'id'>;
/** pitch: optional; a new season without one gets the next green from PITCH_COLORS that no season uses. */
export type SeasonInput = Omit<SeasonDef, 'id' | 'levels' | 'pitch'> & { pitch?: string };

export interface UploadResponse {
  url: string;
}

/** Error body; level_invalid adds the checkLevel errors. */
export interface AdminApiError {
  error: string;
  message: string;
  errors?: string[];
}

/** A Road Atlas level made by a player. */
export interface AdminRaceLevel {
  /** race_levels.id: the game calls it "u" + id (gameId). */
  id: number;
  gameId: string;
  name: string;
  creator: { id: number; username: string; banned: boolean };
  settings: UserLevelSettings;
  /** Coins to open it. */
  price: number;
  /** published: listed; hidden: by its creator (buyers keep it); removed: by an admin (gone for everyone). */
  status: RaceLevelStatus;
  plays: number;
  unlocks: number;
  /** Average stars, and how many players rated it. */
  rating: number;
  ratings: number;
  /** Coins its creator got from its sales. */
  earned: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRaceLevelsResponse {
  levels: AdminRaceLevel[];
  total: number;
}

/** Coins bought in a store, after the store confirmed the purchase. */
export interface AdminPurchase {
  id: number;
  /** null: the account was deleted since. */
  user: { id: number; username: string } | null;
  store: CoinStore;
  productId: string;
  coins: number;
  orderId: string | null;
  createdAt: string;
}

export interface AdminPurchasesResponse {
  purchases: AdminPurchase[];
  total: number;
  /** All purchases so far, per store. */
  stores: { store: CoinStore; purchases: number; coins: number }[];
}
