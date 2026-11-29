// Progress saved on the device. A guest's progress is under GUEST_KEY. A signed-in player's copy is under
// their own key, and net/sync.ts keeps it in step with the server. The sound setting belongs to the device,
// so it stays apart from progress.

import { FIRST_LEVEL } from './game/levels';
import { NO_UPGRADES, type UpgradeLevels } from './game/car/upgrades';
import { cleanProgress, freshProgress } from './net/progress';
import { activeUserId } from './net/session';
import type { RaceProgress } from './net/types';

const GUEST_KEY = 'road-atlas.v1';
const PREFS_KEY = 'road-atlas.prefs';
const accountKey = (userId: number) => `road-atlas.user.${userId}`;

/** What the game reads: the active progress plus the device settings. */
export interface SaveData extends RaceProgress {
  muted: boolean;
}

/** A signed-in player's progress on this device, and how it stands against the server. */
export interface AccountCopy {
  progress: RaceProgress;
  /** The copy last synced with the server (null: never synced). */
  base: RaceProgress | null;
  /** The server's revision of `base`. */
  revision: number;
  /** Changed since the last sync. */
  dirty: boolean;
  /** The last copy sent whose answer never came: it may have reached the server (see sync.ts reconcile). */
  pending: RaceProgress | null;
}

type Raw = Record<string, unknown>;

function read(key: string): Raw | null {
  try {
    const raw = localStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
  } catch {
    return null; // unreadable or blocked storage: start fresh
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be blocked (private mode); the game still works without it.
  }
}

// ---------------------------------------------------------------- guest

export function guestProgress(): RaceProgress {
  const data = read(GUEST_KEY) ?? {};
  // The first prototype had one track and one best distance, which belongs to the first level.
  const levelBest = (data.levelBest ?? {}) as Record<string, unknown>;
  if (typeof data.best === 'number' && data.best > 0 && levelBest[FIRST_LEVEL] === undefined) {
    data.levelBest = { ...levelBest, [FIRST_LEVEL]: data.best };
  }
  return cleanProgress(data);
}

export function setGuestProgress(progress: RaceProgress): void {
  write(GUEST_KEY, progress);
}

// ---------------------------------------------------------------- signed in

export const hasAccountCopy = (userId: number): boolean => read(accountKey(userId)) !== null;

export function accountCopy(userId: number): AccountCopy {
  const data = read(accountKey(userId));
  if (!data) return { progress: freshProgress(), base: null, revision: 0, dirty: false, pending: null };
  return {
    progress: cleanProgress(data.progress),
    base: data.base ? cleanProgress(data.base) : null,
    revision: typeof data.revision === 'number' ? data.revision : 0,
    dirty: data.dirty === true,
    pending: data.pending ? cleanProgress(data.pending) : null,
  };
}

export function setAccountCopy(userId: number, copy: AccountCopy): void {
  write(accountKey(userId), copy);
}

// ---------------------------------------------------------------- what the game uses

type ChangeListener = () => void;
const changeListeners = new Set<ChangeListener>();

/** Calls `fn` after the signed-in player's progress changes on this device (so it can be synced). */
export function onProgressChange(fn: ChangeListener): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

function loadPrefs(): { muted: boolean } {
  const prefs = read(PREFS_KEY);
  if (prefs) return { muted: prefs.muted === true };
  // Older saves kept the sound setting with the progress: move it before the progress is next written.
  const moved = { muted: read(GUEST_KEY)?.muted === true };
  write(PREFS_KEY, moved);
  return moved;
}

/** The progress being played: the signed-in player's copy, or the guest's. */
export function activeProgress(): RaceProgress {
  const id = activeUserId();
  return id === null ? guestProgress() : accountCopy(id).progress;
}

export function loadSave(): SaveData {
  return { ...activeProgress(), muted: loadPrefs().muted };
}

export function writeSave(patch: Partial<SaveData>): SaveData {
  const { muted, ...progress } = patch;
  if (muted !== undefined) write(PREFS_KEY, { muted });
  if (Object.keys(progress).length > 0) {
    const id = activeUserId();
    if (id === null) {
      setGuestProgress(cleanProgress({ ...guestProgress(), ...progress }));
    } else {
      const copy = accountCopy(id);
      setAccountCopy(id, { ...copy, progress: cleanProgress({ ...copy.progress, ...progress }), dirty: true });
      for (const l of [...changeListeners]) l();
    }
  }
  return loadSave();
}

export function levelsFor(save: RaceProgress, carId: string): UpgradeLevels {
  return { ...NO_UPGRADES, ...(save.upgrades[carId] ?? {}) };
}
