/**
 * The newer account and Road Atlas features end to end, on in-memory tables: signing in with a texted code,
 * levels made by players (rating, buying with coins, driving them), and coins bought in the stores.
 */
import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthResponse, CodeChannel, CodeSent } from '@game/content/types';
import { DEFAULT_SETTINGS, type UserLevelSettings } from '@race/game/userLevels';
import { CHALLENGE_REQUEST_DAYS } from '@race/net/challengeRules';
import { freshProgress } from '@race/net/progress';
import type {
  RaceBoard,
  RaceChallenge,
  RaceChallengeLevels,
  RaceChallengeList,
  RaceChallengePlayers,
  RaceCreatorProfile,
  RaceLevelInfo,
  RaceLevelList,
  RaceLevelUnlocked,
  RaceNotificationList,
  RaceNotificationsUnread,
  RacePurchaseResult,
  RaceRunResult,
  RaceRunStarted,
  RaceSaveResponse,
  RaceStoreInfo,
} from '@race/net/types';
import type { AdminPurchasesResponse, AdminRaceLevel, AdminRaceLevelsResponse } from '../src/admin-api';
import { createApp } from '../src/app';
import { settleDueChallenges } from '../src/challenges';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import { Pusher, pushMessage, PUSH_PER_HOUR, type PushMessage, type PushResult, type PushSend } from '../src/push';
import { hashPassword } from '../src/security';
import type { Messenger } from '../src/messaging';
import { adminLimits } from '../src/routes/admin';
import { challengeLimits } from '../src/routes/race-challenges';
import { MAX_PUSH_DEVICES, pushLimits } from '../src/routes/race-push';
import { codeLimits } from '../src/routes/codes';
import { limits } from '../src/routes/public';
import { raceLimits } from '../src/routes/race';
import { MAX_PASSED } from '../src/notifications';
import { levelLimits } from '../src/routes/race-levels';
import { storeLimits } from '../src/routes/race-store';
import { memoryDb } from './memorydb';

/** The server's key pair for alerts by web push, as npm run push-keys makes it. */
const vapid = (() => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' });
  return {
    VAPID_PUBLIC_KEY: Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, 'base64url'), Buffer.from(pub.y!, 'base64url')]).toString('base64url'),
    VAPID_PRIVATE_KEY: privateKey.export({ format: 'jwk' }).d!,
    VAPID_SUBJECT: 'https://example.com',
  };
})();

