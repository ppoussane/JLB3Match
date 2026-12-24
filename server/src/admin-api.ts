/**
 * Admin API (prefix /api/admin), shared with the admin panel. Types, and what both sides need to agree on.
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
 * Jaddeh (its own pages in the panel). A play is a run the server counted, by a player with an account:
 * GET    /race/overview                       -> AdminRaceOverview
 * GET    /race/levels?kind=&status=&search=&sort=&period=&offset=&limit= -> AdminRaceLevelsResponse   (the game's own and players')
 * GET    /race/levels/:id                     -> AdminRaceLevelDetails  (:id as the game has it: "tehran", "u12")
 * PUT    /race/levels/:id AdminRaceLevelChange -> { level: AdminRaceLevel }   (a player's level: approved, another name, unpublished, removed...)
 * POST   /race/levels/:id/reports/close       -> { ok }          (nothing wrong with it: puts away what players reported)
 * GET    /race/checks                         -> AdminRaceChecks              (new levels to approve, and reported ones)
 * GET    /race/checks/open                    -> AdminRaceChecksOpen          (how many there are, for the menu)
 * GET    /race/vehicles?period=               -> AdminRaceVehiclesResponse   (every vehicle, in garage order)
 * GET    /race/players?filter=&search=&sort=&offset=&limit= -> AdminRacePlayersResponse
 * GET    /race/players/:id                    -> AdminRacePlayerDetails
 * POST   /race/players/:id/levels-ban | /levels-unban -> { player: AdminRacePlayer }   (whether they may make levels)
 * GET    /race/purchases?store=&offset=&limit= -> AdminPurchasesResponse      (coins bought, newest first)
 * GET    /race/reports?status=&offset=&limit= -> AdminRaceReportsResponse     (bugs players reported, newest first)
 * GET    /race/reports/open                   -> AdminRaceReportsOpen         (how many wait for an answer, for the menu)
 * POST   /race/reports/:id/answer {answer}    -> { report: AdminRaceReport }  (the player gets it as a notification; again: a new answer)
 * PUT    /race/reports/:id {status}           -> { report: AdminRaceReport }  (closed: put away without an answer; open: back again)
 */
import type { LeaderboardResponse, PlayerDef, SeasonDef, SignupGame, StadiumDef, Status, TeamDef } from '@game/content/types';
import type { LevelDef, SpeedTimes } from '@game/core/types';
import type { UserLevelSettings } from '@race/game/userLevels';
import type { LevelReportReason } from '@race/net/reportRules';
import type { CoinStore } from '@race/net/store';
import type { RaceChallengeStatus, RaceEndReason, RaceLevelStatus } from '@race/net/types';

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
  /** Jaddeh: whether they have played it (a save or a run), their finished runs, the levels they made (removed ones too), and their coins. */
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

// ---------------------------------------------------------------- Jaddeh

/** A player, as the lists name them. */
export interface AdminPerson {
  id: number;
  username: string;
}

/** A level ("tehran", "u12") or a vehicle ("toyota-corolla"), with the name to show for it. */
export interface AdminRef {
  id: string;
  name: string;
  /** It's not in the game any more (a level goes with its maker's account), so there's nothing more to see. */
  gone?: true;
}

/** Plays counted since the start, or in the last 30 or 7 days. */
export const RACE_PERIODS = ['all', '30d', '7d'] as const;
export type AdminRacePeriod = (typeof RACE_PERIODS)[number];

/** How much something was played. */
export interface AdminRacePlays {
  /** Runs the server counted. */
  plays: number;
  /** The players who drove them. */
  players: number;
  /** Meters, and roughly how many seconds (a run left paused counts half an hour at most). */
  distance: number;
  seconds: number;
  /** The longest run, in meters. */
  best: number;
  lastPlayedAt: string | null;
}

