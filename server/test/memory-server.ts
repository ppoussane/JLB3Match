/**
 * The real games server on in-memory tables instead of MySQL, for trying accounts, Road Atlas and admin
 * sign-in (ADMIN_USERNAME, ADMIN_PASSWORD, ADMIN_ONLY) on a computer without a database. Matchday's levels and
 * the admin panel's pages need MySQL. Everything is gone when it stops. Start it with `npm run dev:memory`
 * (see memory-server.mjs).
 */
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { consoleLogger as log } from '../src/log';
import { ensureAdmin } from '../src/seed';
import { rowsFrom } from './helpers';
import { memoryDb } from './memorydb';

const config = loadConfig();
const { db } = memoryDb();
await ensureAdmin(db, config.adminUsername, config.adminPassword, new Date(), log);
const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
const app = createApp({ db, config, content, log, now: () => new Date() });
app.listen(config.port, (err?: Error) => {
  if (err) {
    log.error(`Could not listen on port ${config.port}`, err);
    process.exit(1);
  }
  log.info(`In-memory games server on http://localhost:${config.port} (accounts and Road Atlas only; data is lost on exit)`);
});
