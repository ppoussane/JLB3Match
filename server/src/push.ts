/**
 * Jaddeh's alerts by web push: notifications (notifications.ts) reach a player's phone or computer while the game is
 * closed, through the push service of the player's browser (Google's for Chrome, Mozilla's for Firefox, Apple's for
 * Safari, Microsoft's for Edge). No push company or account is involved: a browser where the player turns alerts on
 * gives the game an address there (routes/race-push.ts keeps it), and the server posts each alert to that address,
 * encrypted for that browser (RFC 8291) and signed with the server's own key (VAPID, RFC 8292; see config.ts).
 *
 * Which notifications go out: noteWords.ts's pushWorthy. A player gets PUSH_PER_HOUR alerts an hour at most, a
 * notification read in the game first isn't sent, nor is one older than PUSH_STALE_MS (after the server was down).
 */
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { LEVELS } from '@race/game/levels';
import { isUserLevelId } from '@race/game/userLevels';
import { FA_GAME } from '@race/i18n/fa-game';
import { FA_UI } from '@race/i18n/fa-ui';
import { noteWords, pushWorthy } from '@race/net/noteWords';
import type { RaceLevelInfo, RaceNotificationKind } from '@race/net/types';
import { ConfigError, type PushConfig } from './config';
import type { Db } from './db';
import type { Logger } from './log';
import { RateLimiter } from './ratelimit';
import { playerLevels } from './userlevels';

/** Alerts a player gets in an hour at most; more stay in the game's list. */
export const PUSH_PER_HOUR = 8;
/** A notification this old isn't sent any more. */
export const PUSH_STALE_MS = 60 * 60 * 1000;
/** How long a push service keeps trying to reach a phone that's off. */
export const PUSH_TTL_S = 12 * 3600;
/** Notifications looked at in one go. */
const BATCH = 200;
/** Alerts on their way at the same time. */
const PARALLEL = 8;

/** The server's key pair, ready to sign with. */
export interface PushKeys {
  /** Uncompressed P-256 point, base64url: the browsers get it (GET /api/race/push). */
  publicKey: string;
  privateKey: KeyObject;
  subject: string;
}

/** Checks the configured pair (a private key that doesn't go with the public one is easy to paste in). */
export function pushKeys(cfg: PushConfig): PushKeys {
  const pub = Buffer.from(cfg.publicKey, 'base64url');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(cfg.privateKey, 'base64url'));
  if (!ecdh.getPublicKey().equals(pub)) throw new ConfigError("VAPID_PRIVATE_KEY doesn't go with VAPID_PUBLIC_KEY: use the pair npm run push-keys made.");
  const jwk = { kty: 'EC', crv: 'P-256', d: cfg.privateKey, x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') };
  return { publicKey: cfg.publicKey, privateKey: createPrivateKey({ key: jwk, format: 'jwk' }), subject: cfg.subject };
}

/** A browser's address at its push service and its keys (the browser's PushSubscription), base64url. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The record size written in the header: an alert is one record, far smaller. */
const RECORD_SIZE = 4096;

/**
 * The body to post for one browser (RFC 8291, with RFC 8188's aes128gcm): a header with a random salt and a one-off
 * public key of the server's, then `payload` encrypted with a key that only the server and that browser can work out.
 * `fixed` (salt and one-off private key) is for checking against the RFC's example.
 */
export function encryptPush(target: Pick<PushTarget, 'p256dh' | 'auth'>, payload: Buffer, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const uaPublic = Buffer.from(target.p256dh, 'base64url');
  const authSecret = Buffer.from(target.auth, 'base64url');
  const ecdh = createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(uaPublic), authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  // 2: the last record (there's only one), with no padding after it.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed]);
}

const b64 = (s: string): string => Buffer.from(s).toString('base64url');

