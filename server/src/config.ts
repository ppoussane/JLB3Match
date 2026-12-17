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
  /** Static builds: Tarkib (gameDir) at /tarkib/, Jaddeh (raceDir) at /jaddeh/ and the admin panel at /admin/. */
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
  /**
   * "Continue with Google": an OAuth client of the type "Web application" from Google Cloud's console
   * (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET); null: the games don't offer it.
   */
  google: GoogleConfig | null;
  /** SMS_SIGN_IN: whether players can sign in with a code by text message (off: email and password, and Google when set up). */
  smsSignIn: boolean;
  /** SMS_PROVIDER: who sends sign-in codes by text message ('log': nobody yet, they go to the log). */
  smsProvider: string;
  /** SMS_DAILY_LIMIT: text messages sent per day at most. */
  smsDailyLimit: number;
  /** Checking coin purchases with the app stores (see stores.ts); a store without keys is off. */
  stores: StoresConfig;
  /** Jaddeh's alerts by web push (push.ts): the server's key pair and contact; null: the game doesn't offer them. */
  push: PushConfig | null;
}

export interface GoogleConfig {
  /** Like 1234-abc.apps.googleusercontent.com. The games get it too (GET /api/auth/options). */
  clientId: string;
  /** Only the server has it: it exchanges the sign-in popup's codes with Google. */
  clientSecret: string;
}

export interface StoresConfig {
  /**
   * Cafe Bazaar: the app's package name and its Pishkhan API secret, made in Pishkhan under the app's
   * "API پیشخان بازار" page (BAZAAR_PACKAGE, BAZAAR_API_SECRET).
   */
  bazaar: { packageName: string; apiSecret: string } | null;
  /** Myket: the app's package name and its access token from the developer panel's in-app products page (MYKET_PACKAGE, MYKET_ACCESS_TOKEN). */
  myket: { packageName: string; accessToken: string } | null;
  /** RACE_TEST_PURCHASES: accept made-up purchases from the 'test' store. For development only. */
  test: boolean;
}

/**
 * Web push keys (VAPID, RFC 8292), made once with `npm run push-keys` in server/: VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY, base64url. Browsers tie each player's alerts to the public key, so changing the pair turns
 * everyone's alerts off until they open the game again. VAPID_SUBJECT is how push services can reach whoever
 * runs the server: the site's address (https://…) or an email address (mailto:…).
 */
export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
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
    google: parseGoogle(env),
    smsSignIn: flag(env.SMS_SIGN_IN, 'SMS_SIGN_IN'),
    smsProvider: text(env.SMS_PROVIDER)?.toLowerCase() ?? 'log',
    smsDailyLimit: intIn(env.SMS_DAILY_LIMIT, 'SMS_DAILY_LIMIT', 500, 0, 1_000_000),
    stores: parseStores(env),
    push: parsePush(env),
  };
}

const base64urlBytes = (v: string): number => (/^[\w-]+$/.test(v) ? Buffer.from(v, 'base64url').length : -1);

/** VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT: all three, or none. */
export function parsePush(env: NodeJS.ProcessEnv): PushConfig | null {
  const publicKey = text(env.VAPID_PUBLIC_KEY);
  const privateKey = text(env.VAPID_PRIVATE_KEY);
  const subject = text(env.VAPID_SUBJECT);
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject)
    throw new ConfigError('Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together (npm run push-keys in server/ makes the keys), or none of them.');
  // A P-256 public key (uncompressed: 65 bytes) and private key (32 bytes).
  if (base64urlBytes(publicKey) !== 65 || base64urlBytes(privateKey) !== 32)
    throw new ConfigError('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be the keys npm run push-keys makes.');
  if (!/^(https:\/\/[^\s/]+|mailto:\S+@\S+)/.test(subject))
    throw new ConfigError("VAPID_SUBJECT must be the site's address (https://example.com) or an email address (mailto:you@example.com).");
  return { publicKey, privateKey, subject };
}

const PACKAGE_RE = /^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/;

/** GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET: both, or neither. */
export function parseGoogle(env: NodeJS.ProcessEnv): GoogleConfig | null {
  const clientId = text(env.GOOGLE_CLIENT_ID);
  const clientSecret = text(env.GOOGLE_CLIENT_SECRET);
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) throw new ConfigError('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (from the same OAuth client), or neither.');
  // The two are easy to swap when pasting them in.
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new ConfigError('GOOGLE_CLIENT_ID must look like 1234-abc.apps.googleusercontent.com.');
  return { clientId, clientSecret };
}

export function parseStores(env: NodeJS.ProcessEnv): StoresConfig {
  const pkg = (name: string): string | null => {
    const v = text(env[name]);
    if (v && !PACKAGE_RE.test(v)) throw new ConfigError(`${name} must be a package name like com.example.roadatlas (got "${v}").`);
    return v;
  };
  const bazaarPackage = pkg('BAZAAR_PACKAGE');
  const bazaarSecret = text(env.BAZAAR_API_SECRET);
  const myketPackage = pkg('MYKET_PACKAGE');
  const myketToken = text(env.MYKET_ACCESS_TOKEN);
  return {
    bazaar: bazaarPackage && bazaarSecret ? { packageName: bazaarPackage, apiSecret: bazaarSecret } : null,
    myket: myketPackage && myketToken ? { packageName: myketPackage, accessToken: myketToken } : null,
    test: flag(env.RACE_TEST_PURCHASES, 'RACE_TEST_PURCHASES'),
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
