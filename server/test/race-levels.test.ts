/**
 * The newer account and Road Atlas features end to end, on in-memory tables: signing in with a texted code,
 * levels made by players (rating, buying with coins, driving them), and coins bought in the stores.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthResponse, CodeChannel, CodeSent } from '@game/content/types';
import { DEFAULT_SETTINGS, type UserLevelSettings } from '@race/game/userLevels';
import { freshProgress } from '@race/net/progress';
import type { RaceBoard, RaceCreatorProfile, RaceLevelInfo, RaceLevelList, RaceLevelUnlocked, RacePurchaseResult, RaceRunResult, RaceRunStarted, RaceSaveResponse, RaceStoreInfo } from '@race/net/types';
import type { AdminPurchasesResponse, AdminRaceLevel, AdminRaceLevelsResponse } from '../src/admin-api';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import { hashPassword } from '../src/security';
import type { Messenger } from '../src/messaging';
import { adminLimits } from '../src/routes/admin';
import { codeLimits } from '../src/routes/codes';
import { limits } from '../src/routes/public';
import { raceLimits } from '../src/routes/race';
import { levelLimits } from '../src/routes/race-levels';
import { storeLimits } from '../src/routes/race-store';
import { memoryDb } from './memorydb';

const config = loadConfig({
  GAME_DIR: '/nonexistent',
  RACE_DIR: '/nonexistent',
  ADMIN_DIR: '/nonexistent',
  UPLOAD_DIR: '/tmp/race-test-uploads',
  RACE_TEST_PURCHASES: '1',
});
let mem = memoryDb();
let clock = new Date('2026-12-01T12:00:00.000Z');
let base = '';
let close: () => Promise<void>;
/** Codes the server "sent", newest last. */
let sent: { channel: CodeChannel; to: string; code: string }[] = [];
const messenger: Messenger = {
  async sendCode(channel, to, code) {
    sent.push({ channel, to, code });
  },
  delivers: () => true,
};

beforeAll(async () => {
  const { rowsFrom } = await import('./helpers');
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  const db = new Proxy({} as typeof mem.db, {
    get: (_t, key) => {
      const v = (mem.db as unknown as Record<string | symbol, unknown>)[key];
      return typeof v === 'function' ? v.bind(mem.db) : v;
    },
  });
  const app = createApp({ db, config, content, log: silentLogger, now: () => clock, messenger });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(() => close());

beforeEach(() => {
  mem = memoryDb();
  sent = [];
  clock = new Date('2026-12-01T12:00:00.000Z');
  for (const l of [
    ...Object.values(limits),
    ...Object.values(raceLimits),
    ...Object.values(codeLimits),
    ...Object.values(levelLimits),
    ...Object.values(storeLimits),
    ...Object.values(adminLimits),
  ])
    l.clear();
});

const later = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};

async function call<T = Record<string, unknown>>(method: string, url: string, body?: unknown, token?: string): Promise<{ status: number; body: T }> {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

let phones = 0;

/** Makes an account with a code texted to a number of its own, and returns its token. Its code stays out of `sent`. */
async function signUp(username: string): Promise<string> {
  const to = `+98912${7000000 + ++phones}`;
  const asked = await askCode('sms', to);
  expect(asked.status).toBe(200);
  // Sign-ups may run at once: take this number's code.
  const [{ code }] = sent.splice(sent.findIndex((m) => m.to === to), 1);
  const res = await call<AuthResponse>('POST', '/api/auth/verify', { channel: 'sms', to, code, challenge: asked.body.challenge, username });
  expect(res.status).toBe(201);
  return res.body.token;
}

/** Puts `bank` coins in a player's cloud save. */
async function giveCoins(token: string, bank: number): Promise<void> {
  const now = await call<RaceSaveResponse>('GET', '/api/race/save', undefined, token);
  const res = await call('PUT', '/api/race/save', { progress: { ...(now.body.progress ?? freshProgress()), bank }, revision: now.body.revision }, token);
  expect(res.status).toBe(200);
}

const bankOf = async (token: string) => (await call<RaceSaveResponse>('GET', '/api/race/save', undefined, token)).body.progress?.bank ?? 0;

const settings = (over: Partial<UserLevelSettings> = {}): UserLevelSettings => ({ ...DEFAULT_SETTINGS, theme: 'tehran', seed: 4242, ...over });

async function makeLevel(token: string, name: string, price = 300, over: Partial<UserLevelSettings> = {}): Promise<RaceLevelInfo> {
  const res = await call<RaceLevelInfo>('POST', '/api/race/levels', { name, price, settings: settings(over) }, token);
  expect(res.status).toBe(201);
  return res.body;
}

async function drive(token: string, levelId: string, distance: number, seconds = 120) {
  const start = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId, carId: 'toyota-corolla-cross' }, token);
  expect(start.status).toBe(201);
  later(seconds);
  return call<RaceRunResult>('POST', `/api/race/runs/${start.body.runId}/finish`, { distance, coins: 20, reason: 'fuel' }, token);
}

