/**
 * The games server: waits for MySQL, migrates, seeds an empty database with Matchday's built-in content
 * (or adds built-in seasons that came later to an older one), creates the first admin, then serves the
 * API, Tarkib (/tarkib/), Jaddeh (/jaddeh/) and the admin panel (/admin/).
 */
import { mkdir } from 'node:fs/promises';
import { createApp } from './app';
import { settleDueChallenges } from './challenges';
import { ConfigError, loadConfig } from './config';
import { ContentCache, loadContentRows } from './content';
import { createDb, waitForDb } from './db';
import { consoleLogger as log } from './log';
import { migrate } from './migrate';
import { NOTIFICATION_DAYS } from './notifications';
import { Pusher, pushKeys, webPushSender } from './push';
import { adminLimits } from './routes/admin';
import { limits } from './routes/public';
import { codeLimits } from './routes/codes';
import { GUEST_RUN_MS, raceLimits, STALE_RUN_MS } from './routes/race';
import { challengeLimits } from './routes/race-challenges';
import { pushLimits } from './routes/race-push';
import { reportLimits } from './routes/race-reports';
import { levelLimits } from './routes/race-levels';
import { storeLimits } from './routes/race-store';
import { applyBuiltinUpdates, ensureAdmin, seedIfEmpty } from './seed';

const CONTENT_REFRESH_MS = 3 * 60 * 1000;
const CLEANUP_MS = 60 * 60 * 1000;
/** How often time-outs in challenges are ended, and new notifications sent as alerts (push.ts). */
const SETTLE_MS = 60 * 1000;
const PUSH_MS = 5 * 1000;

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDb(config.db);
  log.info(`Connecting to MySQL at ${config.db.host}:${config.db.port}/${config.db.database} as ${config.db.user}`);
  await waitForDb(db, log.warn);

  // One server at a time migrates and seeds (named locks belong to a connection, so use one).
  await db.withConnection(async (c) => {
    const lock = await c.one<{ ok: number | null }>("SELECT GET_LOCK('matchday_setup', 120) AS ok");
    if (Number(lock?.ok) !== 1) throw new Error('Timed out waiting for another server to finish setting up the database.');
    try {
      const applied = await migrate(c, config.migrationsDir, log.info);
      if (!applied.length) log.info('Database schema is up to date.');
      if (await seedIfEmpty(c)) log.info('Empty database: added the built-in teams, stadiums, seasons and levels.');
      for (const name of await applyBuiltinUpdates(c)) log.info(`Added built-in content: ${name}.`);
      await ensureAdmin(c, config.adminUsername, config.adminPassword, new Date(), log);
    } finally {
      await c.one("SELECT RELEASE_LOCK('matchday_setup') AS released");
    }
  });

  const content = new ContentCache(() => loadContentRows(db), CONTENT_REFRESH_MS, (e) => log.error('Content refresh failed', e));
  await content.refresh();
  await mkdir(config.uploadDir, { recursive: true });

  const app = createApp({ db, config, content, log, now: () => new Date() });
  const keys = config.push ? pushKeys(config.push) : null;
  const clock = () => new Date();
  const pusher = keys ? new Pusher(db, webPushSender(keys, log, clock), clock) : null;
  if (!pusher) log.info('Alerts by web push are off: no VAPID keys (see config.ts).');
  const server = app.listen(config.port, (err?: Error) => {
    // Express 5 calls back with the error when the port can't be used (e.g. already taken).
    if (err) {
      log.error(`Could not listen on port ${config.port}`, err);
      process.exit(1);
    }
    log.info(`Games server listening on http://localhost:${config.port} (Tarkib at /tarkib/, Jaddeh at /jaddeh/, admin at /admin/)`);
  });

  const timers = [
    setInterval(() => content.refresh().catch((e) => log.error('Content refresh failed', e)), CONTENT_REFRESH_MS),
    setInterval(() => {
      db.run('DELETE FROM sessions WHERE expires_at < ? LIMIT 10000', [new Date()]).catch((e) => log.error('Session cleanup failed', e));
      db.run("DELETE FROM race_runs WHERE status = 'started' AND started_at < ? LIMIT 10000", [new Date(Date.now() - STALE_RUN_MS)]).catch((e) =>
        log.error('Road Atlas run cleanup failed', e),
      );
      db.run('DELETE FROM race_runs WHERE user_id IS NULL AND started_at < ? LIMIT 10000', [new Date(Date.now() - GUEST_RUN_MS)]).catch((e) =>
        log.error('Road Atlas guest run cleanup failed', e),
      );
      db.run('DELETE FROM auth_codes WHERE expires_at < ? LIMIT 10000', [new Date(Date.now() - 24 * 3600 * 1000)]).catch((e) => log.error('Sign-in code cleanup failed', e));
      db.run('DELETE FROM notifications WHERE created_at < ? LIMIT 10000', [new Date(Date.now() - NOTIFICATION_DAYS * 24 * 3600 * 1000)]).catch((e) =>
        log.error('Notification cleanup failed', e),
      );
      const limiters = [limits, adminLimits, raceLimits, codeLimits, levelLimits, storeLimits, challengeLimits, pushLimits, reportLimits].flatMap((group) => Object.values(group));
      for (const l of limiters) l.sweep();
    }, CLEANUP_MS),
    setInterval(() => void settleDueChallenges(db, new Date()).catch((e) => log.error('Ending challenges failed', e)), SETTLE_MS),
    ...(pusher ? [setInterval(() => void pusher.drain().catch((e) => log.error('Sending alerts failed', e)), PUSH_MS)] : []),
  ];
  for (const t of timers) t.unref();

  let stopping = false;
  const stop = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    log.info(`${signal}: shutting down`);
    for (const t of timers) clearInterval(t);
    server.close(() => {
      db.close().finally(() => process.exit(0));
    });
    // Don't wait forever for keep-alive connections.
    setTimeout(() => process.exit(0), 10_000).unref();
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

main().catch((e) => {
  if (e instanceof ConfigError) log.error(`Configuration error: ${e.message}`);
  else log.error('The server could not start', e);
  process.exit(1);
});
