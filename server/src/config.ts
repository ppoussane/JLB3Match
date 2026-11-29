import path from 'node:path';

export interface DbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface Config {
  port: number;
  db: DbConfig;
  /** The first admin, created when there are no admins yet. */
  adminUsername: string | null;
  adminPassword: string | null;
  uploadDir: string;
  /** Extra origins allowed to call the API from a browser (e.g. a Capacitor app). */
  corsOrigins: string[];
  /** Express 'trust proxy' setting. */
  trustProxy: boolean | number | string;
  /** ADMIN_ONLY: the games and their API are for signed-in admins only (before they open to everyone). */
  adminOnly: boolean;
  /** Static builds: Matchday at /, Road Atlas at /race/ and the admin panel at /admin/. */
  gameDir: string;
  raceDir: string;
  adminDir: string;
  migrationsDir: string;
  /**
   * An Android app that wraps the game (a Trusted Web Activity, e.g. made with PWABuilder): its package name
   * and signing-certificate SHA-256 fingerprints, published at /.well-known/assetlinks.json so the app opens
   * the game full screen without a browser address bar.
   */
  android: { packageName: string; sha256: string[] } | null;
}

/** The repository root: this file is at server/src (tests) or bundled into server/dist (production). */
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

export class ConfigError extends Error {}

function intIn(value: string | undefined, name: string, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new ConfigError(`${name} must be a whole number from ${min} to ${max} (got "${value}").`);
  return n;
}

const text = (value: string | undefined): string | null => (value !== undefined && value.trim() !== '' ? value.trim() : null);

/** On for 1, true, yes or on; off when unset, empty, 0, false, no or off. */
function flag(value: string | undefined, name: string): boolean {
  const v = value?.trim().toLowerCase() ?? '';
  if (['', '0', 'false', 'no', 'off'].includes(v)) return false;
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  throw new ConfigError(`${name} must be true or false (got "${value}").`);
}

/** mysql://user:pass@host:3306/db (user and password URL-encoded). */
export function parseDatabaseUrl(url: string): DbConfig {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ConfigError('DATABASE_URL is not a valid URL (expected mysql://user:password@host:3306/database).');
  }
  if (u.protocol !== 'mysql:' && u.protocol !== 'mysql2:') throw new ConfigError('DATABASE_URL must start with mysql://');
  const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!database) throw new ConfigError('DATABASE_URL needs a database name: mysql://user:password@host:3306/database');
  return {
    host: u.hostname || 'localhost',
    port: intIn(u.port || undefined, 'DATABASE_URL port', 3306, 1, 65535),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database,
  };
}

/** TRUST_PROXY: unset or false, true, a number of proxies, or a list of addresses/subnets. */
export function parseTrustProxy(value: string | undefined): boolean | number | string {
  const v = value?.trim() ?? '';
  if (v === '' || v === 'false' || v === '0') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

export function parseOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Relative paths are relative to where the command was run (npm sets INIT_CWD to that folder).
  const cwd = env.INIT_CWD || process.cwd();
  const dir = (value: string | undefined, fallback: string): string => (text(value) ? path.resolve(cwd, value!.trim()) : fallback);
  const url = text(env.DATABASE_URL);
  const db: DbConfig = url
    ? parseDatabaseUrl(url)
    : {
        host: text(env.DB_HOST) ?? 'localhost',
        port: intIn(env.DB_PORT, 'DB_PORT', 3306, 1, 65535),
        user: text(env.DB_USER) ?? 'matchday',
        password: env.DB_PASSWORD ?? '',
        database: text(env.DB_NAME) ?? 'matchday',
      };
  return {
    port: intIn(env.PORT, 'PORT', 3000, 1, 65535),
    db,
    adminUsername: text(env.ADMIN_USERNAME),
    adminPassword: env.ADMIN_PASSWORD ? env.ADMIN_PASSWORD : null,
    uploadDir: dir(env.UPLOAD_DIR, path.resolve(cwd, 'uploads')),
    corsOrigins: parseOrigins(env.CORS_ORIGINS),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    adminOnly: flag(env.ADMIN_ONLY, 'ADMIN_ONLY'),
    gameDir: dir(env.GAME_DIR, path.join(REPO_ROOT, 'games', 'match3', 'dist')),
    raceDir: dir(env.RACE_DIR, path.join(REPO_ROOT, 'games', 'race', 'dist')),
    adminDir: dir(env.ADMIN_DIR, path.join(REPO_ROOT, 'admin', 'dist')),
    migrationsDir: path.join(REPO_ROOT, 'server', 'migrations'),
    android: parseAndroid(env.ANDROID_PACKAGE, env.ANDROID_SHA256),
  };
}

/** ANDROID_PACKAGE=com.example.app and ANDROID_SHA256=AB:CD:... (comma separated for more than one key). */
export function parseAndroid(pkg: string | undefined, sha: string | undefined): Config['android'] {
  const packageName = text(pkg);
  const sha256 = (sha ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (!packageName && sha256.length === 0) return null;
  if (!packageName || !/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/.test(packageName)) throw new ConfigError(`ANDROID_PACKAGE must be a package name like com.example.matchday (got "${pkg ?? ''}").`);
  if (sha256.length === 0 || !sha256.every((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f)))
    throw new ConfigError('ANDROID_SHA256 must be the app signing key SHA-256 fingerprint: 32 hex pairs separated by colons.');
  return { packageName, sha256 };
}
