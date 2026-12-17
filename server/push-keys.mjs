// Makes the server's key pair for Jaddeh's alerts by web push (VAPID; see src/config.ts and src/push.ts) and prints
// the lines for the server's .env. Make it once: browsers tie players' alerts to the public key.
import { generateKeyPairSync } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = publicKey.export({ format: 'jwk' });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]);
console.log(`VAPID_PUBLIC_KEY=${raw.toString('base64url')}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey.export({ format: 'jwk' }).d}`);
console.log('VAPID_SUBJECT=https://example.com');
