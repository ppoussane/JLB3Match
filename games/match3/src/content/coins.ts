/**
 * Tarkib's coin rules, shared by the game and the server. A guest's coins live on the device; a signed-in player's
 * follow their account (since 2026-12-13): the server credits their verified wins itself, and the game sends it the
 * rest (see CoinOp in types.ts).
 */

/** Coins for a win: 10 for each star, and 25 more the first time the level is won. */
export const winCoins = (stars: number, firstWin: boolean): number => 10 * stars + (firstWin ? 25 : 0);

/** The most a single win earns (three stars, the first time). */
export const MAX_WIN_COINS = winCoins(3, true);

/** The most coins an account (or a guest's device) holds. */
export const MAX_TARKIB_COINS = 100_000_000;

/**
 * Wins whose result didn't reach the server (played offline, say) still earn coins: the game sends them as changes of
 * its own, and the server takes up to this many a day for each player.
 */
export const DEVICE_WINS_PER_DAY = 50;