/** The Authorization header for a push service (VAPID): a token for its origin, signed with the server's key, good for 12 hours. */
export function vapidAuth(endpoint: string, keys: PushKeys, now: Date): string {
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: keys.subject }));
  const signature = sign('sha256', Buffer.from(`${head}.${claims}`), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${head}.${claims}.${signature}, k=${keys.publicKey}`;
}

/** What a push service said: it took the alert, the browser has turned alerts off (forget the address), or it failed. */
export type PushResult = 'sent' | 'gone' | 'failed';

/** Posts one alert to one browser. */
export type PushSend = (target: PushTarget, payload: string) => Promise<PushResult>;

/** Posts alerts to the push services for real. */
export function webPushSender(keys: PushKeys, log: Logger, now: () => Date): PushSend {
  return async (target, payload) => {
    const host = new URL(target.endpoint).host;
    try {
      const res = await fetch(target.endpoint, {
        method: 'POST',
        headers: {
          Authorization: vapidAuth(target.endpoint, keys, now()),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(PUSH_TTL_S),
          Urgency: 'high',
        },
        body: encryptPush(target, Buffer.from(payload)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return 'sent';
      if (res.status === 404 || res.status === 410) return 'gone';
      // The address itself stays out of the log: it's as good as a password for that browser's alerts.
      log.warn(`Push to ${host} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return 'failed';
    } catch (e) {
      log.warn(`Push to ${host} failed: ${e instanceof Error ? e.message : String(e)}`);
      return 'failed';
    }
  };
}

export type PushLang = 'en' | 'fa';

/** An alert as the game's service worker shows it (public/sw.js). */
export interface PushMessage {
  title: string;
  body: string;
  /** A newer alert about the same challenge, bug report, level's record or level of the player's own takes the place of the older one. */
  tag: string;
  lang: PushLang;
  dir: 'ltr' | 'rtl';
}

const FA: Readonly<Record<string, string>> = { ...FA_GAME, ...FA_UI };

/** A game text in a language, filled in like the game's t() (games/race/src/i18n/index.ts) does. */
export function say(lang: PushLang, text: string, vars: Record<string, string | number> = {}): string {
  const s = lang === 'fa' ? (FA[text] ?? text) : text;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => {
    if (!(k in vars)) return m;
    const v = vars[k];
    const shown = typeof v === 'number' ? v.toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-US') : v;
    // In Persian a name or number written left to right is kept apart from the words around it.
    return lang === 'fa' ? `⁨${shown}⁩` : shown;
  });
}

interface NoteRow {
  id: number;
  user_id: number;
  game: 'tarkib' | 'jaddeh';
  kind: RaceNotificationKind;
  actor_name: string | null;
  actor_banned: number | null;
  level_id: string | null;
  challenge_id: number | null;
  report_id: number | null;
  report_answer: string | null;
  mine: number | null;
  theirs: number | null;
  flag: number;
  created_at: Date;
  read_at: Date | null;
}

/** The alert for a notification, in a language. */
export function pushMessage(n: NoteRow, lang: PushLang, players: ReadonlyMap<string, RaceLevelInfo | null>): PushMessage {
  const level = !n.level_id
    ? ''
    : isUserLevelId(n.level_id)
      ? (players.get(n.level_id)?.name ?? say(lang, 'A removed level'))
      : say(lang, LEVELS.find((l) => l.id === n.level_id)?.name ?? n.level_id);
  const { text, vars } = noteWords({ kind: n.kind, mine: n.mine, theirs: n.theirs, flag: Number(n.flag) === 1, report: { answer: n.report_answer ?? '' } });
  return {
    title: say(lang, 'Jaddeh'),
    body: say(lang, text, { ...vars, name: n.actor_name ?? '?', level }),
    tag: n.kind.startsWith('challenge_')
      ? `challenge-${n.challenge_id}`
      : n.kind === 'report_answered'
        ? `report-${n.report_id}`
        : n.kind.startsWith('level_')
          ? `level-${n.level_id}`
          : `record-${n.level_id}`,
    lang,
    dir: lang === 'fa' ? 'rtl' : 'ltr',
  };
}

