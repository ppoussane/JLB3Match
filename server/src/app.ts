import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import type { Config } from './config';
import type { ContentCache } from './content';
import type { Db } from './db';
import { HttpError } from './errors';
import { localized } from './i18n';
import { adminOnly } from './gate';
import { createGoogleAuth, type GoogleAuth } from './google';
import type { Logger } from './log';
import { createMessenger, type Messenger } from './messaging';
import { accountRoutes } from './routes/account';
import { adminRoutes } from './routes/admin';
import { codeRoutes } from './routes/codes';
import { googleRoutes } from './routes/google';
import { publicRoutes } from './routes/public';
import { raceRoutes } from './routes/race';

export interface Deps {
  db: Db;
  config: Config;
  content: ContentCache;
  log: Logger;
  now: () => Date;
  /** Sends sign-in codes (default: from the config's SMS settings). */
  messenger?: Messenger;
  /** Exchanges Google sign-in codes (default: from the config's GOOGLE_CLIENT_ID and SECRET; null: no Google sign-in). */
  google?: GoogleAuth | null;
}

/** Lets the listed origins (e.g. a Capacitor app) call the API. Tokens go in a header, so no cookies are involved. */
export function cors(origins: readonly string[]): RequestHandler {
  const any = origins.includes('*');
  const allowed = new Set(origins);
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (any || allowed.has(origin))) {
      res.setHeader('Access-Control-Allow-Origin', any ? '*' : origin);
      res.vary('Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Max-Age', '86400');
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

/** Serves a Vite build: hashed files under assets/ are cached for a year, everything else is revalidated. */
function staticBuild(dir: string): RequestHandler {
  return express.static(dir, {
    index: 'index.html',
    setHeaders(res, file) {
      const hashed = file.split(path.sep).includes('assets');
      res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}

/**
 * Addresses that moved when the games did, to charehco.ir: Jaddeh (then Road Atlas) was at /race/, and Tarkib (then
 * Matchday) at /, where the site's home page is now. The home page comes from the web server in front of this one
 * (deploy/vps/setup-nginx.sh), so / only gets here without it: then it leads to Tarkib. /aadmin is a second way in to
 * the admin panel.
 */
const movedPaths: RequestHandler = (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const p = req.path;
  const query = req.url.slice(p.length);
  if (p === '/race' || p.startsWith('/race/')) return res.redirect(301, `/jaddeh/${p.slice('/race/'.length)}${query}`);
  if (p === '/aadmin' || p === '/aadmin/') return res.redirect(301, '/admin/');
  if (p === '/' || p === '/index.html') return res.redirect(302, `/tarkib/${query}`);
  next();
};

/** Single-page app fallback: paths without a file extension get index.html. */
function spaFallback(dir: string, prefix: string): RequestHandler {
  const index = path.join(dir, 'index.html');
  return (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.path.startsWith(prefix) || path.extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  };
}

export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);
    // Messages in the game's language (Accept-Language: fa from the games in Persian).
    const say = (message: string) => localized(req, message);
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.code, message: say(err.message), ...err.extra });
      return;
    }
    const e = err as { type?: string; status?: number; statusCode?: number; message?: string };
    const status = e.status ?? e.statusCode;
    if (e.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'invalid_json', message: 'The request body is not valid JSON.' });
    } else if (e.type === 'entity.too.large') {
      res.status(413).json({ error: 'too_large', message: 'The request body is too large.' });
    } else if (status === 404) {
      res.status(404).json({ error: 'not_found', message: say('Not found.') });
    } else if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({ error: 'bad_request', message: e.message ?? 'Bad request.' });
    } else {
      log.error(`${req.method} ${req.originalUrl} failed`, err);
      res.status(500).json({ error: 'server_error', message: say('Something went wrong on the server. Try again.') });
    }
  };
}

export function createApp(deps: Deps): express.Express {
  const { config, log } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('etag', 'weak');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Before the admin-only gate, so old addresses lead everyone to the new ones.
  app.use(movedPaths);
  // Until the games open to everyone: signed-in admins only (see gate.ts).
  if (config.adminOnly) app.use(adminOnly(deps.db, deps.now));

  app.use('/api', cors(config.corsOrigins), (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', express.json({ limit: '512kb' }));
  app.use('/api/admin', adminRoutes(deps));
  app.use('/api/race', raceRoutes(deps));
  // Google sign-in, if set up: off, the games hide its button and no message points players to it.
  const google = deps.google !== undefined ? deps.google : config.google && createGoogleAuth(config.google, log, deps.now);
  app.use('/api/auth', codeRoutes({ ...deps, google, messenger: deps.messenger ?? createMessenger(config, log) }), googleRoutes({ ...deps, google }));
  app.use('/api', accountRoutes(deps));
  app.use('/api', publicRoutes(deps));
  app.use('/api', (req, _res, next) => next(new HttpError(404, 'not_found', `No API endpoint ${req.method} ${req.originalUrl}.`)));

  // Android app links for an app that wraps the game (see Config.android).
  app.get('/.well-known/assetlinks.json', (_req, res, next) => {
    if (!config.android) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: config.android.packageName, sha256_cert_fingerprints: config.android.sha256 },
      },
    ]);
  });

  // Uploaded images have random names and never change. CORS too, so an app build can draw them into WebGL textures.
  app.use('/uploads', cors(config.corsOrigins), express.static(config.uploadDir, { maxAge: '365d', immutable: true, index: false, dotfiles: 'deny', fallthrough: false }));

  if (existsSync(path.join(config.adminDir, 'index.html'))) {
    app.use('/admin', (_req, res, next) => {
      res.setHeader('X-Frame-Options', 'DENY');
      next();
    });
    app.use('/admin', staticBuild(config.adminDir));
    app.use(spaFallback(config.adminDir, '/admin/'));
  } else {
    log.warn(`No admin build in ${config.adminDir}: /admin is not served (run npm run build).`);
  }
  const games = [
    ['/jaddeh', config.raceDir, 'Jaddeh'],
    ['/tarkib', config.gameDir, 'Tarkib'],
  ] as const;
  for (const [prefix, dir, name] of games) {
    if (!existsSync(path.join(dir, 'index.html'))) {
      log.warn(`No ${name} build in ${dir}: ${prefix}/ is not served (run npm run build).`);
      continue;
    }
    // (Routes ignore a trailing slash, so check the path itself.)
    app.get(prefix, (req, res, next) => (req.path === prefix ? res.redirect(301, `${prefix}/`) : next()));
    app.use(prefix, staticBuild(dir));
    app.use(spaFallback(dir, `${prefix}/`));
  }

  app.use((req, _res, next) => next(new HttpError(404, 'not_found', `Nothing at ${req.path}.`)));
  app.use(errorHandler(log));
  return app;
}
