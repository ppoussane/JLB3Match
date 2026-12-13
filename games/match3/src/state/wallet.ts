/**
 * Tarkib keeps its coins on the device (save.coins). Signed in, the game tells the server how many it has (the admin
 * panel shows them) and picks up coins the admins sent the player (POST /api/wallet). It adds each gift once, keeping
 * its id until the server has heard it was added, and tells the server straight away.
 */
import { sfx } from '../audio/sfx';
import { MAX_REPORTED_COINS, type CoinGift } from '../content/types';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';
import { api } from './api';
import { persist, save } from './save';

const listeners = new Set<() => void>();
let running = false;
let again = false;

/** Calls `fn` when gifts change the coins (for a screen showing them); returns the way to stop. */
export function onCoinsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Reports the coins and picks up gifts, signed in. Offline or refused, it tries again the next time. */
export function syncWallet(): void {
  if (!save.account) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  void exchange().finally(() => {
    running = false;
    if (again) {
      again = false;
      syncWallet();
    }
  });
}

async function exchange(): Promise<void> {
  const userId = save.account?.user.id;
  if (userId === undefined) return;
  const taken = [...(save.takenGifts[userId] ?? [])];
  let gifts: CoinGift[];
  try {
    ({ gifts } = await api.wallet({ coins: Math.min(MAX_REPORTED_COINS, Math.max(0, Math.floor(save.coins))), taken }));
  } catch {
    return;
  }
  if (save.account?.user.id !== userId) return; // signed out (or in as someone else) meanwhile
  // The server has noted the ones just reported; it never sends those again.
  const pending = (save.takenGifts[userId] ?? []).filter((id) => !taken.includes(id));
  const fresh = gifts.filter((g) => g.coins > 0 && !pending.includes(g.id));
  const total = fresh.reduce((sum, g) => sum + g.coins, 0);
  save.coins = Math.min(MAX_REPORTED_COINS, save.coins + total);
  pending.push(...fresh.map((g) => g.id));
  if (pending.length) save.takenGifts[userId] = pending;
  else delete save.takenGifts[userId];
  persist();
  if (!fresh.length) return;
  for (const fn of listeners) fn();
  sfx.coin();
  showNotice(t('You got a gift of {n} coins!', { n: total }));
  again = true; // tell the server now, so it stops sending them
}
