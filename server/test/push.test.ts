import { createDecipheriv, createECDH, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, verify, type ECDH } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { ConfigError, parsePush } from '../src/config';
import { silentLogger } from '../src/log';
import { encryptPush, pushKeys, PUSH_TTL_S, say, vapidAuth, webPushSender } from '../src/push';

/** A key pair as `npm run push-keys` makes it. */
function makeKeys(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' });
  return {
    publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, 'base64url'), Buffer.from(pub.y!, 'base64url')]).toString('base64url'),
    privateKey: privateKey.export({ format: 'jwk' }).d!,
  };
}

/** What a browser does with an alert (RFC 8291, the receiving side). */
function decrypt(body: Buffer, browser: ECDH, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const serverKey = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), serverKey]);
  const ikm = Buffer.from(hkdfSync('sha256', browser.computeSecret(serverKey), authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  expect(body.readUInt32BE(16)).toBeGreaterThanOrEqual(sealed.length);
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, -1).toString();
}

describe('alerts by web push', () => {
  it("encrypt the way RFC 8291's example does", () => {
    // RFC 8291, appendix A.
    const body = encryptPush(
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      Buffer.from('When I grow up, I want to be a watermelon'),
      { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') },
    );
    expect(body.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('encrypt each alert with new keys that only the browser can open', () => {
    const browser = createECDH('prime256v1');
    browser.generateKeys();
    const auth = randomBytes(16);
    const target = { p256dh: browser.getPublicKey().toString('base64url'), auth: auth.toString('base64url') };
    const text = JSON.stringify({ title: 'جاده', body: 'سلام' });
    const a = encryptPush(target, Buffer.from(text));
    const b = encryptPush(target, Buffer.from(text));
    expect(a.equals(b)).toBe(false);
    expect(decrypt(a, browser, auth)).toBe(text);
    expect(decrypt(b, browser, auth)).toBe(text);
    expect(() => decrypt(a, browser, randomBytes(16))).toThrow();
  });

  it("sign for the push service's origin with the server's key, for 12 hours", () => {
    const pair = makeKeys();
    const keys = pushKeys({ ...pair, subject: 'https://example.com' });
    const now = new Date('2026-12-17T10:00:00Z');
    const header = vapidAuth('https://fcm.googleapis.com/fcm/send/abc:def', keys, now);
    const [, token, k] = /^vapid t=([\w-]+\.[\w-]+\.[\w-]+), k=([\w-]+)$/.exec(header)!;
    expect(k).toBe(pair.publicKey);
    const [head, claims, signature] = token.split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: now.getTime() / 1000 + 12 * 3600,
      sub: 'https://example.com',
    });
    const pub = Buffer.from(pair.publicKey, 'base64url');
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('post alerts the way push services take them, and tell what each answer means', async () => {
    // A stand-in push service: it answers with the status the address asks for.
    const got: { path: string; headers: IncomingHttpHeaders; body: Buffer }[] = [];
    const service = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => {
        got.push({ path: req.url!, headers: req.headers, body: Buffer.concat(parts) });
        res.writeHead(Number(req.url!.split('/').pop())).end('nope');
      });
    });
    await new Promise<void>((ready) => service.listen(0, '127.0.0.1', ready));
    const origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    try {
      const warnings: string[] = [];
      const log = { ...silentLogger, warn: (m: string) => warnings.push(m) };
      const keys = pushKeys({ ...makeKeys(), subject: 'mailto:dev@example.com' });
      const send = webPushSender(keys, log, () => new Date());
      const browser = createECDH('prime256v1');
      browser.generateKeys();
      const auth = randomBytes(16);
      const at = (status: number) => ({
        endpoint: `${origin}/wpush/secret-${status}/${status}`,
        p256dh: browser.getPublicKey().toString('base64url'),
        auth: auth.toString('base64url'),
      });

      expect(await send(at(201), '{"title":"Jaddeh"}')).toBe('sent');
      const [first] = got;
      expect(first.path).toBe('/wpush/secret-201/201');
      expect(first.headers).toMatchObject({ 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(PUSH_TTL_S), urgency: 'high' });
      expect(first.headers.authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`));
      expect(decrypt(first.body, browser, auth)).toBe('{"title":"Jaddeh"}');

      expect(await send(at(410), '{}')).toBe('gone');
      expect(await send(at(404), '{}')).toBe('gone');
      expect(await send(at(429), '{}')).toBe('failed');
      expect(await send(at(500), '{}')).toBe('failed');
      // The log names the service, never the address (anyone with it could send the player alerts).
      expect(warnings).toEqual([`Push to ${new URL(origin).host} answered 429: nope`, `Push to ${new URL(origin).host} answered 500: nope`]);
      service.close();
      expect(await send(at(201), '{}')).toBe('failed');
      expect(warnings[2]).toMatch(/^Push to 127\.0\.0\.1:\d+ failed: /);
      expect(warnings.join(' ')).not.toContain('secret');
    } finally {
      service.close();
    }
  });

  it('take the keys from the environment: all three or none, and a pair that goes together', () => {
    const pair = makeKeys();
    const env = { VAPID_PUBLIC_KEY: pair.publicKey, VAPID_PRIVATE_KEY: pair.privateKey, VAPID_SUBJECT: 'mailto:admin@example.com' };
    expect(parsePush({})).toBeNull();
    expect(parsePush(env)).toEqual({ publicKey: pair.publicKey, privateKey: pair.privateKey, subject: 'mailto:admin@example.com' });
    expect(() => parsePush({ ...env, VAPID_SUBJECT: '' })).toThrow(ConfigError);
    expect(() => parsePush({ ...env, VAPID_SUBJECT: 'example.com' })).toThrow(ConfigError);
    expect(() => parsePush({ ...env, VAPID_PRIVATE_KEY: pair.publicKey })).toThrow(ConfigError);
    expect(() => pushKeys({ ...pair, privateKey: makeKeys().privateKey, subject: 'https://example.com' })).toThrow(ConfigError);
  });

  it('write alerts in Persian with Persian digits, names kept apart from the words', () => {
    expect(say('en', '{name} challenged you: beat {n} m in {level}.', { name: 'ali', n: 1250, level: 'Tehran' })).toBe('ali challenged you: beat 1,250 m in Tehran.');
    expect(say('fa', '{name} challenged you: beat {n} m in {level}.', { name: 'ali', n: 1250, level: say('fa', 'Tehran') })).toBe(
      '⁨ali⁩ تو را به چالش کشید: در ⁨تهران⁩ از ⁨۱٬۲۵۰⁩ متر جلو بزن.',
    );
  });
});