/** One of the game's own levels, or one a player made. */
export interface AdminRaceLevel extends AdminRacePlays {
  /** "tehran"; players' levels are "u" and their number. */
  id: string;
  name: string;
  /** Where the road is. */
  place: string;
  /** Who made it. null: one of the game's own. */
  creator: (AdminPerson & { banned: boolean; levelsBanned: boolean }) | null;
  /** Coins to open it (0: open for everyone from the start). */
  price: number;
  /**
   * pending: waits for an admin to approve it, only its maker sees it; published: listed; hidden: by its maker, or an
   * admin (`unpublished`): buyers keep it; removed: gone for everyone.
   */
  status: RaceLevelStatus;
  /** An admin has approved it, so other players have been able to see it. (The game's own: always.) */
  approved: boolean;
  /** An admin hid it (or didn't approve it), so its maker can't list it again. */
  unpublished: boolean;
  /** An admin gave it its name, so its maker can't change it. */
  renamed: boolean;
  /** Players who have it open: they paid for it (or picked it free, or it's open from the start). */
  opened: number;
  /** Players' levels: average stars, how many players rated it, and the coins its maker got from it. */
  rating: number;
  ratings: number;
  earned: number;
  /** null: one of the game's own. */
  createdAt: string | null;
}

export const RACE_LEVEL_KINDS = ['all', 'game', 'players'] as const;
export type AdminRaceLevelKind = (typeof RACE_LEVEL_KINDS)[number];
/** pending: waits for approval; refused: an admin didn't approve it; hidden: by the maker; unpublished: by an admin, once approved. */
export const RACE_LEVEL_STATES = ['pending', 'published', 'hidden', 'unpublished', 'refused', 'removed'] as const;
export type AdminRaceLevelState = (typeof RACE_LEVEL_STATES)[number];
export const raceLevelState = (l: Pick<AdminRaceLevel, 'status' | 'approved' | 'unpublished'>): AdminRaceLevelState =>
  l.unpublished ? (l.approved ? 'unpublished' : 'refused') : l.status;
export const RACE_LEVEL_SORTS = ['most_played', 'least_played', 'most_opened', 'least_opened', 'newest', 'oldest', 'best_rated', 'most_earned'] as const;
export type AdminRaceLevelSort = (typeof RACE_LEVEL_SORTS)[number];

export interface AdminRaceLevelsResponse {
  levels: AdminRaceLevel[];
  /** How many there are with these filters, and all their plays together. */
  total: number;
  plays: number;
  /** The plays of the most played one of them, to draw the others against. */
  mostPlays: number;
}

/** Changes to a player's level (the game's own can't be changed). What isn't there stays as it is. */
export interface AdminRaceLevelChange {
  /** By the game's rules: 3 to 32 letters, digits or spaces. Its maker can't change it afterwards. */
  name?: string;
  /**
   * published: on the list (a new one is approved with that); hidden: unpublished, or not approved (its maker can't list
   * it again); removed: gone for everyone. The last two put away what players reported about it. The maker of a new level
   * gets a notification when it's approved, or isn't.
   */
  status?: Exclude<RaceLevelStatus, 'pending'>;
}

/** Something a player found inappropriate about a player's level: its name, its maker's name, or what the message says. */
export interface AdminRaceLevelReport {
  id: number;
  /** Who reported it. null: a guest, or an account deleted since. */
  user: (AdminPerson & { banned: boolean }) | null;
  reason: LevelReportReason;
  message: string;
  /** The language their game was in. */
  lang: 'en' | 'fa';
  createdAt: string;
  /** When an admin dealt with it, and who. null: it still waits. */
  closedAt: string | null;
  closedBy: string | null;
}

export interface AdminRaceChecksOpen {
  /** New levels waiting for approval, and levels with reports nobody has dealt with (banned players' left out). */
  waiting: number;
  reported: number;
}

/** What waits for an admin. `open` says how many there are in all: the lists have the first 50 of each. */
export interface AdminRaceChecks {
  open: AdminRaceChecksOpen;
  /** The one made first comes first. */
  waiting: AdminRaceLevel[];
  /** The one reported last comes first. `count`: its open reports in all, `reports`: the latest 20 of them. */
  reported: { level: AdminRaceLevel; count: number; reports: AdminRaceLevelReport[] }[];
}

