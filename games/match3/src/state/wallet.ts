/**
 * Keeps a signed-in player's coins in step with their account (POST /api/coins): sends the changes made on this device
 * (save.ts keeps each until the server has it), takes the account's balance, and says so on screen when an admin gave
 * the player coins. The server adds a verified win's coins itself (GameScene takes the balance from its answer).
 */
import { sfx } from '../audio/sfx';
import type { CoinsResponse } from '../content/types';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';
import { api } from './api';
import { coinsChanged, persist, save, takeBalance, walletOf } from './save';

/** The most changes (and gift ids) a request carries; the server takes no more. */
const BATCH = 100;

let running = false;
let again = false;

/** Sends this device's coin changes and takes the account's balance, signed in. Offline, it tries again the next time. */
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
  const ops = walletOf(userId).pending.slice(0, BATCH);
  const seen = walletOf(userId).seen.slice(0, BATCH);
  let res: CoinsResponse;
  try {
    res = await api.coins({ ops, seen });
  } catch {
    return;
  }
  // The server has every change sent now, and has noted the gifts (whoever is signed in meanwhile).
  const w = walletOf(userId);
  const done = new Set(res.done);
  w.pending = w.pending.filter((op) => !done.has(op.id));
  w.seen = w.seen.filter((id) => !seen.includes(id));
  takeBalance(userId, res);
  // Gifts are in the balance already: the game says so once, and tells the server it has.
  const fresh = save.account?.user.id === userId ? res.gifts.filter((g) => !w.seen.includes(g.id) && !seen.includes(g.id)) : [];
  w.seen.push(...fresh.map((g) => g.id));
  persist();
  coinsChanged();
  if (w.pending.length || w.seen.length) again = true;
  const total = fresh.reduce((sum, g) => sum + g.coins, 0);
  if (total <= 0) return;
  sfx.coin();
  showNotice(t('You got a gift of {n} coins!', { n: total }));
}
