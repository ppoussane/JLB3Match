/**
 * Jaddeh's alerts by web push (/api/race/push; how they're sent in push.ts): the server's public key, which browsers
 * sign up with, and the browsers where the signed-in player turned alerts on. A browser's address at its push service
 * is the only way to reach it, so taking one off the list needs nothing else: that works signed out too.
 */
import { createECDH } from 'node:crypto';
import { Router } from 'express';
import type { RacePushKey } from '@race/net/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { HttpError, invalid } from '../errors';
import { wantsPersian } from '../i18n';
import { RateLimiter, rateLimit } from '../ratelimit';
import { obj, str } from '../validate';

export const pushLimits = {
  changes: new RateLimiter(30, 3600 * 1000),
  removes: new RateLimiter(60, 3600 * 1000),
};

/** Browsers a player gets alerts on at most: the ones used longest ago go (phones replaced, browsers reinstalled). */
export const MAX_PUSH_DEVICES = 10;

/** The push services browsers use. Alerts go to these only, so nobody can make the server post anywhere else. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^([\w-]+\.)*push\.services\.mozilla\.com$/,
  /^([\w-]+\.)*push\.apple\.com$/,
  /^([\w-]+\.)*notify\.windows\.com$/,
];

/** A browser's address at its push service, checked. */
export function pushEndpoint(v: unknown): string {
  const endpoint = str(v, 'endpoint', { min: 10, max: 1000 });
  let url: URL | null = null;
  try {
    url = /^[\x21-\x7e]+$/.test(endpoint) ? new URL(endpoint) : null;
  } catch {
    // not an address
  }
  if (!url || url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '' || !PUSH_HOSTS.some((re) => re.test(url.hostname)))
    throw invalid("That isn't the address of a browser's push service.");
  return endpoint;
}

/** One of a browser's keys for alerts (base64url): its public key, a point on P-256, or its 16-byte secret. */
function pushKey(v: unknown, which: 'p256dh' | 'auth'): string {
  const key = str(v, which, { min: 16, max: 100 });
  const bytes = /^[\w-]+$/.test(key) ? Buffer.from(key, 'base64url') : Buffer.alloc(0);
  let ok = bytes.length === (which === 'p256dh' ? 65 : 16);
  if (ok && which === 'p256dh') {
    try {
      const check = createECDH('prime256v1');
      check.generateKeys();
      check.computeSecret(bytes);
    } catch {
      ok = false;
    }
  }
  if (!ok) throw invalid(`That isn't a browser's ${which} key.`);
  return key;
}

export function racePushRoutes(deps: Deps): Router {
  const { db, config, log, now } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e: unknown) => log.error('last_seen_at update failed', e));

  r.get('/', (_req, res) => {
    const out: RacePushKey = { key: config.push?.publicKey ?? null };
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  });

  // Alerts on in this browser, for the signed-in player, in the language the game is in (the game sends this every
  // time it starts, so a change of language or of keys reaches the server).
  r.post(
    '/',
    signedIn,
    rateLimit(pushLimits.changes, (req) => `race-push:${req.user!.id}`),
    async (req, res) => {
      if (!config.push) throw new HttpError(404, 'push_off', "Alerts aren't available on this server.");
      const u = req.user!;
      const body = obj(req.body);
      const endpoint = pushEndpoint(body.endpoint);
      const keys = obj(body.keys, 'keys');
      const p256dh = pushKey(keys.p256dh, 'p256dh');
      const auth = pushKey(keys.auth, 'auth');
      const t = now();
      // The same browser moves to whoever signs in on it now.
      await db.run(
        `INSERT INTO push_subscriptions (user_id, game, endpoint, p256dh, auth, lang, created_at, updated_at) VALUES (?, 'jaddeh', ?, ?, ?, ?, ?, ?) AS new
       ON DUPLICATE KEY UPDATE user_id = new.user_id, game = new.game, p256dh = new.p256dh, auth = new.auth, lang = new.lang, updated_at = new.updated_at`,
        [u.id, endpoint, p256dh, auth, wantsPersian(req) ? 'fa' : 'en', t, t],
      );
      const extra = await db.rows<{ id: number }>(
        `SELECT id FROM push_subscriptions WHERE user_id = ? AND game = 'jaddeh' ORDER BY updated_at DESC, id DESC LIMIT ${MAX_PUSH_DEVICES}, 100`,
        [u.id],
      );
      if (extra.length > 0)
        await db.run(
          `DELETE FROM push_subscriptions WHERE id IN (${extra.map(() => '?').join(', ')})`,
          extra.map((e) => e.id),
        );
      res.status(204).end();
    },
  );

  // Alerts off in this browser (turned off, or someone else signed in on it).
  r.post(
    '/remove',
    rateLimit(pushLimits.removes, (req) => `race-push-remove:${req.ip}`),
    async (req, res) => {
      const endpoint = str(obj(req.body).endpoint, 'endpoint', { min: 10, max: 1000 });
      await db.run("DELETE FROM push_subscriptions WHERE endpoint = ? AND game = 'jaddeh'", [endpoint]);
      res.status(204).end();
    },
  );

  return r;
}