/** A finished run. */
export interface AdminRaceRun {
  id: number;
  user: AdminPerson;
  level: AdminRef;
  vehicle: AdminRef;
  distance: number;
  coins: number;
  reason: RaceEndReason | null;
  startedAt: string;
  finishedAt: string;
}

export interface AdminRaceChallenge {
  id: number;
  level: AdminRef;
  challenger: AdminPerson;
  opponent: AdminPerson;
  /** The challenger's best, to beat, and the opponent's best since they accepted. */
  target: number;
  best: number | null;
  status: RaceChallengeStatus;
  winnerId: number | null;
  createdAt: string;
  endsAt: string;
  finishedAt: string | null;
}

export interface AdminRaceLevelDetails {
  level: AdminRaceLevel;
  /** A player's level: the road's settings, and runs started on it (the count players see, abandoned ones too). */
  settings: UserLevelSettings | null;
  starts: number | null;
  /** How the runs on it ended. */
  endings: Record<RaceEndReason, number>;
  /** What it was driven with, most plays first. */
  vehicles: (AdminRef & AdminRacePlays)[];
  /** Who has driven it, most plays first, and who opened it, latest first (LEVEL_PEOPLE of each at most). */
  drivers: (AdminPerson & AdminRacePlays)[];
  /** `at` and `price`: players' levels only (saves don't say when a level was opened). */
  openers: (AdminPerson & { at: string | null; price: number | null })[];
  recent: AdminRaceRun[];
  challenges: AdminRaceChallenge[];
  /** Bugs players reported on it, and what they found inappropriate (players' levels only), newest first. */
  reports: AdminRaceReport[];
  levelReports: AdminRaceLevelReport[];
}

export interface AdminRaceVehicle extends AdminRacePlays {
  id: string;
  /** "Toyota Corolla Cross". */
  name: string;
  brand: string;
  kind: 'car' | 'bike';
  /** "Crossover", "Trail bike"... */
  segment: string;
  /** Coins (0: everyone starts with it). */
  price: number;
  /** Players who have it in their garage, and those who have it picked to drive. */
  owners: number;
  picked: number;
}

export interface AdminRaceVehiclesResponse {
  vehicles: AdminRaceVehicle[];
}

/** A player as Jaddeh's pages list them. */
export interface AdminRacePlayer {
  id: number;
  username: string;
  banned: boolean;
  /** An admin stopped them from making levels. */
  levelsBanned: boolean;
  createdAt: string;
  /** In either game. */
  lastSeenAt: string | null;
  plays: number;
  distance: number;
  lastPlayedAt: string | null;
  /** Levels they made, removed ones too. */
  levels: number;
  /** Coins in their save, and coins they bought in the stores. */
  coins: number;
  coinsBought: number;
  challengesSent: number;
  challengesReceived: number;
  challengesWon: number;
}

/** makers: made a level; buyers: bought coins; challengers: sent or got a challenge; stopped: may not make levels. */
export const RACE_PLAYER_FILTERS = ['all', 'makers', 'buyers', 'challengers', 'stopped', 'banned'] as const;
export type AdminRacePlayerFilter = (typeof RACE_PLAYER_FILTERS)[number];
export const RACE_PLAYER_SORTS = ['most_played', 'least_played', 'most_levels', 'most_challenges', 'most_bought', 'most_coins', 'last_seen', 'newest'] as const;
export type AdminRacePlayerSort = (typeof RACE_PLAYER_SORTS)[number];

export interface AdminRacePlayersResponse {
  players: AdminRacePlayer[];
  total: number;
}