const config = loadConfig({
  ...vapid,
  GAME_DIR: '/nonexistent',
  RACE_DIR: '/nonexistent',
  ADMIN_DIR: '/nonexistent',
  UPLOAD_DIR: '/tmp/race-test-uploads',
  RACE_TEST_PURCHASES: '1',
  SMS_SIGN_IN: '1',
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
    ...Object.values(challengeLimits),
    ...Object.values(pushLimits),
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

describe('challenges between players', () => {
  type Answer = RaceChallenge & { error?: string };
  const list = (token: string) => call<RaceChallengeList>('GET', '/api/race/challenges', undefined, token);
  const send = (token: string, body: Record<string, unknown>) => call<Answer>('POST', '/api/race/challenges', body, token);
  const answer = (token: string, id: number, action: 'accept' | 'decline' | 'cancel') => call<Answer>('POST', `/api/race/challenges/${id}/${action}`, undefined, token);
  const userId = (username: string) => mem.users.find((u) => u.username === username)!.id;
  const HOUR = 3600;

  it('dare a player to beat your best: once they accept, their first run past it wins, and the win counts', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    // Your counted best on the level is the distance to beat, so it takes one.
    expect((await send(ali, { username: 'sara', levelId: 'tehran' })).body.error).toBe('no_best');
    await drive(ali, 'tehran', 900);
    const sent = await send(ali, { username: 'SARA', levelId: 'tehran' });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({
      levelId: 'tehran',
      level: null,
      challenger: { id: userId('ali'), username: 'ali' },
      opponent: { id: userId('sara'), username: 'sara' },
      target: 900,
      status: 'pending',
      acceptedAt: null,
      best: null,
      winnerId: null,
      counted: false,
    });
    expect(new Date(sent.body.endsAt).getTime() - clock.getTime()).toBe(72 * HOUR * 1000);
    expect((await list(sara)).body.challenges.map((c) => c.id)).toEqual([sent.body.id]);

    // Only the challenged player answers.
    expect((await answer(ali, sent.body.id, 'accept')).status).toBe(404);
    const accepted = await answer(sara, sent.body.id, 'accept');
    expect(accepted.body.status).toBe('active');
    expect(new Date(accepted.body.endsAt).getTime() - clock.getTime()).toBe(24 * HOUR * 1000);

    // A run short of the target is her best so far; the next one past it wins.
    expect((await drive(sara, 'tehran', 700)).body).toEqual({ best: 700, newBest: true, rank: 2 });
    expect((await list(ali)).body.challenges[0]).toMatchObject({ status: 'active', best: 700 });
    const won = await drive(sara, 'tehran', 950);
    expect(won.body).toMatchObject({ challenges: [{ id: sent.body.id, rival: 'ali', counted: true }], wins: 1 });
    expect(won.body).not.toHaveProperty('save');
    expect((await list(ali)).body.challenges[0]).toMatchObject({ status: 'finished', best: 950, winnerId: userId('sara'), counted: true });
    // No coins: the win counts towards her total, which her profile and the leaderboards show (for the badges).
    expect(await bankOf(sara)).toBe(0);
    expect(mem.wallet).toEqual([]);
    expect((await list(sara)).body.wins).toBe(1);
    expect((await list(ali)).body.wins).toBe(0);
    expect((await call<RaceCreatorProfile>('GET', `/api/race/creators/${userId('sara')}`)).body.wins).toBe(1);
    const board = await call<RaceBoard>('GET', '/api/race/leaderboard/tehran', undefined, ali);
    expect(board.body.rows.map((r) => [r.username, r.wins])).toEqual([
      ['sara', 1],
      ['ali', 0],
    ]);
    expect(board.body.me).toMatchObject({ username: 'ali', wins: 0 });
  });

  it('give the challenger the win when the day runs out, and let requests nobody answers lapse', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const reza = await signUp('reza');
    await drive(ali, 'tehran', 900);
    const a = await send(ali, { username: 'sara', levelId: 'tehran' });
    const b = await send(ali, { username: 'reza', levelId: 'tehran' });
    await answer(sara, a.body.id, 'accept');
    await drive(sara, 'tehran', 900); // level with it isn't past it
    later(24 * HOUR);
    // Too late now.
    expect((await drive(sara, 'tehran', 2000)).body.challenges).toBeUndefined();
    const mine = await list(ali);
    expect(mine.body.challenges.find((c) => c.id === a.body.id)).toMatchObject({ status: 'finished', best: 900, winnerId: userId('ali'), counted: true });
    expect(mine.body.wins).toBe(1);
    expect(mine.body.challenges.find((c) => c.id === b.body.id)?.status).toBe('pending');

    later(48 * HOUR);
    expect((await list(reza)).body.challenges).toMatchObject([{ id: b.body.id, status: 'expired', winnerId: null }]);
    expect((await answer(reza, b.body.id, 'accept')).body.error).toBe('challenge_closed');
    // Ended ones stay in the list for a week.
    later(7 * 24 * HOUR);
    expect((await list(ali)).body.challenges).toEqual([]);
  });

  it('keep to the rules: a player who is there, not yourself, and one challenge at a time between two players', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    await drive(ali, 'tehran', 900);
    expect((await send(ali, { username: 'nobody_here', levelId: 'tehran' })).body.error).toBe('player_not_found');
    expect((await send(ali, { username: 'ali', levelId: 'tehran' })).status).toBe(400);
    expect((await send(ali, { username: 'sara', levelId: 'atlantis' })).body.error).toBe('level_not_found');
    const first = await send(ali, { opponentId: userId('sara'), levelId: 'tehran' });
    expect(first.status).toBe(201);
    // Either way round, while one is going.
    await drive(sara, 'tehran', 500);
    expect((await send(ali, { username: 'sara', levelId: 'tehran' })).body.error).toBe('challenge_open');
    expect((await send(sara, { username: 'ali', levelId: 'tehran' })).body.error).toBe('challenge_open');
    // Declined, it's over (the challenger can't cancel it any more), and another can go.
    expect((await answer(sara, first.body.id, 'decline')).body.status).toBe('declined');
    expect((await answer(ali, first.body.id, 'cancel')).body.error).toBe('challenge_closed');
    const again = await send(sara, { username: 'ali', levelId: 'tehran' });
    expect(again.body).toMatchObject({ status: 'pending', target: 500 });
    expect((await answer(ali, again.body.id, 'cancel')).status).toBe(404); // only the one who sent it
    expect((await answer(sara, again.body.id, 'cancel')).body.status).toBe('cancelled');
    expect((await list(ali)).body.challenges.map((c) => c.status)).toEqual(['cancelled', 'declined']);
    // Banned players can't be challenged.
    mem.users.find((u) => u.username === 'sara')!.banned = 1;
    expect((await send(ali, { username: 'sara', levelId: 'tehran' })).body.error).toBe('player_not_found');
  });

  it('count three wins a day at most, and one against the same rival', async () => {
    const champ = await signUp('champ');
    const names = ['r_one', 'r_two', 'r_three', 'r_four'];
    const rivals = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await signUp(n)] as const)));
    for (const n of names) await drive(rivals[n], 'tehran', 100);
    const beat = async (rival: string) => {
      const c = await send(rivals[rival], { username: 'champ', levelId: 'tehran' });
      expect(c.status).toBe(201);
      await answer(champ, c.body.id, 'accept');
      const [win] = (await drive(champ, 'tehran', 1000)).body.challenges ?? [];
      return win?.counted;
    };
    expect(await beat('r_one')).toBe(true);
    expect(await beat('r_one')).toBe(false); // the same rival again today: still a win, but it doesn't count
    expect(await beat('r_two')).toBe(true);
    expect(await beat('r_three')).toBe(true);
    expect(await beat('r_four')).toBe(false); // three today already
    later(24 * HOUR);
    expect(await beat('r_four')).toBe(true);
    const mine = await list(champ);
    expect(mine.body.wins).toBe(4);
    expect(mine.body.challenges.filter((c) => c.winnerId === userId('champ')).map((c) => c.counted)).toEqual([true, false, true, true, false, true]);
  });

  it("let the challenged player drive a player's level they haven't bought, while the challenge is on", async () => {
    const maker = await signUp('maker');
    const sara = await signUp('sara');
    const level = await makeLevel(maker, 'Rasht rain', 300, { theme: 'rasht' });
    await drive(maker, level.id, 600);
    const levels = await call<RaceChallengeLevels>('GET', '/api/race/challenges/levels', undefined, maker);
    expect(levels.body.levels).toEqual([{ levelId: level.id, best: 600, level: expect.objectContaining({ id: level.id, name: 'Rasht rain' }) }]);
    const startRun = () => call('POST', '/api/race/runs', { levelId: level.id, carId: 'toyota-corolla-cross' }, sara);
    const c = await send(maker, { username: 'sara', levelId: level.id });
    expect((await startRun()).status).toBe(404); // not before she accepts
    const accepted = await answer(sara, c.body.id, 'accept');
    expect(accepted.body.level).toMatchObject({ id: level.id, unlocked: false });
    expect((await drive(sara, level.id, 650)).body.challenges).toEqual([{ id: c.body.id, rival: 'maker', counted: true }]);
    expect((await startRun()).status).toBe(404); // and not once it's over
    // A level its maker hid can't be used for new ones.
    await call('PUT', `/api/race/levels/${level.id}`, { name: level.name, price: level.price, status: 'hidden' }, maker);
    expect((await send(maker, { username: 'sara', levelId: level.id })).body.error).toBe('level_not_found');
  });

  it('count a run ended with Save and quit', async () => {
    const ali = await signUp('ali');
    const start = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId: 'tehran', carId: 'toyota-corolla-cross' }, ali);
    later(60);
    const res = await call<RaceRunResult>('POST', `/api/race/runs/${start.body.runId}/finish`, { distance: 320, coins: 40, reason: 'quit' }, ali);
    expect(res.body).toEqual({ best: 320, newBest: true, rank: 1 });
    expect(mem.runs.at(-1)).toMatchObject({ status: 'finished', reason: 'quit', distance: 320 });
  });

  it('suggest players from the 4th letter typed: the exact name, then names that start with it, then the rest', async () => {
    const me = await signUp('mehdi_me');
    for (const name of ['xmehdi', 'mehdi', 'mehdi2009', 'mehdi_old', 'sara_k']) await signUp(name);
    later(60);
    // The most recently seen comes first among the names that start the same.
    mem.users.find((u) => u.username === 'mehdi_old')!.last_seen_at = clock;
    const find = (q: string, token = me) => call<RaceChallengePlayers>('GET', `/api/race/challenges/players?q=${encodeURIComponent(q)}`, undefined, token);
    const names = async (q: string) => (await find(q)).body.players.map((x) => x.username);

    expect(await names('meh')).toEqual([]);
    expect(await names('mehd')).toEqual(['mehdi_old', 'mehdi', 'mehdi2009', 'xmehdi']);
    expect(await names('MEHDI')).toEqual(['mehdi', 'mehdi_old', 'mehdi2009', 'xmehdi']);
    expect((await find('@mehdi2')).body.players).toEqual([{ id: userId('mehdi2009'), username: 'mehdi2009' }]);
    // _ is a letter in usernames, not a wildcard; and anything that can't be in one finds nobody.
    expect(await names('di_o')).toEqual(['mehdi_old']);
    expect(await names('مهدی مهدی')).toEqual([]);
    expect(await names('meh%')).toEqual([]);
    // Not the player themselves, nor banned players.
    mem.users.find((u) => u.username === 'mehdi')!.banned = 1;
    expect(await names('mehdi')).toEqual(['mehdi_old', 'mehdi2009', 'xmehdi']);
    expect((await call('GET', '/api/race/challenges/players?q=mehdi')).status).toBe(401);
  });
});

