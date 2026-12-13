import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, parseAndroid, parseDatabaseUrl, parseOrigins, parseTrustProxy } from '../src/config';
import { migrationFiles, splitSql } from '../src/migrate';
import { RateLimiter } from '../src/ratelimit';
import { sniffImage } from '../src/uploads';

const migrations = path.resolve(import.meta.dirname, '../migrations');

describe('migrations', () => {
  it('splits a file into statements and drops comments', () => {
    expect(splitSql('-- hi\nCREATE TABLE a (x INT);\n\n-- there\nCREATE TABLE b (\n  y INT\n);\nINSERT INTO a VALUES (1)')).toEqual([
      'CREATE TABLE a (x INT)',
      'CREATE TABLE b (\n  y INT\n)',
      'INSERT INTO a VALUES (1)',
    ]);
  });

  it('orders files by number', async () => {
    const files = await migrationFiles(migrations);
    expect(files[0]).toBe('001_init.sql');
    expect([...files].sort()).toEqual(files);
  });

  it('creates every table with utf8mb4 InnoDB', async () => {
    const sql = splitSql(await readFile(path.join(migrations, '001_init.sql'), 'utf8'));
    const tables = sql.map((s) => /^CREATE TABLE IF NOT EXISTS (\w+) \(/.exec(s)?.[1]);
    expect(tables).toEqual(['stadiums', 'teams', 'players', 'seasons', 'levels', 'users', 'admins', 'sessions', 'runs', 'level_bests', 'season_points']);
    for (const s of sql) {
      expect(s).toMatch(/\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci$/);
      // Balanced parentheses: a cheap guard against a broken statement.
      expect(s.split('(').length).toBe(s.split(')').length);
    }
  });

  it('adds the season pitch colour and the built-in updates table', async () => {
    const sql = splitSql(await readFile(path.join(migrations, '003_season_pitch.sql'), 'utf8'));
    expect(sql).toHaveLength(3);
    expect(sql[0]).toMatch(/^ALTER TABLE seasons ADD COLUMN pitch CHAR\(7\) NOT NULL/);
    // The same greens as the game's PITCH_COLORS, in order.
    const { PITCH_COLORS } = await import('@game/content/types');
    expect(sql[1]).toContain(PITCH_COLORS.map((c) => `'${c}'`).join(', '));
    expect(sql[2]).toMatch(/^CREATE TABLE IF NOT EXISTS builtin_updates \(/);
    expect(sql[2]).toMatch(/\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci$/);
  });

  it('adds the game each account signed up in, and works it out for older accounts', async () => {
    const sql = splitSql(await readFile(path.join(migrations, '009_signup_game.sql'), 'utf8'));
    expect(sql).toHaveLength(2);
    expect(sql[0]).toBe("ALTER TABLE users ADD COLUMN signup_game ENUM('tarkib', 'jaddeh') NULL AFTER team_id");
    expect(sql[1]).toMatch(/^UPDATE users u\s+SET u\.signup_game = CASE/);
    expect(sql[1].split('(').length).toBe(sql[1].split(')').length);
  });

  it("adds admins' coin gifts and Tarkib's reported coins, keeping the wallet log's kinds", async () => {
    const sql = splitSql(await readFile(path.join(migrations, '010_coin_grants.sql'), 'utf8'));
    expect(sql).toHaveLength(3);
    expect(sql[0]).toBe("ALTER TABLE race_wallet_log MODIFY kind ENUM('purchase', 'level_unlock', 'level_earning', 'admin_grant') NOT NULL");
    expect(sql.slice(1).map((s) => /^CREATE TABLE IF NOT EXISTS (\w+) \(/.exec(s)?.[1])).toEqual(['coin_grants', 'tarkib_wallets']);
    for (const s of sql.slice(1)) {
      expect(s).toMatch(/\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci$/);
      expect(s.split('(').length).toBe(s.split(')').length);
      expect(s).toContain('FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE');
    }
  });

  it("moves Tarkib's coins into accounts: balances, a log of every change, and the gifts still waiting", async () => {
    const sql = splitSql(await readFile(path.join(migrations, '011_tarkib_coins_follow_account.sql'), 'utf8'));
    expect(sql.map((s) => s.split(/\s+/).slice(0, 3).join(' '))).toEqual([
      'DELETE FROM tarkib_wallets',
      'ALTER TABLE tarkib_wallets',
      'CREATE TABLE IF',
      'ALTER TABLE coin_grants',
      'UPDATE coin_grants SET',
      'INSERT INTO tarkib_coin_log',
      'INSERT INTO tarkib_wallets',
      'UPDATE coin_grants SET',
    ]);
    expect(sql[2]).toMatch(/\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci$/);
    expect(sql[2]).toContain('UNIQUE KEY uq_tarkib_coin_log_op (user_id, op)');
    // Gifts games already picked up count as shown before the waiting ones are delivered.
    expect(sql[4]).toContain('SET seen_at = delivered_at');
    expect(sql[7]).toContain('SET delivered_at = created_at');
    for (const s of sql) expect(s.split('(').length).toBe(s.split(')').length);
  });
});

describe('config', () => {
  it('reads DATABASE_URL, decoding the password', () => {
    expect(parseDatabaseUrl('mysql://app:p%40ss%3Aword@db.example:3307/matchday')).toEqual({
      host: 'db.example',
      port: 3307,
      user: 'app',
      password: 'p@ss:word',
      database: 'matchday',
    });
    expect(parseDatabaseUrl('mysql://root@localhost/game').port).toBe(3306);
    expect(() => parseDatabaseUrl('postgres://x@y/z')).toThrow(/mysql:/);
    expect(() => parseDatabaseUrl('mysql://x@y')).toThrow(/database name/);
  });

  it('falls back to DB_* variables and defaults', () => {
    const c = loadConfig({ DB_HOST: 'db', DB_PASSWORD: 'pw', INIT_CWD: '/srv/app' });
    expect(c.port).toBe(3000);
    expect(c.db).toEqual({ host: 'db', port: 3306, user: 'matchday', password: 'pw', database: 'matchday' });
    expect(c.uploadDir).toBe('/srv/app/uploads');
    expect(c.gameDir.endsWith(path.join('games', 'match3', 'dist'))).toBe(true);
    expect(c.adminDir.endsWith(path.join('admin', 'dist'))).toBe(true);
    expect(c.adminUsername).toBeNull();
    expect(() => loadConfig({ PORT: 'eighty' })).toThrow(/PORT/);
    expect(loadConfig({ DATABASE_URL: 'mysql://u:p@h:1/d', DB_HOST: 'ignored' }).db.host).toBe('h');
  });

  it('parses TRUST_PROXY and CORS_ORIGINS', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback, 10.0.0.0/8')).toBe('loopback, 10.0.0.0/8');
    expect(parseOrigins(' capacitor://localhost, https://example.com/ ,')).toEqual(['capacitor://localhost', 'https://example.com']);
  });
});

describe('rate limits', () => {
  it('allows the limit per window, then refuses until it resets', () => {
    let now = 1000;
    const rl = new RateLimiter(3, 60_000, () => now);
    expect([1, 2, 3].map(() => rl.take('ip').ok)).toEqual([true, true, true]);
    const refused = rl.take('ip');
    expect(refused.ok).toBe(false);
    expect(refused.retryAfter).toBe(60);
    expect(rl.take('other').ok).toBe(true);
    now += 30_000;
    expect(rl.take('ip').retryAfter).toBe(30);
    now += 30_001;
    expect(rl.take('ip').ok).toBe(true);
    now += 120_000;
    rl.sweep();
    expect(rl.size).toBe(0);
  });
});

describe('uploads', () => {
  it('recognises images by their first bytes', () => {
    expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe('png');
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('jpeg');
    expect(sniffImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]))).toBe('webp');
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffImage(Buffer.from('GIF89a'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

describe('android app links config', () => {
  const fp = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0').slice(-2)).join(':');
  it('is off unless both values are set, and checks them', () => {
    expect(parseAndroid(undefined, undefined)).toBeNull();
    expect(parseAndroid('com.example.matchday', fp.toLowerCase())).toEqual({ packageName: 'com.example.matchday', sha256: [fp] });
    expect(parseAndroid('com.example.matchday', `${fp}, ${fp}`)?.sha256).toHaveLength(2);
    expect(() => parseAndroid('matchday', fp)).toThrow(/ANDROID_PACKAGE/);
    expect(() => parseAndroid('com.example.matchday', 'AB:CD')).toThrow(/ANDROID_SHA256/);
    expect(() => parseAndroid(undefined, fp)).toThrow(/ANDROID_PACKAGE/);
  });
});