/** Asks for a code; the challenge comes back with it (only this device has it). Errors bring a message instead. */
async function askCode(channel: CodeChannel, to: string) {
  return call<CodeSent & { error?: string; message?: string; retryAfter?: number }>('POST', '/api/auth/code', { channel, to });
}

describe('signing in with a code', () => {
  it('make an account from a texted code, then sign in to it again', async () => {
    const asked = await askCode('sms', '  0912 000 1111 ');
    expect(asked.status).toBe(200);
    expect(asked.body).toEqual({ to: '+989120001111', challenge: expect.stringMatching(/^[\w-]{24}$/), expiresIn: 600, resendIn: 60 });
    const challenge = asked.body.challenge;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: 'sms', to: '+989120001111' });
    expect(mem.codes[0].code_hash).not.toContain(sent[0].code);
    expect(mem.codes[0].challenge_hash).not.toContain(challenge);

    // A new number needs a username; the code stays good meanwhile, however many tries that takes.
    const noName = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120001111', code: sent[0].code, challenge });
    expect(noName.status).toBe(409);
    expect(noName.body.error).toBe('username_required');
    await signUp('taken_name');
    for (let i = 0; i < 5; i++) {
      const taken = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120001111', code: sent[0].code, challenge, username: 'Taken_Name' });
      expect(taken.body.error).toBe('username_taken');
    }
    const made = await call<AuthResponse>('POST', '/api/auth/verify', { channel: 'sms', to: '09120001111', code: sent[0].code, challenge, username: 'text_rider' });
    expect(made.status).toBe(201);
    expect(made.body.user).toMatchObject({ username: 'text_rider', teamId: null });
    expect(mem.users.find((u) => u.username === 'text_rider')).toMatchObject({ phone: '+989120001111', email: null });
    expect((await call('GET', '/api/me', undefined, made.body.token)).status).toBe(200);

    // A code works once.
    const reused = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120001111', code: sent[0].code, challenge });
    expect(reused.body.error).toBe('code_expired');

    // The same number signs in to the same account, without a username.
    later(61);
    const next = await askCode('sms', '+989120001111');
    expect(next.body.challenge).not.toBe(challenge);
    const again = await call<AuthResponse>('POST', '/api/auth/verify', { channel: 'sms', to: '+989120001111', code: sent[1].code, challenge: next.body.challenge });
    expect(again.status).toBe(200);
    expect(again.body.user.id).toBe(made.body.user.id);
  });

  it('read Iranian mobile numbers in any form, Persian digits too, and text no other numbers', async () => {
    const asked = await askCode('sms', '۰۹۱۲ ۳۴۵ ۶۷۸۹');
    expect(asked.status).toBe(200);
    expect(asked.body.to).toBe('+989123456789');
    const made = await call<AuthResponse>('POST', '/api/auth/verify', {
      channel: 'sms',
      to: '+98 912 345 6789',
      code: sent[0].code,
      challenge: asked.body.challenge,
      username: 'sms_rider',
    });
    expect(made.status).toBe(201);
    expect(mem.users.find((u) => u.username === 'sms_rider')?.phone).toBe('+989123456789');
    later(61);
    const back = await askCode('sms', '9123456789');
    expect(sent[1].to).toBe('+989123456789');
    const in2 = await call<AuthResponse>('POST', '/api/auth/verify', { channel: 'sms', to: '00989123456789', code: sent[1].code, challenge: back.body.challenge });
    expect(in2.body.user.id).toBe(made.body.user.id);
    expect((await askCode('sms', '0212345678')).status).toBe(400);
    expect((await askCode('sms', 'not-a-number')).status).toBe(400);
    // Texts abroad cost more and invite SMS fraud. (This server has no Google sign-in to offer those players.)
    const abroad = await askCode('sms', '+44 7700 900123');
    expect(abroad.status).toBe(400);
    expect(abroad.body.message).toBe('Codes by text message go to Iranian mobile numbers only.');
    expect(sent).toHaveLength(2);
  });

  it('answer in Persian when the game asks in Persian, and in English otherwise', async () => {
    const ask = (lang: string) =>
      fetch(`${base}/api/auth/code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept-language': lang },
        body: JSON.stringify({ channel: 'sms', to: '09121234567' }),
      }).then(async (res) => ({ status: res.status, body: (await res.json()) as { message?: string } }));
    expect((await ask('fa')).status).toBe(200);
    const fa = await ask('fa');
    expect(fa.status).toBe(429);
    expect(fa.body.message).toBe('همین الان یک کد فرستادیم. تا ۶۰ ثانیه‌ی دیگر می‌توانی کد تازه بخواهی.');
    expect((await ask('en')).body.message).toBe('A code was just sent. You can ask for another one in 60 s.');
    const abroad = await fetch(`${base}/api/auth/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept-language': 'fa' },
      body: JSON.stringify({ channel: 'sms', to: '+447700900123' }),
    }).then((res) => res.json() as Promise<{ message: string }>);
    expect(abroad.message).toBe('کد پیامکی فقط به شماره‌های موبایل ایرانی فرستاده می‌شود.');
  });

  it('wait between codes, and stop guessing after a few wrong tries', async () => {
    const asked = await askCode('sms', '+989120002222');
    const challenge = asked.body.challenge;
    const soon = await askCode('sms', '+989120002222');
    expect(soon.status).toBe(429);
    expect(soon.body.retryAfter).toBe(60);

    const wrong = sent[0].code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const res = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120002222', code: wrong, challenge, username: 'guesser' });
      expect(res.body.error).toBe('bad_code');
    }
    const locked = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120002222', code: sent[0].code, challenge, username: 'guesser' });
    expect(locked.body.error).toBe('code_expired');

    // A new code works, until it expires.
    later(61);
    const fresh = await askCode('sms', '+989120002222');
    later(11 * 60);
    const late = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120002222', code: sent[1].code, challenge: fresh.body.challenge, username: 'guesser' });
    expect(late.body.error).toBe('code_expired');
  });

  it('count tries sent all at once against the limit', async () => {
    mem.db.ioDelay = 5;
    const { body } = await askCode('sms', '+989120003333');
    const wrong = sent[0].code === '000000' ? '111111' : '000000';
    const tries = await Promise.all(
      Array.from({ length: 12 }, () => call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120003333', code: wrong, challenge: body.challenge, username: 'rusher' })),
    );
    expect(tries.filter((t) => t.body.error === 'bad_code')).toHaveLength(5);
    expect(tries.filter((t) => t.body.error === 'code_expired')).toHaveLength(7);
    expect(mem.codes[0].attempts).toBe(5);
  });

  it("need the code's challenge, so nobody else can use up the tries of a code sent to you", async () => {
    // Someone asks for a code for your number and guesses: those tries count against their code only.
    const theirs = await askCode('sms', '+989120004444');
    const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
    for (let i = 0; i < 6; i++) {
      await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120004444', code: wrong(sent[0].code), challenge: theirs.body.challenge, username: 'thief' });
    }
    later(61);
    const mine = await askCode('sms', '+989120004444');
    for (let i = 0; i < 6; i++) {
      await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120004444', code: wrong(sent[1].code), challenge: theirs.body.challenge, username: 'thief' });
    }
    // The right code with another challenge, or none, doesn't sign in.
    const borrowed = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120004444', code: sent[1].code, challenge: theirs.body.challenge, username: 'thief' });
    expect(borrowed.body.error).toBe('code_expired');
    const bare = await call('POST', '/api/auth/verify', { channel: 'sms', to: '+989120004444', code: sent[1].code, username: 'thief' });
    expect(bare.status).toBe(400);
    const made = await call<AuthResponse>('POST', '/api/auth/verify', { channel: 'sms', to: '+989120004444', code: sent[1].code, challenge: mine.body.challenge, username: 'victim' });
    expect(made.status).toBe(201);
  });

  it('send one code when two requests for a number come at once, and ten a day at most', async () => {
    mem.db.ioDelay = 5;
    const both = await Promise.all([askCode('sms', '+989120005555'), askCode('sms', '+989120005555')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(sent).toHaveLength(1);

    // (The limit per network runs on real time: this is about the number's own limits.)
    for (let i = 1; i < 10; i++) {
      later(i % 5 === 0 ? 3600 : 61);
      codeLimits.send.clear();
      expect((await askCode('sms', '+989120005555')).status).toBe(200);
    }
    later(3600);
    codeLimits.send.clear();
    const more = await askCode('sms', '+989120005555');
    expect(more.status).toBe(429);
    expect(more.body.message).toMatch(/today/);
    later(24 * 3600);
    codeLimits.send.clear();
    expect((await askCode('sms', '+989120005555')).status).toBe(200);
  });

  it("refuse to start with an SMS provider it doesn't know, rather than quietly log the codes", async () => {
    const { createMessenger } = await import('../src/messaging');
    const { ConfigError } = await import('../src/config');
    expect(() => createMessenger({ ...config, smsProvider: 'kavenegr' }, silentLogger)).toThrow(ConfigError);
    expect(createMessenger({ ...config, smsProvider: 'log' }, silentLogger).delivers('sms')).toBe(false);
  });

  it("don't count a code that couldn't be sent", async () => {
    const failing = messenger.sendCode;
    const { MessagingError } = await import('../src/messaging');
    messenger.sendCode = async () => {
      throw new MessagingError('The SMS provider is down.');
    };
    try {
      const res = await call('POST', '/api/auth/code', { channel: 'sms', to: '+989120006666' });
      expect(res.status).toBe(503);
      expect(res.body.error).toBe('send_failed');
      expect(mem.codes).toHaveLength(0);
    } finally {
      messenger.sendCode = failing;
    }
    expect((await call('POST', '/api/auth/code', { channel: 'sms', to: '+989120006666' })).status).toBe(200);
  });
});

describe("players' levels", () => {
  it('make one from settings, and keep its settings within the rules', async () => {
    const maker = await signUp('maker');
    expect((await call('POST', '/api/race/levels', { name: 'Hills', price: 300, settings: settings() })).status).toBe(401);
    const level = await makeLevel(maker, '  Tehran   Nights ', 500, { hills: 9, mud: true, gravity: 'low' });
    expect(level).toMatchObject({ id: 'u1', name: 'Tehran Nights', price: 500, status: 'published', rating: 0, ratings: 0, mine: true, unlocked: true });
    expect(level.settings.hills).toBe(1.6);
    expect(level.settings).toMatchObject({ mud: true, gravity: 'low', theme: 'tehran' });

    const bad = (body: Record<string, unknown>) => call('POST', '/api/race/levels', { name: 'Fine name', price: 300, settings: settings(), ...body }, maker);
    expect((await bad({ name: 'x' })).status).toBe(400);
    expect((await bad({ price: 301 })).status).toBe(400);
    expect((await bad({ settings: { ...settings(), theme: 'moon' } })).status).toBe(400);

    // Five a day.
    for (let i = 2; i <= 5; i++) await makeLevel(maker, `Road ${i}`);
    const sixth = await call('POST', '/api/race/levels', { name: 'Road 6', price: 300, settings: settings() }, maker);
    expect(sixth.status).toBe(429);
    later(25 * 3600);
    expect((await call('POST', '/api/race/levels', { name: 'Road 6', price: 300, settings: settings() }, maker)).status).toBe(201);
  });

  it('list the best rated first, the newest, and your own', async () => {
    const maker = await signUp('maker');
    const fans = await Promise.all(['fan_a', 'fan_b', 'fan_c'].map((n) => signUp(n)));
    const first = await makeLevel(maker, 'Plain road', 100);
    const second = await makeLevel(maker, 'Great road', 100);
    const third = await makeLevel(maker, 'One vote road', 100);
    for (const fan of fans) {
      await giveCoins(fan, 1000);
      for (const l of [first, second]) {
        expect((await call('POST', `/api/race/levels/${l.id}/unlock`, { price: l.price }, fan)).status).toBe(200);
        await drive(fan, l.id, 300);
      }
    }
    for (const fan of fans) {
      await call('POST', `/api/race/levels/${second.id}/rate`, { stars: 5 }, fan);
      await call('POST', `/api/race/levels/${first.id}/rate`, { stars: 3 }, fan);
    }
    // A single 5-star vote doesn't beat three of them.
    await call('POST', `/api/race/levels/${third.id}/unlock`, { price: third.price }, fans[0]);
    await drive(fans[0], third.id, 300);
    await call('POST', `/api/race/levels/${third.id}/rate`, { stars: 5 }, fans[0]);

    const top = await call<RaceLevelList>('GET', '/api/race/levels?sort=top');
    expect(top.status).toBe(200);
    expect(top.body.total).toBe(3);
    expect(top.body.levels.map((l) => [l.name, l.rating, l.ratings])).toEqual([
      ['Great road', 5, 3],
      ['One vote road', 5, 1],
      ['Plain road', 3, 3],
    ]);
    expect(top.body.levels[0]).toMatchObject({ creator: { username: 'maker' }, mine: false, unlocked: false, earned: 0, plays: 3 });

    const newest = await call<RaceLevelList>('GET', '/api/race/levels?sort=new&limit=2');
    expect(newest.body.levels.map((l) => l.name)).toEqual(['One vote road', 'Great road']);
    expect(newest.body.total).toBe(3);

    const forFan = await call<RaceLevelList>('GET', '/api/race/levels?sort=top', undefined, fans[1]);
    expect(forFan.body.levels.map((l) => [l.unlocked, l.myRating])).toEqual([
      [true, 5],
      [false, null],
      [true, 3],
    ]);
    const bought = await call<RaceLevelList>('GET', '/api/race/levels?sort=bought', undefined, fans[1]);
    expect(bought.body.levels.map((l) => l.name)).toEqual(['Great road', 'Plain road']);

    const mine = await call<RaceLevelList>('GET', '/api/race/levels?sort=mine', undefined, maker);
    expect(mine.body.levels).toHaveLength(3);
    expect(mine.body.levels.find((l) => l.name === 'Great road')).toMatchObject({ mine: true, earned: 150, unlocks: 3 });
    expect((await call('GET', '/api/race/levels?sort=mine')).status).toBe(401);
  });

  it('take the price from the buyer, give the creator half, and charge only once', async () => {
    const maker = await signUp('maker');
    const buyer = await signUp('buyer');
    const level = await makeLevel(maker, 'Pricey hills', 800);

    const poor = await call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, buyer);
    expect(poor.status).toBe(409);
    expect(poor.body).toMatchObject({ error: 'not_enough_coins', need: 800, have: 0 });

    await giveCoins(buyer, 1000);
    await giveCoins(maker, 50);
    const bought = await call<RaceLevelUnlocked>('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, buyer);
    expect(bought.status).toBe(200);
    expect(bought.body.level).toMatchObject({ id: level.id, unlocked: true, unlocks: 1 });
    expect(bought.body.save.progress?.bank).toBe(200);
    expect(await bankOf(buyer)).toBe(200);
    expect(await bankOf(maker)).toBe(450);
    expect(mem.wallet.map((w) => [w.kind, w.delta])).toEqual([
      ['level_unlock', -800],
      ['level_earning', 400],
    ]);

    // Asking again (an answer that got lost) costs nothing.
    const again = await call<RaceLevelUnlocked>('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, buyer);
    expect(again.status).toBe(200);
    expect(again.body.save.progress?.bank).toBe(200);
    expect(mem.wallet).toHaveLength(2);

    // A device that saved from before the purchase has to merge: the server's coins win the conflict.
    const stale = await call('PUT', '/api/race/save', { progress: { ...freshProgress(), bank: 1000 }, revision: 1 }, buyer);
    expect(stale.status).toBe(409);

    expect((await call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, maker)).body.error).toBe('own_level');
    expect((await call('POST', '/api/race/levels/u99/unlock', { price: 300 }, buyer)).status).toBe(404);
  });

  it('charge only the price the buyer was shown', async () => {
    const maker = await signUp('maker');
    const buyer = await signUp('buyer');
    const level = await makeLevel(maker, 'Cheap at first', 100);
    await giveCoins(buyer, 5000);
    // The creator raises the price after the buyer's list loaded.
    expect((await call('PUT', `/api/race/levels/${level.id}`, { price: 2000 }, maker)).status).toBe(200);
    const changed = await call<{ error: string; message: string; level: RaceLevelInfo }>('POST', `/api/race/levels/${level.id}/unlock`, { price: 100 }, buyer);
    expect(changed.status).toBe(409);
    expect(changed.body.error).toBe('price_changed');
    expect(changed.body.message).toMatch(/2,000 coins/);
    expect(changed.body.level).toMatchObject({ id: level.id, price: 2000, unlocked: false });
    expect(await bankOf(buyer)).toBe(5000);
    expect(mem.wallet).toHaveLength(0);
    // Seen and accepted: now it's charged.
    const bought = await call<RaceLevelUnlocked>('POST', `/api/race/levels/${level.id}/unlock`, { price: 2000 }, buyer);
    expect(bought.status).toBe(200);
    expect(await bankOf(buyer)).toBe(3000);
    expect((await call('POST', `/api/race/levels/${level.id}/unlock`, {}, buyer)).status).toBe(400);
  });

  it('keep to the daily limit when levels are made all at once', async () => {
    mem.db.ioDelay = 5;
    const maker = await signUp('maker');
    const made = await Promise.all(
      Array.from({ length: 8 }, (_, i) => call<RaceLevelInfo>('POST', '/api/race/levels', { name: `Rush road ${i + 1}`, price: 100, settings: settings({ seed: 100 + i }) }, maker)),
    );
    expect(made.filter((r) => r.status === 201)).toHaveLength(5);
    expect(made.filter((r) => r.status === 429)).toHaveLength(3);
    expect(mem.levels).toHaveLength(5);
  });

  it('let only the creator and buyers drive one, and rank its runs', async () => {
    const maker = await signUp('maker');
    const buyer = await signUp('buyer');
    const level = await makeLevel(maker, 'Rasht rain', 100, { theme: 'rasht' });
    expect((await call('POST', '/api/race/runs', { levelId: level.id, carId: 'toyota-corolla-cross' }, buyer)).status).toBe(404);
    expect((await drive(maker, level.id, 500)).body).toEqual({ best: 500, newBest: true, rank: 1 });

    await giveCoins(buyer, 100);
    await call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, buyer);
    expect((await drive(buyer, level.id, 800)).body).toEqual({ best: 800, newBest: true, rank: 1 });
    const board = await call<RaceBoard>('GET', `/api/race/leaderboard/${level.id}`, undefined, maker);
    expect(board.body.rows.map((r) => [r.rank, r.username, r.distance])).toEqual([
      [1, 'buyer', 800],
      [2, 'maker', 500],
    ]);
    expect(board.body.me).toMatchObject({ rank: 2 });
    expect(mem.levels[0].plays).toBe(2);
    expect((await call('GET', '/api/race/leaderboard/u77')).status).toBe(404);
  });

  it('take ratings only from players who finished a run, and change them', async () => {
    const maker = await signUp('maker');
    const rater = await signUp('rater');
    const level = await makeLevel(maker, 'Shiraz sun', 100, { theme: 'shiraz' });
    await giveCoins(rater, 100);
    await call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, rater);
    expect((await call('POST', `/api/race/levels/${level.id}/rate`, { stars: 4 }, rater)).body.error).toBe('not_played');
    await drive(rater, level.id, 200);
    expect((await call('POST', `/api/race/levels/${level.id}/rate`, { stars: 6 }, rater)).status).toBe(400);
    const rated = await call<RaceLevelInfo>('POST', `/api/race/levels/${level.id}/rate`, { stars: 4 }, rater);
    expect(rated.body).toMatchObject({ rating: 4, ratings: 1, myRating: 4 });
    const changed = await call<RaceLevelInfo>('POST', `/api/race/levels/${level.id}/rate`, { stars: 2 }, rater);
    expect(changed.body).toMatchObject({ rating: 2, ratings: 1, myRating: 2 });
    await drive(maker, level.id, 200);
    expect((await call('POST', `/api/race/levels/${level.id}/rate`, { stars: 5 }, maker)).body.error).toBe('own_level');
  });

  it('let the creator hide one: buyers keep it, the lists drop it', async () => {
    const maker = await signUp('maker');
    const buyer = await signUp('buyer');
    const other = await signUp('other');
    const level = await makeLevel(maker, 'Secret road', 100);
    await giveCoins(buyer, 100);
    await call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, buyer);

    expect((await call('PUT', `/api/race/levels/${level.id}`, { status: 'hidden' }, buyer)).status).toBe(404);
    const hidden = await call<RaceLevelInfo>('PUT', `/api/race/levels/${level.id}`, { status: 'hidden', name: 'Secret road 2', price: 200 }, maker);
    expect(hidden.body).toMatchObject({ status: 'hidden', name: 'Secret road 2', price: 200 });
    expect((await call<RaceLevelList>('GET', '/api/race/levels')).body.levels).toHaveLength(0);
    expect((await call('GET', `/api/race/levels/${level.id}`, undefined, other)).status).toBe(404);
    expect((await call('GET', `/api/race/levels/${level.id}`, undefined, buyer)).status).toBe(200);
    expect((await drive(buyer, level.id, 300)).status).toBe(200);
    await giveCoins(other, 500);
    expect((await call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, other)).status).toBe(404);
    expect((await call('PUT', `/api/race/levels/${level.id}`, { status: 'removed' }, maker)).status).toBe(400);
  });
});