describe('notifications', () => {
  type Answer = RaceChallenge & { error?: string };
  const notes = (token: string) => call<RaceNotificationList>('GET', '/api/race/notifications', undefined, token);
  const send = (token: string, body: Record<string, unknown>) => call<Answer>('POST', '/api/race/challenges', body, token);
  const answer = (token: string, id: number, action: 'accept' | 'decline' | 'cancel') => call<Answer>('POST', `/api/race/challenges/${id}/${action}`, undefined, token);
  const userId = (username: string) => mem.users.find((u) => u.username === username)!.id;
  const HOUR = 3600;
  /** A player's notifications, newest first, as [kind, the other player, level, mine, theirs, flag]. */
  const said = async (token: string) => (await notes(token)).body.notifications.map((n) => [n.kind, n.actor?.username, n.levelId, n.mine, n.theirs, n.flag]);

  it('tell players about challenges sent to them, the answers to theirs, and a run that beats theirs', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const reza = await signUp('reza');
    await drive(ali, 'tehran', 900);
    const a = await send(ali, { username: 'sara', levelId: 'tehran' });
    const b = await send(ali, { username: 'reza', levelId: 'tehran' });
    expect(await said(sara)).toEqual([['challenge_received', 'ali', 'tehran', null, 900, false]]);
    expect((await notes(sara)).body).toMatchObject({
      unread: 1,
      notifications: [{ challengeId: a.body.id, level: null, read: false, createdAt: clock.toISOString(), actor: { id: userId('ali'), username: 'ali' } }],
    });
    later(60);
    await answer(sara, a.body.id, 'accept');
    await answer(reza, b.body.id, 'decline');
    expect(await said(ali)).toEqual([
      ['challenge_declined', 'reza', 'tehran', 900, null, false],
      ['challenge_accepted', 'sara', 'tehran', 900, null, false],
    ]);
    // Her run past it wins: ali hears that (and not again as a best passed); she saw it at the finish line.
    await drive(sara, 'tehran', 950);
    expect(await said(ali)).toEqual([
      ['challenge_beaten', 'sara', 'tehran', 900, 950, false],
      ['challenge_declined', 'reza', 'tehran', 900, null, false],
      ['challenge_accepted', 'sara', 'tehran', 900, null, false],
    ]);
    expect(await said(sara)).toHaveLength(1);
    expect((await call('GET', '/api/race/notifications')).status).toBe(401);
  });

  it('tell both players when the day runs out, at the time it did, and the challenger when nobody answers', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const reza = await signUp('reza');
    await drive(ali, 'tehran', 900);
    const a = await send(ali, { username: 'sara', levelId: 'tehran' });
    const b = await send(ali, { username: 'reza', levelId: 'tehran' });
    await answer(sara, a.body.id, 'accept');
    await drive(sara, 'tehran', 600);
    const endsAt = new Date(clock.getTime() + 24 * HOUR * 1000 - 120 * 1000).toISOString();
    later(30 * HOUR);
    // Whoever looks first ends it, for both of them.
    expect((await notes(sara)).body.notifications[0]).toMatchObject({ kind: 'challenge_missed', actor: { username: 'ali' }, mine: 600, theirs: 900, createdAt: endsAt });
    expect((await notes(ali)).body.notifications[0]).toMatchObject({ kind: 'challenge_held', actor: { username: 'sara' }, mine: 900, theirs: 600, flag: true, createdAt: endsAt });
    later(48 * HOUR);
    expect((await said(ali))[0]).toEqual(['challenge_expired', 'reza', 'tehran', 900, null, false]);
    expect(mem.challenges.find((c) => c.id === b.body.id)?.status).toBe('expired');
    expect(await said(reza)).toEqual([['challenge_received', 'ali', 'tehran', null, 900, false]]);
  });

  it('take a request back from the list when the challenger cancels it, unless it was read', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    await drive(ali, 'tehran', 900);
    const first = await send(ali, { username: 'sara', levelId: 'tehran' });
    await answer(ali, first.body.id, 'cancel');
    expect(await said(sara)).toEqual([]);
    const again = await send(ali, { username: 'sara', levelId: 'tehran' });
    const seen = await notes(sara);
    await call('POST', '/api/race/notifications/read', { upTo: seen.body.notifications[0].id }, sara);
    await answer(ali, again.body.id, 'cancel');
    expect((await notes(sara)).body.notifications).toMatchObject([{ kind: 'challenge_received', challengeId: again.body.id, read: true }]);
  });

  it('tell players when someone goes past their best on a level, and whether it was the record', async () => {
    const [ali, sara, reza, omid] = [await signUp('ali'), await signUp('sara'), await signUp('reza'), await signUp('omid')];
    await drive(ali, 'tehran', 1000);
    await drive(sara, 'tehran', 800);
    await drive(reza, 'tehran', 500);
    expect(mem.notifications).toEqual([]);
    // Omid's first run goes past sara and reza; ali is still ahead.
    await drive(omid, 'tehran', 900);
    expect(await said(sara)).toEqual([['record_beaten', 'omid', 'tehran', 800, 900, false]]);
    expect(await said(reza)).toEqual([['record_beaten', 'omid', 'tehran', 500, 900, false]]);
    expect(await said(ali)).toEqual([]);
    // Then past ali, who held the record; the others were passed already.
    await drive(omid, 'tehran', 1200);
    expect(await said(ali)).toEqual([['record_beaten', 'omid', 'tehran', 1000, 1200, true]]);
    expect(await said(sara)).toHaveLength(1);
    // Past nobody, and on another level, nobody.
    await drive(omid, 'tehran', 1100);
    expect((await drive(omid, 'rasht', 1500)).body.newBest).toBe(true);
    expect(mem.notifications).toHaveLength(3);
    // Ali takes it back; omid passes him again: ali's unread note about omid there makes way for the new one.
    await drive(ali, 'tehran', 1250);
    expect(await said(omid)).toEqual([['record_beaten', 'ali', 'tehran', 1200, 1250, true]]);
    await drive(omid, 'tehran', 1300);
    expect(await said(ali)).toEqual([['record_beaten', 'omid', 'tehran', 1250, 1300, true]]);
    // A tie for the top isn't the record broken: sara level with omid goes past ali, not past the record.
    await drive(sara, 'tehran', 1300);
    expect((await said(ali))[0]).toEqual(['record_beaten', 'sara', 'tehran', 1250, 1300, false]);
    expect(await said(omid)).toHaveLength(1);
  });

  it('leave banned players out, and mark notifications read up to the newest the player saw', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const cheat = await signUp('cheat');
    await drive(ali, 'tehran', 1000);
    await drive(sara, 'rasht', 300);
    await drive(cheat, 'tehran', 1100);
    await drive(cheat, 'rasht', 400);
    expect((await notes(ali)).body.unread).toBe(1);
    // A banned player's notes go, and they hear about nobody else's runs.
    mem.users.find((u) => u.username === 'cheat')!.banned = 1;
    expect((await notes(ali)).body).toEqual({ notifications: [], unread: 0 });
    expect((await notes(sara)).body.unread).toBe(0);
    await drive(sara, 'tehran', 1200);
    expect(await said(ali)).toEqual([['record_beaten', 'sara', 'tehran', 1000, 1200, true]]);
    await drive(sara, 'tehran', 1300);
    await drive(sara, 'tehran', 1400);
    // (Ali hasn't passed her back, so it's still the one note.)
    const list = await notes(ali);
    expect(list.body.unread).toBe(1);
    const read = await call<RaceNotificationsUnread>('POST', '/api/race/notifications/read', { upTo: list.body.notifications[0].id }, ali);
    expect(read.body).toEqual({ unread: 0 });
    expect((await notes(ali)).body.notifications.map((n) => n.read)).toEqual([true]);
    expect((await call('POST', '/api/race/notifications/read', { upTo: 'all' }, ali)).status).toBe(400);
  });

  it(`tell at most ${MAX_PASSED} players about one run, the nearest the top first`, async () => {
    const runner = await signUp('runner');
    for (let i = 1; i <= MAX_PASSED + 20; i++) {
      const id = 1000 + i;
      mem.users.push({ id, username: `p${i}`, password_hash: '', team_id: null, banned: 0, created_at: clock, last_seen_at: null });
      mem.bests.push({ user_id: id, level_id: 'tehran', distance: 5 * i, car_id: 'toyota-corolla-cross', run_id: null, updated_at: clock });
    }
    expect((await drive(runner, 'tehran', 1000)).status).toBe(200);
    const told = mem.notifications.map((n) => n.user_id).sort((a, b) => a - b);
    expect(told).toHaveLength(MAX_PASSED);
    expect(told[0]).toBe(1021);
    expect(mem.notifications.filter((n) => n.flag === 1).map((n) => n.user_id)).toEqual([1000 + MAX_PASSED + 20]);
  });
});

