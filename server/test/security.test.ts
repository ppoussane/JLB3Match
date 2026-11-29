import { describe, expect, it } from 'vitest';
import { TOKEN_RE, bearerToken, fakeVerify, hashPassword, hashToken, newSeed, newToken, verifyPassword } from '../src/security';

describe('password hashing', () => {
  it('verifies the right password and rejects others', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('correct horsE', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('salts every hash', async () => {
    const [a, b] = await Promise.all([hashPassword('same'), hashPassword('same')]);
    expect(a).not.toBe(b);
    expect(await verifyPassword('same', a)).toBe(true);
    expect(await verifyPassword('same', b)).toBe(true);
  });

  it('treats unicode passwords consistently (NFKC)', async () => {
    const hash = await hashPassword('café');
    expect(await verifyPassword('café', hash)).toBe(true);
  });

  it('rejects malformed or tampered hashes without throwing', async () => {
    const hash = await hashPassword('pw123456');
    const parts = hash.split('$');
    const flipped = [...parts.slice(0, 5), (parts[5][0] === 'A' ? 'B' : 'A') + parts[5].slice(1)].join('$');
    expect(await verifyPassword('pw123456', flipped)).toBe(false);
    expect(await verifyPassword('pw123456', 'plain-text')).toBe(false);
    expect(await verifyPassword('pw123456', 'scrypt$0$8$1$abc$def')).toBe(false);
    expect(await verifyPassword('pw123456', 'scrypt$16384$8$1$$')).toBe(false);
    expect(await fakeVerify('anything')).toBe(false);
  });
});

describe('tokens', () => {
  it('are 32 random bytes in base64url', () => {
    const tokens = new Set(Array.from({ length: 200 }, newToken));
    expect(tokens.size).toBe(200);
    for (const t of tokens) {
      expect(t).toMatch(TOKEN_RE);
      expect(Buffer.from(t, 'base64url')).toHaveLength(32);
    }
  });

  it('are stored as a SHA-256 hex digest', () => {
    const t = newToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toBe(hashToken(newToken()));
  });

  it('are read from a Bearer header only when well formed', () => {
    const t = newToken();
    expect(bearerToken(`Bearer ${t}`)).toBe(t);
    expect(bearerToken(`bearer ${t}`)).toBe(t);
    expect(bearerToken(undefined)).toBeNull();
    expect(bearerToken(t)).toBeNull();
    expect(bearerToken('Bearer short')).toBeNull();
    expect(bearerToken(`Bearer ${t}x`)).toBeNull();
    expect(bearerToken(`Bearer ${t.slice(0, 42)}+`)).toBeNull();
  });
});

describe('seeds', () => {
  it('are unsigned 32-bit integers', () => {
    for (let i = 0; i < 100; i++) {
      const s = newSeed();
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(2 ** 32);
    }
  });
});
