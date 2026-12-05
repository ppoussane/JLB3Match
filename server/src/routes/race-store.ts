/**
 * Coins for money (/api/race/store, /api/race/purchases): the Android app buys a coin pack in Cafe Bazaar or
 * Myket, sends the store's purchase token here, and the server checks it with that store before adding the
 * coins to the player's saved progress. A token is counted once. The app consumes the purchase afterwards.
 */
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { COIN_PACKS, findPack, type CoinStore } from '@race/net/store';
import type { RacePurchaseResult, RaceStoreInfo } from '@race/net/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { HttpError, invalid, isDuplicateKey } from '../errors';
import { RateLimiter, rateLimit } from '../ratelimit';
import { purchasePayload, storeVerifiers } from '../stores';
import { obj, oneOf, str } from '../validate';
import { changeCoins, readSave } from '../wallet';

export const storeLimits = {
  purchases: new RateLimiter(30, 60 * 1000),
  /** Purchases a store turned down, per player per day: each check uses up some of the store's daily API quota. */
  refused: new RateLimiter(10, 24 * 3600 * 1000),
};

const STORES: readonly CoinStore[] = ['bazaar', 'myket', 'test'];

/**
 * Whose a confirmed purchase is, by the developer payload the store sends back (the app always sets one):
 * this player's, another account's, or unknown when the store sent none (the test store never does).
 */
export function purchaseOwner(store: CoinStore, payload: string | null, userId: number): 'mine' | 'other' | 'unknown' {
  if (!payload) return store === 'test' ? 'mine' : 'unknown';
  return payload === purchasePayload(userId) ? 'mine' : 'other';
}

export function raceStoreRoutes(deps: Deps): Router {
  const { db, log, now, config } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e) => log.error('last_seen_at update failed', e));
  const verifiers = storeVerifiers(config, log);
  const enabled = STORES.filter((s) => verifiers[s]);

  r.get('/store', (_req, res) => {
    const out: RaceStoreInfo = { packs: COIN_PACKS, stores: enabled };
    res.setHeader('Cache-Control', 'no-cache');
    res.json(out);
  });

  r.post('/purchases', signedIn, rateLimit(storeLimits.purchases, (req) => `race-buy:${req.user?.id ?? req.ip}`), async (req, res) => {
    const u = req.user!;
    const body = obj(req.body);
    const store = oneOf(body.store, 'store', STORES);
    const pack = findPack(str(body.productId, 'productId', { min: 1, max: 64 }));
    if (!pack) throw invalid('Unknown coin pack.');
    const token = str(body.purchaseToken, 'purchaseToken', { min: 4, max: 512, pattern: /^[\x21-\x7e]+$/ });
    const orderId = body.orderId === undefined || body.orderId === null ? null : str(body.orderId, 'orderId', { max: 128 });
    const verifier = verifiers[store];
    if (!verifier) throw new HttpError(503, 'store_unavailable', "Purchases from this store can't be checked right now.");
    const tokenHash = createHash('sha256').update(token).digest('hex');

    const counted = async (): Promise<RacePurchaseResult> => {
      const seen = await db.one<{ user_id: number }>('SELECT user_id FROM coin_purchases WHERE store = ? AND token_hash = ?', [store, tokenHash]);
      if (!seen) throw new Error('purchase row missing');
      if (seen.user_id !== u.id) throw new HttpError(409, 'purchase_used', 'This purchase was already added to another account.');
      return { coins: 0, already: true, save: await readSave(db, u.id) };
    };
    if (await db.one('SELECT user_id FROM coin_purchases WHERE store = ? AND token_hash = ?', [store, tokenHash])) return void res.json(await counted());

    const refusedKey = `user:${u.id}`;
    const allowed = storeLimits.refused.peek(refusedKey);
    if (!allowed.ok) {
      res.setHeader('Retry-After', String(allowed.retryAfter));
      throw new HttpError(429, 'rate_limited', 'Too many purchases the store turned down. Try again tomorrow.');
    }
    const verdict = await verifier.verify(pack.id, token);
    if (!verdict.ok) {
      log.warn(`Purchase not accepted (${store}, ${pack.id}, user ${u.id}): ${verdict.reason}`);
      if (verdict.retry) throw new HttpError(503, 'store_unavailable', `${verdict.reason} Try again in a moment; your purchase is safe.`);
      storeLimits.refused.take(refusedKey);
      throw new HttpError(422, 'purchase_invalid', "The store didn't confirm this purchase.");
    }
    const owner = purchaseOwner(store, verdict.payload, u.id);
    if (owner === 'unknown') {
      // Without it the account can't be checked, so no coins yet: the app keeps the purchase and sends it
      // again later, once this is looked into.
      log.error(`The store sent no developer payload (${store}, ${pack.id}, user ${u.id}): purchase not counted`);
      throw new HttpError(503, 'store_unavailable', "The store's answer was incomplete. Try again later; your purchase is safe.");
    }
    if (owner === 'other') {
      log.warn(`Purchase for another account (${store}, ${pack.id}, user ${u.id}, payload ${verdict.payload})`);
      throw new HttpError(409, 'purchase_used', 'This purchase was made for another account.');
    }

    const t = now();
    try {
      const save = await db.tx(async (q) => {
        const { insertId } = await q.run(
          'INSERT INTO coin_purchases (user_id, store, product_id, token_hash, purchase_token, order_id, coins, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [u.id, store, pack.id, tokenHash, token, verdict.orderId ?? orderId, pack.coins, t],
        );
        return changeCoins(q, u.id, pack.coins, 'purchase', `${store}:${insertId}`, t);
      });
      log.info(`Coins bought: ${pack.coins} (${pack.id}) by ${u.username} in ${store}`);
      const out: RacePurchaseResult = { coins: pack.coins, already: false, save };
      res.json(out);
    } catch (e) {
      // The same token sent twice at once: the other request counted it.
      if (isDuplicateKey(e)) return void res.json(await counted());
      throw e;
    }
  });

  return r;
}