describe('alerts by web push', () => {
  type Answer = RaceChallenge & { error?: string };
  const send = (token: string, body: Record<string, unknown>) => call<Answer>('POST', '/api/race/challenges', body, token);
  const userId = (username: string) => mem.users.find((u) => u.username === username)!.id;
  let browsers = 0;
  /** A browser's subscription at its push service (Chrome's, unless `endpoint` says otherwise). */
  const browser = (endpoint = `https://fcm.googleapis.com/fcm/send/browser-${++browsers}:APA91bH`) => {
    const keys = createECDH('prime256v1');
    keys.generateKeys();
    return { endpoint, keys: { p256dh: keys.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } };
  };
  /** Turns alerts on in a browser, the game in `lang`. */
  const turnOn = async (token: string | undefined, body: unknown, lang: 'en' | 'fa' = 'en') => {
    const res = await fetch(`${base}/api/race/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept-language': lang, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return res.status;
  };
  /** Alerts the server "posted", and what each push service answers (sent unless said otherwise). */
  let outbox: { endpoint: string; message: PushMessage }[] = [];
  const answers = new Map<string, PushResult>();
  const fakeSend: PushSend = async (target, payload) => {
    outbox.push({ endpoint: target.endpoint, message: JSON.parse(payload) as PushMessage });
    return answers.get(target.endpoint) ?? 'sent';
  };
  const pusher = () => new Pusher(mem.db, fakeSend, () => clock);
  beforeEach(() => {
    outbox = [];
    answers.clear();
  });

  it('give browsers the key, and keep the browsers where players turn alerts on', async () => {
    expect((await call('GET', '/api/race/push')).body).toEqual({ key: vapid.VAPID_PUBLIC_KEY });
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const phone = browser();
    expect(await turnOn(undefined, phone)).toBe(401);
    // Only real push services' addresses, so nobody can make the server post anywhere else.
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/x',
      'https://example.com/fcm/send/x',
      'https://fcm.googleapis.com.example.com/x',
      'https://127.0.0.1/x',
      'https://fcm.googleapis.com:8443/fcm/send/x',
      'https://me@fcm.googleapis.com/fcm/send/x',
    ])
      expect(await turnOn(ali, { ...phone, endpoint })).toBe(400);
    expect(await turnOn(ali, { ...phone, keys: { ...phone.keys, p256dh: Buffer.alloc(65, 4).toString('base64url') } })).toBe(400);
    expect(await turnOn(ali, { ...phone, keys: { ...phone.keys, auth: randomBytes(15).toString('base64url') } })).toBe(400);
    expect(mem.pushSubscriptions).toEqual([]);

    expect(await turnOn(ali, phone, 'fa')).toBe(204);
    for (const endpoint of [
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABn',
      'https://web.push.apple.com/QGuQyavXutnMH1x',
      'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB',
    ])
      expect(await turnOn(ali, browser(endpoint))).toBe(204);
    expect(mem.pushSubscriptions.map((d) => [d.user_id, d.endpoint, d.lang])).toEqual([
      [userId('ali'), phone.endpoint, 'fa'],
      [userId('ali'), 'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABn', 'en'],
      [userId('ali'), 'https://web.push.apple.com/QGuQyavXutnMH1x', 'en'],
      [userId('ali'), 'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB', 'en'],
    ]);

    // Sara signs in on his phone: it's hers now, in her language.
    later(60);
    expect(await turnOn(sara, phone, 'en')).toBe(204);
    expect(mem.pushSubscriptions.filter((d) => d.endpoint === phone.endpoint).map((d) => [d.user_id, d.lang])).toEqual([[userId('sara'), 'en']]);

    // The browsers used longest ago go past the limit.
    for (let i = 0; i < MAX_PUSH_DEVICES; i++) {
      later(60);
      expect(await turnOn(ali, browser())).toBe(204);
    }
    const his = mem.pushSubscriptions.filter((d) => d.user_id === userId('ali'));
    expect(his).toHaveLength(MAX_PUSH_DEVICES);
    expect(his.some((d) => d.endpoint.includes('mozilla'))).toBe(false);

    // Taking a browser off needs only its address (it may be signed out by then).
    const off = await fetch(`${base}/api/race/push/remove`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: phone.endpoint }),
    });
    expect(off.status).toBe(204);
    expect(mem.pushSubscriptions.some((d) => d.endpoint === phone.endpoint)).toBe(false);
  });

  it("send challenges and records taken as alerts, in each browser's language", async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const reza = await signUp('reza');
    const hers = [browser(), browser()];
    expect(await turnOn(sara, hers[0], 'fa')).toBe(204);
    expect(await turnOn(sara, hers[1], 'en')).toBe(204);
    const his = browser();
    expect(await turnOn(ali, his, 'en')).toBe(204);
    expect(await turnOn(reza, browser(), 'en')).toBe(204);

    await drive(ali, 'tehran', 900);
    await drive(reza, 'tehran', 800);
    const dare = await send(ali, { username: 'sara', levelId: 'tehran' });
    expect(await pusher().drain()).toBe(2);
    expect(outbox).toEqual([
      {
        endpoint: hers[0].endpoint,
        message: {
          title: 'جاده',
          body: '⁨ali⁩ تو را به چالش کشید: در ⁨تهران⁩ از ⁨۹۰۰⁩ متر جلو بزن.',
          tag: `challenge-${dare.body.id}`,
          lang: 'fa',
          dir: 'rtl',
        },
      },
      { endpoint: hers[1].endpoint, message: { title: 'Jaddeh', body: 'ali challenged you: beat 900 m in Tehran.', tag: `challenge-${dare.body.id}`, lang: 'en', dir: 'ltr' } },
    ]);
    // Each notification goes out once.
    outbox = [];
    expect(await pusher().drain()).toBe(0);
    expect(mem.notifications.every((n) => n.pushed_at !== null)).toBe(true);

    // Sara takes the record from ali (an alert) and goes past reza's best (only in the game).
    later(600);
    expect((await drive(sara, 'tehran', 950)).body.newBest).toBe(true);
    expect(await pusher().drain()).toBe(1);
    expect(outbox).toEqual([
      { endpoint: his.endpoint, message: expect.objectContaining({ body: 'sara took the Tehran record from you: 950 m against your 900 m.', tag: 'record-tehran' }) },
    ]);
    expect(mem.notifications.filter((n) => n.kind === 'record_beaten').map((n) => [n.user_id, n.flag])).toEqual([
      [userId('ali'), 1],
      [userId('reza'), 0],
    ]);
  });

  it('leave out alerts read in the game first, old ones and banned players, keep to the hourly limit, and forget browsers that turned alerts off', async () => {
    const ali = await signUp('ali');
    const sara = await signUp('sara');
    const kept = browser();
    const gone = browser();
    expect(await turnOn(sara, kept)).toBe(204);
    expect(await turnOn(sara, gone)).toBe(204);
    await drive(ali, 'tehran', 900);
    const note = (over: Partial<(typeof mem.notifications)[number]> = {}) =>
      mem.notifications.push({
        id: mem.notifications.length + 100,
        user_id: userId('sara'),
        game: 'jaddeh',
        kind: 'challenge_received',
        actor_id: userId('ali'),
        level_id: 'tehran',
        challenge_id: 1,
        mine: null,
        theirs: 900,
        flag: 0,
        created_at: clock,
        read_at: null,
        pushed_at: null,
        ...over,
      });
    note({ read_at: clock });
    note({ created_at: new Date(clock.getTime() - 2 * 3600 * 1000) });
    await pusher().drain();
    expect(outbox).toEqual([]);

    // Past the hourly limit the rest wait in the game's list; the browser that answers "gone" is forgotten.
    answers.set(gone.endpoint, 'gone');
    for (let i = 0; i < PUSH_PER_HOUR + 2; i++) note();
    const alerts = pusher();
    expect(await alerts.drain()).toBe(PUSH_PER_HOUR);
    expect(outbox.filter((o) => o.endpoint === kept.endpoint)).toHaveLength(PUSH_PER_HOUR);
    expect(mem.pushSubscriptions.map((d) => d.endpoint)).toEqual([kept.endpoint]);
    later(3601);
    note();
    expect(await alerts.drain()).toBe(1);

    // From a player banned since, or Tarkib's: nothing.
    outbox = [];
    note({ game: 'tarkib' });
    expect(await alerts.drain()).toBe(0);
    mem.users.find((u) => u.username === 'ali')!.banned = 1;
    note();
    expect(await alerts.drain()).toBe(0);
    expect(outbox).toEqual([]);
    expect(mem.notifications.every((n) => n.pushed_at !== null)).toBe(true);
  });

  it('name a removed player level in the alert', () => {
    const row = { id: 1, user_id: 1, game: 'jaddeh' as const, kind: 'record_beaten' as const, actor_name: 'ali', actor_banned: 0, level_id: 'u7', flag: 1 };
    expect(pushMessage({ ...row, challenge_id: null, mine: 500, theirs: 600, created_at: clock, read_at: null }, 'en', new Map([['u7', null]])).body).toBe(
      'ali took the A removed level record from you: 600 m against your 500 m.',
    );
  });

  it('end challenges when their time runs out, without waiting for either player to open the game', async () => {
    const ali = await signUp('ali');
    await signUp('sara');
    await drive(ali, 'tehran', 900);
    const dare = await send(ali, { username: 'sara', levelId: 'tehran' });
    expect(await settleDueChallenges(mem.db, clock)).toBe(0);
    later(CHALLENGE_REQUEST_DAYS * 24 * 3600 + 1);
    expect(await settleDueChallenges(mem.db, clock)).toBe(1);
    expect(mem.challenges.find((c) => c.id === dare.body.id)!.status).toBe('expired');
    expect(mem.notifications.filter((n) => n.kind === 'challenge_expired').map((n) => [n.user_id, n.challenge_id])).toEqual([[userId('ali'), dare.body.id]]);
  });
});