describe("creators' profiles", () => {
  it('show who made the levels, their listed ones best rated first, and how those have done', async () => {
    const maker = await signUp('maker');
    const fan = await signUp('fan');
    const plain = await makeLevel(maker, 'Plain road', 100);
    const good = await makeLevel(maker, 'Good road', 100);
    const hidden = await makeLevel(maker, 'Hidden road', 100);
    await call('PUT', `/api/race/levels/${hidden.id}`, { status: 'hidden' }, maker);
    await giveCoins(fan, 1000);
    for (const l of [plain, good]) {
      expect((await call('POST', `/api/race/levels/${l.id}/unlock`, { price: l.price }, fan)).status).toBe(200);
      await drive(fan, l.id, 300);
    }
    await call('POST', `/api/race/levels/${good.id}/rate`, { stars: 5 }, fan);
    await call('POST', `/api/race/levels/${plain.id}/rate`, { stars: 2 }, fan);

    const makerId = mem.users.find((u) => u.username === 'maker')!.id;
    const profile = await call<RaceCreatorProfile>('GET', `/api/race/creators/${makerId}`);
    expect(profile.status).toBe(200);
    expect(profile.body.creator).toEqual({ id: makerId, username: 'maker', since: '2026-12-01T12:00:00.000Z' });
    expect(profile.body.levels.map((l) => [l.name, l.unlocked])).toEqual([
      ['Good road', false],
      ['Plain road', false],
    ]);
    expect(profile.body.stats).toEqual({ levels: 2, plays: 2, unlocks: 2, rating: 3.5, ratings: 2 });
    // Signed in, the viewer sees what they bought.
    const forFan = await call<RaceCreatorProfile>('GET', `/api/race/creators/${makerId}`, undefined, fan);
    expect(forFan.body.levels.map((l) => l.unlocked)).toEqual([true, true]);

    expect((await call('GET', '/api/race/creators/999')).status).toBe(404);
    expect((await call('GET', '/api/race/creators/maker')).status).toBe(404);
    mem.users.find((u) => u.id === makerId)!.banned = 1;
    expect((await call('GET', `/api/race/creators/${makerId}`)).status).toBe(404);
  });
});