interface DeviceRow extends PushTarget {
  id: number;
  user_id: number;
  lang: PushLang;
}

/** Runs `work` on every item, `parallel` at a time. */
async function inParallel<T>(items: readonly T[], parallel: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, worker));
}

/** Sends new notifications as alerts. index.ts calls drain() every few seconds. */
export class Pusher {
  private running = false;
  private readonly perPlayer: RateLimiter;

  constructor(
    private readonly db: Db,
    private readonly send: PushSend,
    private readonly now: () => Date,
  ) {
    this.perPlayer = new RateLimiter(PUSH_PER_HOUR, 3600 * 1000, () => this.now().getTime());
  }

  /** Looks at the notifications not looked at yet and sends those worth an alert. Returns how many alerts went out. */
  async drain(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let sent = 0;
    try {
      for (;;) {
        const notes = await this.db.rows<NoteRow>(
          `SELECT n.id, n.user_id, n.game, n.kind, a.username AS actor_name, a.banned AS actor_banned, n.level_id, n.challenge_id, n.report_id, p.answer AS report_answer,
                  n.mine, n.theirs, n.flag, n.created_at, n.read_at
             FROM notifications n LEFT JOIN users a ON a.id = n.actor_id LEFT JOIN race_reports p ON p.id = n.report_id
            WHERE n.pushed_at IS NULL ORDER BY n.id LIMIT ${BATCH}`,
        );
        if (notes.length === 0) break;
        const t = this.now();
        await this.db.run(`UPDATE notifications SET pushed_at = ? WHERE id IN (${notes.map(() => '?').join(', ')})`, [t, ...notes.map((n) => n.id)]);
        // Jaddeh's only (the devices are Jaddeh's): Tarkib has no alerts.
        const due = notes.filter(
          (n) =>
            n.game === 'jaddeh' &&
            pushWorthy({ kind: n.kind, flag: Number(n.flag) === 1 }) &&
            !n.read_at &&
            !Number(n.actor_banned) &&
            t.getTime() - new Date(n.created_at).getTime() <= PUSH_STALE_MS,
        );
        if (due.length > 0) sent += await this.sendAll(due);
        this.perPlayer.sweep();
        if (notes.length < BATCH) break;
      }
    } finally {
      this.running = false;
    }
    return sent;
  }

  private async sendAll(due: NoteRow[]): Promise<number> {
    const players = [...new Set(due.map((n) => n.user_id))];
    const devices = await this.db.rows<DeviceRow>(
      `SELECT id, user_id, endpoint, p256dh, auth, lang FROM push_subscriptions WHERE game = 'jaddeh' AND user_id IN (${players.map(() => '?').join(', ')})`,
      players,
    );
    if (devices.length === 0) return 0;
    const levelIds = [...new Set(due.flatMap((n) => (n.level_id && isUserLevelId(n.level_id) ? [n.level_id] : [])))];
    const levels = await playerLevels(this.db, levelIds, 0);
    const jobs: { device: DeviceRow; payload: string }[] = [];
    for (const n of due) {
      const theirs = devices.filter((d) => d.user_id === n.user_id);
      if (theirs.length === 0 || !this.perPlayer.take(String(n.user_id)).ok) continue;
      for (const device of theirs) jobs.push({ device, payload: JSON.stringify(pushMessage(n, device.lang, levels)) });
    }
    const gone = new Set<number>();
    let sent = 0;
    await inParallel(jobs, PARALLEL, async ({ device, payload }) => {
      const result = await this.send(device, payload);
      if (result === 'sent') sent++;
      else if (result === 'gone') gone.add(device.id);
    });
    if (gone.size > 0) await this.db.run(`DELETE FROM push_subscriptions WHERE id IN (${[...gone].map(() => '?').join(', ')})`, [...gone]);
    return sent;
  }
}
