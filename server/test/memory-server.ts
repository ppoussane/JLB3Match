/**
 * The real games server on in-memory tables instead of MySQL, for trying accounts, Jaddeh, admin sign-in
 * (ADMIN_USERNAME, ADMIN_PASSWORD, ADMIN_ONLY) and Jaddeh's admin pages on a computer without a database. Tarkib's
 * levels and its admin pages need MySQL. Everything is gone when it stops. Start it with `npm run dev:memory`
 * (see memory-server.mjs).
 *
 * GOOGLE_FAKE=1 stands in for Google, to try "Continue with Google" without a Google client: the games get a
 * made-up client id, and a code like "fake:1234:name@gmail.com" signs in as that Google account. (Stub
 * window.google.accounts.oauth2 in the page so the button hands over such a code.)
 *
 * Alerts by web push work too: with no VAPID_* keys in the environment, it makes a pair for this run (browsers that
 * turned alerts on need to turn them on again after a restart).
 */
import { generateKeyPairSync } from 'node:crypto';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { createApp } from '../src/app';
import { settleDueChallenges } from '../src/challenges';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { HttpError } from '../src/errors';
import type { GoogleAuth } from '../src/google';
import { consoleLogger as log } from '../src/log';
import { Pusher, pushKeys, webPushSender } from '../src/push';
import { ensureAdmin } from '../src/seed';
import { rowsFrom } from './helpers';
import { memoryDb } from './memorydb';

const config = loadConfig();
if (!config.push) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' });
  config.push = {
    publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, 'base64url'), Buffer.from(pub.y!, 'base64url')]).toString('base64url'),
    privateKey: privateKey.export({ format: 'jwk' }).d!,
    subject: 'mailto:dev@example.com',
  };
}
const { db } = memoryDb();
await ensureAdmin(db, config.adminUsername, config.adminPassword, new Date(), log);
const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
const fakeGoogle: GoogleAuth = {
  clientId: 'fake.apps.googleusercontent.com',
  async exchange(code) {
    const [, sub, email] = /^fake:(\d{1,30}):(\S+@\S+)$/.exec(code) ?? [];
    if (!sub) throw new HttpError(401, 'google_rejected', "Google didn't confirm the sign-in. Try again.");
    return { sub, email: email.toLowerCase() };
  },
};
const google = process.env.GOOGLE_FAKE === '1' ? fakeGoogle : undefined;
const app = createApp({ db, config, content, log, now: () => new Date(), google });
const pusher = new Pusher(
  db,
  webPushSender(pushKeys(config.push), log, () => new Date()),
  () => new Date(),
);
setInterval(() => void pusher.drain().catch((e) => log.error('Sending alerts failed', e)), 2000);
setInterval(() => void settleDueChallenges(db, new Date()).catch((e) => log.error('Ending challenges failed', e)), 60 * 1000);
app.listen(config.port, (err?: Error) => {
  if (err) {
    log.error(`Could not listen on port ${config.port}`, err);
    process.exit(1);
  }
  log.info(`In-memory games server on http://localhost:${config.port} (accounts and Road Atlas only; data is lost on exit)`);
});