describe('coins from the stores', () => {
  it('list the packs and the stores this server can check', async () => {
    const res = await call<RaceStoreInfo>('GET', '/api/race/store');
    expect(res.status).toBe(200);
    expect(res.body.stores).toEqual(['test']);
    expect(res.body.packs.map((p) => p.id)).toContain('coins_20000');
  });

  it('add a checked purchase once, to the account that made it', async () => {
    const buyer = await signUp('buyer');
    await giveCoins(buyer, 120);
    const body = { store: 'test', productId: 'coins_8000', purchaseToken: 'test-abc123' };
    expect((await call('POST', '/api/race/purchases', body)).status).toBe(401);
    const bought = await call<RacePurchaseResult>('POST', '/api/race/purchases', body, buyer);
    expect(bought.status).toBe(200);
    expect(bought.body).toMatchObject({ coins: 8000, already: false });
    expect(bought.body.save.progress?.bank).toBe(8120);
    expect(bought.body.save.revision).toBe(2);
    expect(mem.purchases[0]).toMatchObject({ store: 'test', product_id: 'coins_8000', coins: 8000 });
    expect(mem.purchases[0].token_hash).not.toBe('test-abc123');
    expect(mem.wallet.map((w) => [w.kind, w.delta, w.ref])).toEqual([['purchase', 8000, 'test:1']]);

    // The app sends it again (it didn't hear back): counted once.
    const again = await call<RacePurchaseResult>('POST', '/api/race/purchases', body, buyer);
    expect(again.body).toMatchObject({ coins: 0, already: true });
    expect(await bankOf(buyer)).toBe(8120);

    const thief = await signUp('thief');
    const stolen = await call('POST', '/api/race/purchases', body, thief);
    expect(stolen.status).toBe(409);
    expect(stolen.body.error).toBe('purchase_used');
  });

  it("refuse purchases the store doesn't confirm, and unknown packs or stores", async () => {
    const buyer = await signUp('buyer');
    const fake = await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_3000', purchaseToken: 'made-up' }, buyer);
    expect(fake.status).toBe(422);
    expect(fake.body.error).toBe('purchase_invalid');
    expect((await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_1', purchaseToken: 'test-1234' }, buyer)).status).toBe(400);
    const bazaar = await call('POST', '/api/race/purchases', { store: 'bazaar', productId: 'coins_3000', purchaseToken: 'test-1234' }, buyer);
    expect(bazaar.status).toBe(503);
    expect(bazaar.body.error).toBe('store_unavailable');
    expect(await bankOf(buyer)).toBe(0);
  });
});

describe('Road Atlas in the admin panel', () => {
  async function adminToken(): Promise<string> {
    mem.admins.push({ id: 1, username: 'boss', password_hash: await hashPassword('admin-secret-1'), created_at: clock, last_login_at: null });
    const res = await call<{ token: string }>('POST', '/api/admin/login', { username: 'boss', password: 'admin-secret-1' });
    expect(res.status).toBe(200);
    return res.body.token;
  }

  it("list players' levels, remove one for everyone, and put it back", async () => {
    const maker = await signUp('maker');
    const buyer = await signUp('buyer');
    const plain = await makeLevel(maker, 'Plain road', 100);
    const rude = await makeLevel(maker, 'Rude name', 100, { theme: 'jungle' });
    await giveCoins(buyer, 100);
    await call('POST', `/api/race/levels/${rude.id}/unlock`, { price: rude.price }, buyer);
    const admin = await adminToken();
    expect((await call('GET', '/api/admin/race/levels', undefined, buyer)).status).toBe(401);

    const all = await call<AdminRaceLevelsResponse>('GET', '/api/admin/race/levels', undefined, admin);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    expect(all.body.levels[0]).toMatchObject({ id: 2, gameId: 'u2', name: 'Rude name', creator: { username: 'maker', banned: false }, unlocks: 1, earned: 50 });
    expect(all.body.levels[0].settings.theme).toBe('jungle');
    expect((await call<AdminRaceLevelsResponse>('GET', '/api/admin/race/levels?search=rude', undefined, admin)).body.levels.map((l) => l.id)).toEqual([2]);
    expect((await call<AdminRaceLevelsResponse>('GET', '/api/admin/race/levels?search=u1', undefined, admin)).body.levels.map((l) => l.id)).toEqual([1]);
    expect((await call<AdminRaceLevelsResponse>('GET', '/api/admin/race/levels?search=MAKER', undefined, admin)).body.total).toBe(2);

    const removed = await call<{ level: AdminRaceLevel }>('PUT', `/api/admin/race/levels/${rude.id}`, { status: 'removed' }, admin);
    expect(removed.status).toBe(200);
    expect(removed.body.level.status).toBe('removed');
    // Gone for everyone, the buyer and the creator too.
    expect((await call('GET', `/api/race/levels/${rude.id}`, undefined, buyer)).status).toBe(404);
    expect((await call('POST', '/api/race/runs', { levelId: rude.id, carId: 'toyota-corolla-cross' }, maker)).status).toBe(404);
    expect((await call<RaceLevelList>('GET', '/api/race/levels?sort=mine', undefined, maker)).body.levels.map((l) => l.id)).toEqual([plain.id]);
    expect((await call('PUT', `/api/race/levels/${rude.id}`, { status: 'published' }, maker)).status).toBe(404);
    expect((await call<AdminRaceLevelsResponse>('GET', '/api/admin/race/levels?status=removed', undefined, admin)).body.levels.map((l) => l.id)).toEqual([2]);

    await call('PUT', `/api/admin/race/levels/${rude.id}`, { status: 'published' }, admin);
    expect((await call('GET', `/api/race/levels/${rude.id}`, undefined, buyer)).status).toBe(200);
    expect((await call('PUT', `/api/admin/race/levels/${rude.id}`, { status: 'gone' }, admin)).status).toBe(400);
    expect((await call('PUT', '/api/admin/race/levels/99', { status: 'removed' }, admin)).status).toBe(404);
  });

  it('list the coins bought, per store, and keep them when an account goes', async () => {
    const a = await signUp('buyer_a');
    const b = await signUp('buyer_b');
    await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_3000', purchaseToken: 'test-one' }, a);
    await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_20000', purchaseToken: 'test-two', orderId: 'GPA.1' }, b);
    const admin = await adminToken();
    const list = await call<AdminPurchasesResponse>('GET', '/api/admin/race/purchases', undefined, admin);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(2);
    expect(list.body.purchases.map((x) => [x.user?.username, x.productId, x.coins])).toEqual([
      ['buyer_b', 'coins_20000', 20000],
      ['buyer_a', 'coins_3000', 3000],
    ]);
    expect(list.body.stores).toEqual([{ store: 'test', purchases: 2, coins: 23000 }]);
    expect((await call<AdminPurchasesResponse>('GET', '/api/admin/race/purchases?store=bazaar', undefined, admin)).body.total).toBe(0);
    mem.purchases[0].user_id = null;
    const after = await call<AdminPurchasesResponse>('GET', '/api/admin/race/purchases?limit=1&offset=1', undefined, admin);
    expect(after.body.purchases).toEqual([expect.objectContaining({ user: null, productId: 'coins_3000' })]);
  });
});
