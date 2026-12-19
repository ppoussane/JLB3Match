// "Continue with Google": Google Identity Services' sign-in popup, which hands the game a one-time code for the
// server to exchange with Google (POST /api/auth/google). Google's script is loaded only when its button is about
// to show. Matchday (state/google.ts) and Road Atlas (net/google.ts) each have this same file: change both.

import { t } from '../i18n';
import { api } from './api';

// The few parts of Google's script used here (it has no npm package to take types from).
interface CodeResponse {
  code?: string;
  /** access_denied: the player said no. */
  error?: string;
}

interface CodeClientConfig {
  client_id: string;
  scope: string;
  ux_mode: 'popup';
  select_account: boolean;
  callback: (res: CodeResponse) => void;
  /** Trouble with the window itself: popup_failed_to_open, popup_closed or unknown. */
  error_callback: (err: { type: string }) => void;
}

interface CodeClient {
  requestCode(): void;
}

interface GoogleOAuth2 {
  initCodeClient(config: CodeClientConfig): CodeClient;
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';

/** Google's script once it has run (or a test's stand-in for it). */
const oauth2 = (): GoogleOAuth2 | undefined => (window as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google?.accounts?.oauth2;

/** The ways to sign in the server offers besides email and password. */
export interface SignInOptions {
  /** Its OAuth client id for Google, or null: no Google sign-in. */
  google: string | null;
  /** Codes by text message. */
  sms: boolean;
}

let options: Promise<SignInOptions> | null = null;

/** The server's other ways to sign in, asked once per page load (with no answer: none, and asked again next time). */
export function signInOptions(): Promise<SignInOptions> {
  options ??= api.authOptions().then(
    (o) => ({ google: typeof o?.googleClientId === 'string' && o.googleClientId ? o.googleClientId : null, sms: o?.sms === true }),
    () => {
      options = null;
      return { google: null, sms: false };
    },
  );
  return options;
}

let loading: Promise<void> | null = null;

/** Google's script is loaded, so its button can open the sign-in window. */
export const googleReady = (): boolean => !!oauth2();

/** Loads Google's script, once. A failed load leaves nothing behind, so calling again tries again. */
export function loadGoogle(): Promise<void> {
  if (oauth2()) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      script.remove();
      loading = null;
      reject(new Error("Google's sign-in script didn't load"));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (oauth2() ? resolve() : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

/** Why Google gave no code. cancelled: the player closed Google's window or said no, which needs no message. */
export type GoogleProblem = 'cancelled' | 'blocked' | 'failed';

export class GoogleCodeError extends Error {
  constructor(readonly problem: GoogleProblem) {
    super(
      problem === 'blocked'
        ? t("Your browser blocked Google's window. Allow pop-ups for this site and try again.")
        : problem === 'failed'
          ? t('Something went wrong. Try again.')
          : '',
    );
  }
}

/** A code client per client id: Google wants initCodeClient called once. */
const clients = new Map<string, CodeClient>();
/** The click waiting for Google's answer (a newer click takes its place). */
let waiting: { resolve: (code: string) => void; reject: (err: GoogleCodeError) => void } | null = null;

/** Hands Google's answer, a code or a problem, to the click waiting for it. */
function answer(code: string | null, problem: GoogleProblem = 'failed'): void {
  const w = waiting;
  waiting = null;
  if (code) w?.resolve(code);
  else w?.reject(new GoogleCodeError(problem));
}

/**
 * Opens Google's sign-in window and resolves with the code it gives. Call it straight from the click, with no await
 * before it: browsers block a popup that doesn't come from a click.
 */
export function requestGoogleCode(clientId: string): Promise<string> {
  const gis = oauth2();
  if (!gis) return Promise.reject(new GoogleCodeError('failed'));
  // An earlier click still waiting for Google: this one takes its place.
  answer(null, 'cancelled');
  const code = new Promise<string>((resolve, reject) => (waiting = { resolve, reject }));
  try {
    let client = clients.get(clientId);
    if (!client) {
      client = gis.initCodeClient({
        client_id: clientId,
        scope: 'openid email profile',
        ux_mode: 'popup',
        select_account: true,
        callback: (res) => (res.code && !res.error ? answer(res.code) : answer(null, res.error === 'access_denied' ? 'cancelled' : 'failed')),
        error_callback: (err) => answer(null, err.type === 'popup_closed' ? 'cancelled' : err.type === 'popup_failed_to_open' ? 'blocked' : 'failed'),
      });
      clients.set(clientId, client);
    }
    client.requestCode();
  } catch {
    answer(null);
  }
  return code;
}
