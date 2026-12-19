/**
 * The shop: boosters bought with the coins players win. Boosters live in the save on this device; coins are a guest's
 * there too, or a signed-in player's account's (see save.ts). Buying works offline: the game tells the server later.
 */
import { t } from '../i18n';
import { type BoosterId, coins, persist, save, spendCoins } from './save';
import { syncWallet } from './wallet';

export interface BoosterInfo {
  id: BoosterId;
  icon: string;
  name: string;
  /** What it does, in a line. */
  about: string;
  /** Coins for one. */
  price: number;
}

/** The boosters, in the order the game shows them. */
export const BOOSTERS: readonly BoosterInfo[] = [
  { id: 'card', icon: 'ic-card', name: t('Red Card'), about: t('Sends one player off, or hits a stone or the bus'), price: 50 },
  { id: 'sub', icon: 'ic-sub', name: t('Substitution'), about: t('Swaps any two neighbours, match or not'), price: 40 },
  { id: 'kick', icon: 'ic-kick', name: t('Free Kick'), about: t('A shot across a whole row that clears it'), price: 80 },
  { id: 'moves', icon: 'ic-moves-plus', name: t('Extra Moves'), about: t('Five more moves, even after the last one'), price: 90 },
];

export const boosterInfo = (id: BoosterId): BoosterInfo => BOOSTERS.find((b) => b.id === id)!;

/** Something for sale: one or more of each booster in `items`, for `price` coins. */
export interface ShopOffer {
  id: string;
  items: Partial<Record<BoosterId, number>>;
  price: number;
}

/** Boosters come one at a time, or five for the price of four. */
export const BUNDLE = 5;
export const bundlePrice = (b: BoosterInfo): number => b.price * (BUNDLE - 1);

export const singleOffer = (b: BoosterInfo): ShopOffer => ({ id: `${b.id}-1`, items: { [b.id]: 1 }, price: b.price });
export const bundleOffer = (b: BoosterInfo): ShopOffer => ({ id: `${b.id}-${BUNDLE}`, items: { [b.id]: BUNDLE }, price: bundlePrice(b) });

/** Two of every booster, for about two thirds of their price. */
export const MATCHDAY_PACK: ShopOffer = {
  id: 'pack',
  items: Object.fromEntries(BOOSTERS.map((b) => [b.id, 2])),
  price: Math.round((BOOSTERS.reduce((sum, b) => sum + 2 * b.price, 0) * 0.65) / 10) * 10,
};

export const canAfford = (offer: ShopOffer): boolean => coins() >= offer.price;

/** Buys an offer with coins. Returns false (and changes nothing) when the player hasn't enough. */
export function buy(offer: ShopOffer): boolean {
  if (!canAfford(offer)) return false;
  for (const [id, n] of Object.entries(offer.items) as [BoosterId, number][]) save.boosters[id] = (save.boosters[id] ?? 0) + n;
  persist();
  spendCoins(offer.price, offer.id);
  syncWallet();
  return true;
}
