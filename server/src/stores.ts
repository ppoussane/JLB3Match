/**
 * Checking in-app purchases with the Android app stores before coins are added (routes/race-store.ts).
 * Each store answers whether a purchase token is a real, paid purchase of a product in our app.
 */
import type { CoinStore } from '@race/net/store';
import type { Config } from './config';
import type { Logger } from './log';

export type StoreVerdict =
  | { ok: true; orderId: string | null; payload: string | null }
  | {
      ok: false;
      reason: string;
      /** The store couldn't be asked (network, its own error): the player may try again. */
      retry?: boolean;
    };

export interface StoreVerifier {
  verify(productId: string, purchaseToken: string): Promise<StoreVerdict>;
}

/** What the app passes as the purchase's developer payload, so a purchase belongs to one account. */
export { purchasePayload } from '@race/net/store';

type Fetch = typeof fetch;

const TIMEOUT_MS = 12_000;

async function askJson(fetchFn: Fetch, url: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/**
 * The purchase both stores answer with, shaped like Google Play's: purchaseState 0 is a paid purchase (Bazaar: 1 is
 * refunded; Myket: 1 is unsuccessful). consumptionState isn't checked: the server counts each token once anyway
 * (and the stores disagree on what its values mean).
 */
function readPurchase(body: Record<string, unknown> | null): StoreVerdict {
  if (!body) return { ok: false, reason: 'The store sent an empty answer.', retry: true };
  // Strictly 0: Number() would take a missing, null or empty state for 0 too.
  if (body.purchaseState !== 0 && body.purchaseState !== '0') return { ok: false, reason: `purchaseState ${String(body.purchaseState)}` };
  return { ok: true, orderId: str(body.orderId), payload: str(body.developerPayload) };
}

/**
 * Cafe Bazaar's developer API: validates a purchase of one product of our app with the app's Pishkhan API
 * secret (developers.cafebazaar.ir/fa/guidelines/in-app-billing/api/validation and .../setting-up-new).
 * 404 "not_found" is the only answer that means the purchase doesn't exist; the other errors are the server's
 * settings (package, product, secret) or Bazaar itself, so the player may try again once they're fixed.
 */
export function bazaarVerifier(cfg: { packageName: string; apiSecret: string }, log: Logger, fetchFn: Fetch = fetch): StoreVerifier {
  return {
    async verify(productId, token) {
      const url =
        `https://pardakht.cafebazaar.ir/devapi/v2/api/validate/${encodeURIComponent(cfg.packageName)}` +
        `/inapp/${encodeURIComponent(productId)}/purchases/${encodeURIComponent(token)}/`;
      try {
        const { status, body } = await askJson(fetchFn, url, { method: 'GET', headers: { 'CAFEBAZAAR-PISHKHAN-API-SECRET': cfg.apiSecret, Accept: 'application/json' } });
        if (status === 200) return readPurchase(body);
        const error = str(body?.error) ?? '';
        const detail = str(body?.error_description) ?? '';
        if (status === 404 && error === 'not_found') return { ok: false, reason: "Bazaar doesn't know this purchase." };
        if (status === 404) {
          log.error(`Cafe Bazaar can't find the app or product ${productId} (${detail || error}): check BAZAAR_PACKAGE and the product ids in Pishkhan`);
          return { ok: false, reason: `Bazaar doesn't know the product ${productId}.`, retry: true };
        }
        if (error === 'quota_exceeded') {
          log.error("Cafe Bazaar's daily API quota is used up");
          return { ok: false, reason: 'Bazaar is busy.', retry: true };
        }
        if (status === 401 || status === 403) {
          log.error(`Cafe Bazaar refused the API secret (${status} ${detail || error}): check BAZAAR_API_SECRET`);
          return { ok: false, reason: "Bazaar didn't accept the server's key.", retry: true };
        }
        log.warn(`Cafe Bazaar answered ${status} ${error} ${detail}`.trim());
        return { ok: false, reason: `Bazaar answered ${status}.`, retry: true };
      } catch (e) {
        log.error('Could not reach Cafe Bazaar to check a purchase', e);
        return { ok: false, reason: "Couldn't reach Cafe Bazaar.", retry: true };
      }
    },
  };
}

/**
 * Myket's developer API: verifies a purchase of one product of our app with the app's access token
 * (myket.ir/docs/en/technical/services/purchase-validation). An unknown purchase is a 400 or 404; an unknown
 * product (SkuIdNotFound) or a refused token is the server's settings, so the player may try again later.
 */
export function myketVerifier(cfg: { packageName: string; accessToken: string }, log: Logger, fetchFn: Fetch = fetch): StoreVerifier {
  return {
    async verify(productId, token) {
      const url =
        `https://developer.myket.ir/api/partners/applications/${encodeURIComponent(cfg.packageName)}` +
        `/purchases/products/${encodeURIComponent(productId)}/verify`;
      try {
        const { status, body } = await askJson(fetchFn, url, {
          method: 'POST',
          headers: { 'X-Access-Token': cfg.accessToken, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ tokenId: token }),
        });
        if (status === 200) return readPurchase(body);
        const code = str(body?.messageCode) ?? '';
        if (code === 'SkuIdNotFound') {
          log.error(`Myket doesn't know the product ${productId}: check the product ids in the Myket developer panel`);
          return { ok: false, reason: `Myket doesn't know the product ${productId}.`, retry: true };
        }
        if (status === 400 || status === 404) return { ok: false, reason: `Myket doesn't know this purchase (${code || status}).` };
        if (status === 401 || status === 403) {
          log.error(`Myket refused the access token (${status} ${code}): check MYKET_ACCESS_TOKEN and MYKET_PACKAGE`);
          return { ok: false, reason: "Myket didn't accept the server's token.", retry: true };
        }
        log.warn(`Myket answered ${status} ${code}`.trim());
        return { ok: false, reason: `Myket answered ${status}.`, retry: true };
      } catch (e) {
        log.error('Could not reach Myket to check a purchase', e);
        return { ok: false, reason: "Couldn't reach Myket.", retry: true };
      }
    },
  };
}

/** For development (RACE_TEST_PURCHASES): any token starting with "test-" is a purchase. */
export const testVerifier: StoreVerifier = {
  async verify(_productId, token) {
    return token.startsWith('test-') ? { ok: true, orderId: `test-order-${token.slice(5, 21)}`, payload: null } : { ok: false, reason: 'Not a test token.' };
  },
};

/** The stores this server can check purchases with. */
export function storeVerifiers(config: Config, log: Logger, fetchFn: Fetch = fetch): Partial<Record<CoinStore, StoreVerifier>> {
  const { bazaar, myket, test } = config.stores;
  return {
    ...(bazaar ? { bazaar: bazaarVerifier(bazaar, log, fetchFn) } : {}),
    ...(myket ? { myket: myketVerifier(myket, log, fetchFn) } : {}),
    ...(test ? { test: testVerifier } : {}),
  };
}