/** Everything one player has done in Jaddeh. */
export interface AdminRacePlayerDetails {
  player: AdminRacePlayer;
  account: { email: string | null; phone: string | null; phoneVerified: boolean; signupGame: SignupGame | null; levelsBannedAt: string | null };
  /** From their save (null: none yet): the vehicles they own, with upgrades bought, and the game's levels they opened. */
  garage: { picked: AdminRef; owned: (AdminRef & { upgrades: number })[]; levels: AdminRef[]; level: AdminRef; savedAt: string } | null;
  /** All their plays, by level and by vehicle, most plays first. */
  played: AdminRacePlays;
  byLevel: (AdminRef & AdminRacePlays)[];
  byVehicle: (AdminRef & AdminRacePlays)[];
  recent: AdminRaceRun[];
  /** Levels they made, newest first. */
  made: AdminRaceLevel[];
  challenges: AdminRaceChallenge[];
  /** Players' levels they opened, and the stars they gave. */
  opened: { level: AdminRef; price: number; at: string }[];
  ratings: { level: AdminRef; stars: number; at: string }[];
  /**
   * The last changes to their coins (100 at most), newest first; `level` or `item`: what it was for ("Engine 3 for the
   * Toyota Corolla"). Runs, and things bought in the game, are there since the server keeps the coins (December 2026).
   */
  coinLog: { coins: number; kind: AdminCoinKind; level: AdminRef | null; item: string | null; at: string }[];
  reports: AdminRaceReport[];
}

/** Why coins changed (see WalletKind in wallet.ts). challenge_prize: for winning a challenge, when that still paid coins (2026-12-09). */
export type AdminCoinKind =
  'purchase' | 'admin_grant' | 'run' | 'offline_run' | 'carried' | 'shop' | 'continue' | 'level_unlock' | 'level_earning' | 'challenge_prize' | 'test_coins';

/** Coins bought in a store, after the store confirmed the purchase. */
export interface AdminPurchase {
  id: number;
  /** null: the account was deleted since. */
  user: AdminPerson | null;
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
  /** All coins bought for money (the test store's aren't), and who bought the most. */
  bought: AdminCoinsBought;
  buyers: (AdminPerson & { purchases: number; coins: number })[];
  /** Coins that moved in players' accounts in other ways, all time: earned in runs, spent in the game, given... */
  moved: { kind: AdminCoinKind; times: number; coins: number }[];
}

export interface AdminCoinsBought {
  coins: number;
  purchases: number;
  buyers: number;
}

export const RACE_REPORT_STATUSES = ['open', 'answered', 'closed'] as const;
/** open: waits for an answer; closed: put away without one. */
export type AdminRaceReportStatus = (typeof RACE_REPORT_STATUSES)[number];
/** Characters an answer may have. */
export const MAX_REPORT_ANSWER = 1000;

/** A bug a player reported. */
export interface AdminRaceReport {
  id: number;
  user: AdminPerson & { banned: boolean };
  level: AdminRef | null;
  vehicle: AdminRef | null;
  message: string;
  /** The language their game was in. */
  lang: 'en' | 'fa';
  /** "Android app · Android 14 · SM-A546E", "Chrome 131 · Windows". */
  device: string;
  status: AdminRaceReportStatus;
  answer: string | null;
  answeredAt: string | null;
  answeredBy: string | null;
  createdAt: string;
}

export interface AdminRaceReportsResponse extends AdminRaceReportsOpen {
  reports: AdminRaceReport[];
  total: number;
}

export interface AdminRaceReportsOpen {
  /** Reports waiting for an answer. */
  open: number;
}

export interface AdminRaceOverview {
  /** Accounts made in Jaddeh, or that have played it; the ones made in the last 7 days. */
  players: number;
  newPlayers7d: number;
  /** Players with a counted run in the last 7 days. */
  active7d: number;
  played: AdminRacePlays;
  plays7d: number;
  /** Players' levels, by state. */
  levels: { made: number } & Record<AdminRaceLevelState, number>;
  checks: AdminRaceChecksOpen;
  challenges: { sent: number; going: number };
  bought: AdminCoinsBought;
  openReports: number;
  /** Plays each day (Iran's) for the last 30 days, oldest first; days without any are there too. */
  days: { day: string; plays: number; players: number }[];
  /** The five most played levels and vehicles, all time. */
  topLevels: (AdminRef & AdminRacePlays)[];
  topVehicles: (AdminRef & AdminRacePlays)[];
  recent: AdminRaceRun[];
}
