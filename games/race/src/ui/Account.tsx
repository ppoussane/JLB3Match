import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sound } from '../game/audio/sound';
import { ApiFailure } from '../net/api';
import { isFresh } from '../net/progress';
import { currentAccount, onAccountChange } from '../net/session';
import { onSyncState, signIn, signOut, syncNow, syncState, type SyncState } from '../net/sync';
import { guestProgress } from '../storage';
import { ChevronIcon, CloudIcon, TrophyIcon, UserIcon } from './icons';

type Mode = 'login' | 'register';

/** The sync state in a few words, for the account screen and the title screen's account button. */
export const SYNC_TEXT: Record<SyncState, string> = {
  guest: 'Playing as a guest',
  syncing: 'Saving to your account…',
  saved: 'Progress saved to your account',
  offline: "Offline: your progress is saved when you're back online",
  error: "Couldn't save just now: trying again soon",
};

export function useAccount() {
  const [account, setAccount] = useState(currentAccount);
  const [sync, setSync] = useState(syncState);
  useEffect(() => onAccountChange(setAccount), []);
  useEffect(() => onSyncState(setSync), []);
  return { account, sync };
}

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

export function AccountScreen({ onBack, onLeaderboard }: { onBack: () => void; onLeaderboard: () => void }) {
  const { account, sync } = useAccount();
  const [mode, setMode] = useState<Mode>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const hasGuestProgress = !isFresh(guestProgress());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, busy]);

  useEffect(() => {
    if (!account) first.current?.focus();
  }, [account, mode]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const name = username.trim();
    if (mode === 'register' && !USERNAME_RE.test(name)) return setError('Usernames are 3 to 20 letters, digits or underscores.');
    if (mode === 'register' && password.length < 6) return setError('Pick a password of at least 6 characters.');
    if (!name || !password) return setError('Enter your username and password.');
    setBusy(true);
    setError(null);
    try {
      await signIn(mode, name, password);
      sound.play('upgrade');
      setPassword('');
    } catch (err) {
      sound.play('denied');
      setError(err instanceof ApiFailure ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    setBusy(true);
    await signOut();
    setBusy(false);
  };

  return (
    <div className="overlay overlay-dim">
      <div className="card card-account">
        <div className="card-head">
          <button className="btn btn-ghost btn-back" onClick={onBack} disabled={busy}>
            <ChevronIcon dir="left" /> Back
          </button>
        </div>

        {account ? (
          <>
            <div className="account-badge">
              <UserIcon size={34} />
            </div>
            <h2 className="account-name">{account.user.username}</h2>
            <p className={`sync-line sync-${sync}`}>
              <CloudIcon /> {SYNC_TEXT[sync]}
            </p>
            {(sync === 'offline' || sync === 'error') && (
              <button className="btn btn-small" onClick={() => void syncNow()}>
                Try again now
              </button>
            )}
            <p className="sub">Your cars, upgrades, coins and levels go with your account, on any device. The same account works in Matchday.</p>
            <button className="btn btn-primary" onClick={onLeaderboard} disabled={busy}>
              <TrophyIcon /> Leaderboard
            </button>
            <button className="btn btn-ghost" onClick={() => void leave()} disabled={busy}>
              Sign out
            </button>
            <p className="hint">Signing out keeps your progress in your account. This device then starts a new guest game.</p>
          </>
        ) : (
          <form className="account-form" onSubmit={(e) => void submit(e)} noValidate>
            <h2>{mode === 'register' ? 'Create an account' : 'Sign in'}</h2>
            <p className="sub">
              {mode === 'register'
                ? 'Save your cars and coins, play on any device, and race other players on the leaderboards.'
                : 'Welcome back! Your account also works in Matchday.'}
            </p>
            <div className="segmented" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => (setMode('register'), setError(null))}>
                New account
              </button>
              <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => (setMode('login'), setError(null))}>
                I have one
              </button>
            </div>
            <label className="field">
              <span>Username</span>
              <input
                ref={first}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={20}
                disabled={busy}
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                maxLength={200}
                disabled={busy}
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'One moment…' : mode === 'register' ? 'Create account' : 'Sign in'}
            </button>
            {hasGuestProgress && <p className="hint">The coins, cars and levels you have now are added to your account.</p>}
          </form>
        )}
      </div>
    </div>
  );
}
