// Who is signed in on this device. The games server hosts every game of the series on one site
// (Matchday at /, Road Atlas at /race/), and they share one sign-in: signing in or out in one does the same
// in the others. The token is the server's (see the accounts API in games/match3/src/content/types.ts).

export interface AccountUser {
  id: number;
  username: string;
  /** The player's Matchday club; null for accounts made here until they pick one there. */
  teamId: number | null;
  createdAt: string;
}

export interface Account {
  token: string;
  user: AccountUser;
}

const SESSION_KEY = 'games.session';
/** Matchday's save, which held its sign-in before the games shared one. */
const MATCHDAY_KEY = 'matchday.save.v2';

type Listener = (account: Account | null) => void;
const listeners = new Set<Listener>();
const elsewhereListeners = new Set<Listener>();
/** The sign-in when storage is blocked (private mode): it lasts until the page closes. */
let memory: Account | null = null;

function valid(v: unknown): Account | null {
  const a = v as Partial<Account> | null;
  return a && typeof a.token === 'string' && a.user && typeof a.user.id === 'number' && typeof a.user.username === 'string' ? (a as Account) : null;
}

/** The signed-in account, or null for a guest. */
export function getAccount(): Account | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw !== null) return valid(JSON.parse(raw));
    // Never written: a player who signed in to Matchday before the games shared their sign-in.
    const matchday = localStorage.getItem(MATCHDAY_KEY);
    const account = matchday ? valid((JSON.parse(matchday) as { account?: unknown }).account) : null;
    if (account) localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    return account;
  } catch {
    return null;
  }
}

export function setAccount(account: Account | null): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
  } catch {
    memory = account;
  }
  for (const l of [...listeners]) l(account);
}

export function currentAccount(): Account | null {
  return getAccount() ?? memory;
}

export const activeUserId = (): number | null => currentAccount()?.user.id ?? null;

/** Calls `fn` when someone signs in or out, here or in another game or tab on this site. */
export function onAccountChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Calls `fn` only when someone signs in or out in another game or tab on this site. */
export function onAccountChangeElsewhere(fn: Listener): () => void {
  elsewhereListeners.add(fn);
  return () => elsewhereListeners.delete(fn);
}

if (typeof window !== 'undefined') {
  // Fired by the browser for changes made in other tabs (Matchday and Road Atlas share the site's storage).
  window.addEventListener('storage', (e) => {
    if (e.key !== SESSION_KEY) return;
    const account = currentAccount();
    for (const l of [...elsewhereListeners]) l(account);
    for (const l of [...listeners]) l(account);
  });
}
