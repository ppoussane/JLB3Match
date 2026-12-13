/** Tarkib's coins: a guest's stay on the device, a signed-in player's follow their account (save.ts, wallet.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoinsResponse, CoinsSync, RunFinishResponse, UserInfo } from '../content/types';

const { coinsCall, notices, sounds } = vi.hoisted(() => ({
  coinsCall: vi.fn<(sync: CoinsSync) => Promise<CoinsResponse>>(),
  notices: [] as string[],
  sounds: [] as string[],
}));
vi.mock('./api', () => ({ api: { setToken: () => {}, coins: (sync: CoinsSync) => coinsCall(sync) } }));
vi.mock('../audio/sfx', () => ({ sfx: { coin: () => sounds.push('coin') } }));
vi.mock('../ui/notice', () => ({ showNotice: (text: string) => notices.push(text) }));

type Game = typeof import('./save') & typeof import('./wallet') & typeof import('./shop');

const user = (id: number): UserInfo => ({ id, username: `player${id}`, teamId: 1, createdAt: '2026-12-13T00:00:00.000Z' });

/** Starts the game afresh, with `stored` as the save on the device. */
async function start(stored?: object): Promise<Game> {
  vi.resetModules();
  const items = new Map<string, string>(stored ? [['matchday.save.v2', JSON.stringify(stored)]] : []);
  vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => items.set(k, v) });
  return { ...(await import('./save')), ...(await import('./wallet')), ...(await import('./shop')) };
}

/** Lets a sync (and the ones it starts after it) finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  coinsCall.mockReset();
  notices.length = 0;
  sounds.length = 0;
});

describe("Tarkib's coins", () => {
  it('stay on the device for a guest', async () => {
    const g = await start({ coins: 100 });
    expect(g.recordWin(1, 5000, 3, 40, 0).coins).toBe(55);
    expect(g.coins()).toBe(155);
    expect(g.buy(g.MATCHDAY_PACK)).toBe(false);
    expect(g.buy(g.singleOffer(g.boosterInfo('card')))).toBe(true);
    expect(g.coins()).toBe(105);
    g.syncWallet();
    await settle();
    expect(coinsCall).not.toHaveBeenCalled();
  });

  it('go into the account a guest signs in to, and each change is sent until the server has it', async () => {
    const g = await start({ coins: 120 });
    g.setAccount({ token: 'token', user: user(7) });
    expect(g.save.coins).toBe(0);
    expect(g.coins()).toBe(120);
    const [moved] = g.walletOf(7).pending;
    expect(moved).toMatchObject({ kind: 'import', delta: 120 });
    expect(moved.id).toMatch(/^[A-Za-z0-9-]{8,40}$/);

    // Offline: buying still works, and nothing is lost.
    coinsCall.mockRejectedValue(new Error('offline'));
    expect(g.buy(g.singleOffer(g.boosterInfo('card')))).toBe(true);
    await settle();
    expect(g.coins()).toBe(70);
    expect(g.walletOf(7).pending).toHaveLength(2);

    // Online again: the account had 500 from another phone.
    coinsCall.mockReset().mockImplementation(async ({ ops }) => ({ coins: 570, revision: 9, done: ops.map((o) => o.id), gifts: [] }));
    g.syncWallet();
    await settle();
    expect(coinsCall).toHaveBeenCalledTimes(1);
    expect(coinsCall.mock.calls[0][0]).toEqual({ ops: [moved, expect.objectContaining({ kind: 'spend', delta: -50, ref: 'card-1' })], seen: [] });
    expect(g.walletOf(7)).toEqual({ coins: 570, revision: 9, pending: [], seen: [] });

    // Signed out, the device has a guest's coins (none now); the account keeps its own.
    g.setAccount(null);
    expect(g.coins()).toBe(0);
    g.setAccount({ token: 'token2', user: user(7) });
    expect(g.coins()).toBe(570);
  });

  it('move in once from a device that kept them for a signed-in player before', async () => {
    const g = await start({ coins: 640, account: { token: 'token', user: user(7) }, takenGifts: { 7: [1] } });
    expect(g.save.coins).toBe(0);
    expect(g.walletOf(7).pending).toEqual([expect.objectContaining({ kind: 'import', delta: 640 })]);
    expect('takenGifts' in g.save).toBe(false);
    expect(JSON.parse(localStorage.getItem('matchday.save.v2')!)).toMatchObject({ coins: 0, wallets: { 7: { pending: [{ delta: 640 }] } } });
  });

  it("come from the server's answer for a verified win; a win it didn't hear about is sent", async () => {
    const g = await start();
    g.setAccount({ token: 'token', user: user(7) });
    const verified: RunFinishResponse = { won: true, total: 5000, stars: 2, newBest: true, bestScore: 5000, season: null, coins: { earned: 45, coins: 45, revision: 3 } };
    expect(g.recordWin(1, 5000, 2, 40, 0, verified, 'run:9').coins).toBe(45);
    expect(g.walletOf(7)).toEqual({ coins: 45, revision: 3, pending: [], seen: [] });
    // An older balance (from a sync that crossed the answer) doesn't undo it.
    g.takeBalance(7, { coins: 0, revision: 2 });
    expect(g.coins()).toBe(45);
    expect(g.recordWin(2, 4000, 1, 40, 0, null, 'level:2').coins).toBe(35);
    expect(g.walletOf(7).pending).toEqual([expect.objectContaining({ kind: 'win', delta: 35, ref: 'level:2' })]);
    expect(g.coins()).toBe(80);
  });

  it('from an admin are shown once, and the server hears they were', async () => {
    const g = await start();
    g.setAccount({ token: 'token', user: user(7) });
    const gift = { coins: 300, revision: 1, done: [], gifts: [{ id: 4, coins: 300 }] };
    coinsCall.mockResolvedValueOnce(gift).mockRejectedValueOnce(new Error('offline'));
    g.syncWallet();
    await settle();
    expect(g.walletOf(7)).toEqual({ coins: 300, revision: 1, pending: [], seen: [4] });
    expect(notices).toEqual(['You got a gift of 300 coins!']);
    // The game tells the server at its next sync (and an answer still listing the gift doesn't show it twice).
    coinsCall.mockResolvedValueOnce(gift);
    g.syncWallet();
    await settle();
    expect(coinsCall.mock.calls.map(([sync]) => sync.seen)).toEqual([[], [4], [4]]);
    expect(notices).toEqual(['You got a gift of 300 coins!']);
    expect(sounds).toEqual(['coin']);
    expect(g.walletOf(7).seen).toEqual([]);
  });
});
