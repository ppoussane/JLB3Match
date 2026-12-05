/** Checking purchases with Cafe Bazaar and Myket: the requests sent, and what each answer means. */
import { describe, expect, it } from 'vitest';
import { silentLogger } from '../src/log';
import { purchaseOwner } from '../src/routes/race-store';
import { bazaarVerifier, myketVerifier, testVerifier, type StoreVerdict } from '../src/stores';

/** ok: coins; refused: never (a fake or refunded purchase); retry: the player may try again later. */
const outcome = (v: StoreVerdict): 'ok' | 'refused' | 'retry' => (v.ok ? 'ok' : v.retry ? 'retry' : 'refused');

interface Sent {
  url: string;
  init: RequestInit;
}

/** A fetch that records the request and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown, sent: Sent[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), init: init ?? {} });
    return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const failingFetch = (async () => {
  throw new TypeError('fetch failed');
}) as typeof fetch;

const bazaarCfg = { packageName: 'ir.example.roadatlas', apiSecret: 'bz-secret' };
const myketCfg = { packageName: 'ir.example.roadatlas', accessToken: 'mk-token' };

describe('Cafe Bazaar', () => {
  it('asks about the product purchase with the API secret, and accepts a paid one', async () => {
    const sent: Sent[] = [];
    const body = { consumptionState: 1, purchaseState: 0, kind: 'androidpublisher#inappPurchase', developerPayload: 'atlas:7', purchaseTime: 1414181378566 };
    const v = await bazaarVerifier(bazaarCfg, silentLogger, fakeFetch(200, body, sent)).verify('coins_3000', 'tok/en 1');
    expect(v).toEqual({ ok: true, orderId: null, payload: 'atlas:7' });
    expect(sent[0].url).toBe('https://pardakht.cafebazaar.ir/devapi/v2/api/validate/ir.example.roadatlas/inapp/coins_3000/purchases/tok%2Fen%201/');
    expect(sent[0].init.method).toBe('GET');
    expect((sent[0].init.headers as Record<string, string>)['CAFEBAZAAR-PISHKHAN-API-SECRET']).toBe('bz-secret');
  });

  it('refuses refunded and unknown purchases for good, and lets the player retry the rest', async () => {
    const check = (status: number, body: unknown) => bazaarVerifier(bazaarCfg, silentLogger, fakeFetch(status, body)).verify('coins_3000', 'token');
    expect(outcome(await check(200, { purchaseState: 1, developerPayload: '' }))).toBe('refused');
    // Only a purchaseState of 0 is paid: a missing, null or empty one isn't.
    expect(outcome(await check(200, { developerPayload: 'atlas:7' }))).toBe('refused');
    expect(outcome(await check(200, { purchaseState: null, developerPayload: 'atlas:7' }))).toBe('refused');
    expect(outcome(await check(200, { purchaseState: '', developerPayload: 'atlas:7' }))).toBe('refused');
    expect(outcome(await check(404, { error: 'not_found', error_description: 'The requested purchase is not found!' }))).toBe('refused');
    expect(outcome(await check(404, { error: 'invalid_value', error_description: 'Product is not found' }))).toBe('retry');
    expect(outcome(await check(403, { error: 'invalid_credentials', error_description: 'Access token is not valid.' }))).toBe('retry');
    expect(outcome(await check(401, { error: 'invalid_credentials' }))).toBe('retry');
    expect(outcome(await check(403, { error: 'quota_exceeded' }))).toBe('retry');
    expect(outcome(await check(502, undefined))).toBe('retry');
    expect(outcome(await bazaarVerifier(bazaarCfg, silentLogger, failingFetch).verify('coins_3000', 'token'))).toBe('retry');
  });
});

describe('Myket', () => {
  it('verifies the product purchase with the access token, and accepts a paid one', async () => {
    const sent: Sent[] = [];
    const body = { kind: 'androidpublisher#productPurchase', purchaseTime: 1492839267000, developerPayload: '', purchaseState: 0, consumptionState: 1 };
    const v = await myketVerifier(myketCfg, silentLogger, fakeFetch(200, body, sent)).verify('coins_8000', 'mk-purchase');
    expect(v).toEqual({ ok: true, orderId: null, payload: null });
    expect(sent[0].url).toBe('https://developer.myket.ir/api/partners/applications/ir.example.roadatlas/purchases/products/coins_8000/verify');
    expect(sent[0].init.method).toBe('POST');
    expect(JSON.parse(String(sent[0].init.body))).toEqual({ tokenId: 'mk-purchase' });
    expect((sent[0].init.headers as Record<string, string>)['X-Access-Token']).toBe('mk-token');
  });

  it('refuses unsuccessful and unknown purchases for good, and lets the player retry the rest', async () => {
    const check = (status: number, body: unknown) => myketVerifier(myketCfg, silentLogger, fakeFetch(status, body)).verify('coins_8000', 'token');
    expect(outcome(await check(200, { purchaseState: 1 }))).toBe('refused');
    expect(outcome(await check(404, { code: 404, messageCode: 'PurchasedSkuNotFound' }))).toBe('refused');
    expect(outcome(await check(400, { code: 400, messageCode: 'InvalidToken' }))).toBe('refused');
    expect(outcome(await check(404, { code: 404, messageCode: 'SkuIdNotFound' }))).toBe('retry');
    expect(outcome(await check(401, { code: 401, messageCode: 'Unauthorized' }))).toBe('retry');
    expect(outcome(await check(500, { code: 500, messageCode: 'InternalError' }))).toBe('retry');
    expect(outcome(await myketVerifier(myketCfg, silentLogger, failingFetch).verify('coins_8000', 'token'))).toBe('retry');
  });
});

it("tells whose a purchase is by its payload, and doesn't guess when a store sends none", () => {
  expect(purchaseOwner('bazaar', 'atlas:7', 7)).toBe('mine');
  expect(purchaseOwner('myket', 'atlas:8', 7)).toBe('other');
  expect(purchaseOwner('bazaar', null, 7)).toBe('unknown');
  expect(purchaseOwner('myket', null, 7)).toBe('unknown');
  expect(purchaseOwner('test', null, 7)).toBe('mine');
});

it('the test store takes only tokens made for testing', async () => {
  expect(await testVerifier.verify('coins_3000', 'test-123')).toMatchObject({ ok: true });
  expect(await testVerifier.verify('coins_3000', 'real-123')).toMatchObject({ ok: false });
});
