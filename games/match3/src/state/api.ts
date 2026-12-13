import type {
  AccountSettings,
  ApiError,
  AuthOptions,
  AuthResponse,
  CodeChannel,
  CodeSent,
  Content,
  ForgotPasswordRequest,
  GoogleSignIn,
  LeaderboardKind,
  LeaderboardResponse,
  MeResponse,
  PasswordChange,
  PhoneUpdate,
  RegisterRequest,
  RunFinishResponse,
  RunStartResponse,
  SignupGame,
  UserInfo,
  VerifyRequest,
  WalletReport,
  WalletResponse,
} from '../content/types';
import type { HistoryEntry } from '../core/types';
import { lang, t } from '../i18n';

/**
 * The game server's public API (see content/types.ts). The game is normally served by the same server,
 * so requests go to the same address; a build for an app store sets VITE_API_URL to the server instead.
 */
const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** This game, as sign-ups name it to the server (accounts are shared with Jaddeh). */
const GAME: SignupGame = 'tarkib';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The rest of the error body (e.g. the ticket for a new Google account's username). */
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let token: string | null = null;

async function call<T>(method: string, path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: {
        // The server answers with messages in the game's language.
        'Accept-Language': lang,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new ApiFailure(res.status, 'bad_response', t('The server sent something unexpected.'));
    }
    if (!res.ok) {
      const err = (data ?? {}) as Partial<ApiError> & Record<string, unknown>;
      throw new ApiFailure(res.status, err.error ?? 'error', err.message ?? t('Request failed ({status}).', { status: res.status }), err);
    }
    return data as T;
  } catch (e) {
    if (e instanceof ApiFailure) throw e;
    throw new ApiFailure(0, 'offline', t("Can't reach the server. Check your connection."));
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  setToken(t: string | null): void {
    token = t;
  },
  content: (): Promise<Content> => call<Content>('GET', '/content', undefined, 4000),
  /** Signs in with a username (or the email address of an account made with one) and a password. */
  login: (login: string, password: string): Promise<AuthResponse> => call<AuthResponse>('POST', '/auth/login', { login, password }),
  /**
   * Makes an account with a username, a password and, if the player gives one, a mobile number (a 201). The server
   * notes it was made in Tarkib, for the admin panel; so do the sign-ups with a code or Google below.
   */
  register: (req: RegisterRequest): Promise<AuthResponse> => call<AuthResponse>('POST', '/auth/register', { ...req, game: GAME }),
  /** A forgotten password: the admins send a new one to the number (a 201). */
  forgotPassword: (req: ForgotPasswordRequest): Promise<{ ok: true }> => call<{ ok: true }>('POST', '/auth/forgot', req),
  /** The signed-in player's mobile number and password (whether they have one, and whether an admin set it). */
  account: (): Promise<AccountSettings> => call<AccountSettings>('GET', '/account'),
  /** Adds, changes or (null) removes the signed-in player's mobile number. */
  setPhone: (phone: string | null): Promise<AccountSettings> => call<AccountSettings>('PUT', '/account/phone', { phone } satisfies PhoneUpdate),
  /** A new password, with the current one if the account has one. Signs the account out on its other devices. */
  changePassword: (req: PasswordChange): Promise<AccountSettings> => call<AccountSettings>('PUT', '/account/password', req),
  /** The ways to sign in the server offers besides a username and a password (Google, texted codes). */
  authOptions: (): Promise<AuthOptions> => call<AuthOptions>('GET', '/auth/options', undefined, 6000),
  /** Texts a sign-in code (see content/types.ts). */
  sendCode: (channel: CodeChannel, to: string): Promise<CodeSent> => call<CodeSent>('POST', '/auth/code', { channel, to }, 15000),
  /** Signs in with the code, or signs up with `username` (a 201 then). */
  verifyCode: (req: VerifyRequest): Promise<AuthResponse> => call<AuthResponse>('POST', '/auth/verify', { ...req, game: GAME }),
  /** Signs in with Google's code, or signs up with the ticket and a username (a 201 then). The server asks Google first, which can take a while. */
  googleSignIn: (req: GoogleSignIn): Promise<AuthResponse> => call<AuthResponse>('POST', '/auth/google', { ...req, game: GAME }, 20000),
  logout: (): Promise<unknown> => call('POST', '/auth/logout'),
  me: (): Promise<MeResponse> => call<MeResponse>('GET', '/me'),
  setTeam: (teamId: number): Promise<{ user: UserInfo }> => call<{ user: UserInfo }>('PUT', '/me', { teamId }),
  startRun: (levelId: number): Promise<RunStartResponse> => call<RunStartResponse>('POST', '/runs', { levelId }, 5000),
  finishRun: (runId: number, history: HistoryEntry[], seconds: number): Promise<RunFinishResponse> =>
    call<RunFinishResponse>('POST', `/runs/${runId}/finish`, { history, seconds }, 15000),
  /** Reports the coins on this device and the gifts it has added; answers with the gifts still waiting (state/wallet.ts). */
  wallet: (report: WalletReport): Promise<WalletResponse> => call<WalletResponse>('POST', '/wallet', report),
  leaderboard: (seasonId: number, kind: LeaderboardKind): Promise<LeaderboardResponse> =>
    call<LeaderboardResponse>('GET', `/seasons/${seasonId}/leaderboard?kind=${kind}&limit=50`),
};
