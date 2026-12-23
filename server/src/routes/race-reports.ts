/**
 * Bugs reported from Jaddeh (/api/race/reports): signed-in players only, so there's someone to answer (an admin does,
 * in the admin panel; see reports.ts).
 */
import { Router } from 'express';
import { isUserLevelId, userLevelNumber } from '@race/game/userLevels';
import { REPORT_MAX, REPORT_MIN, REPORTS_PER_HOUR } from '@race/net/reportRules';
import type { RaceReportSent } from '@race/net/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { HttpError, invalid } from '../errors';
import { wantsPersian } from '../i18n';
import { raceCar, raceLevel } from '../race';
import { RateLimiter, rateLimit } from '../ratelimit';
import { addReport, APP_MARK } from '../reports';
import { findLevel } from '../userlevels';
import { obj } from '../validate';

export const reportLimits = {
  sends: new RateLimiter(REPORTS_PER_HOUR, 3600 * 1000),
};

/** Where the store app's requests come from: Capacitor's own address on the phone (the game's website isn't there). */
const APP_ORIGIN = 'https://localhost';

export function raceReportRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e: unknown) => log.error('last_seen_at update failed', e));

  r.post(
    '/',
    signedIn,
    rateLimit(reportLimits.sends, (req) => `race-reports:${req.user!.id}`),
    async (req, res) => {
      const u = req.user!;
      const body = obj(req.body);
      // Lines stay; other control characters don't.
      const message =
        typeof body.message === 'string'
          ? body.message
              .replace(/\r\n?/g, '\n')
              .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
              .trim()
          : '';
      if ([...message].length < REPORT_MIN) throw invalid('Say what went wrong in a few words.');
      if ([...message].length > REPORT_MAX) throw invalid(`Say it in ${REPORT_MAX} letters or fewer.`);
      const levelId = body.levelId ?? null;
      if (levelId !== null) {
        // (A level that was removed since may well be what the report is about.)
        const known = typeof levelId === 'string' && (isUserLevelId(levelId) ? await findLevel(db, userLevelNumber(levelId)!, u.id) : raceLevel(levelId));
        if (!known) throw new HttpError(404, 'level_not_found', "That level isn't available.");
      }
      const car = typeof body.carId === 'string' ? raceCar(body.carId) : null;
      if (body.carId !== undefined && body.carId !== null && !car) throw invalid('Pick one of the cars in the game.');
      const device = `${req.headers.origin === APP_ORIGIN ? APP_MARK : ''}${req.headers['user-agent'] ?? ''}`.slice(0, 300);
      const id = await addReport(db, {
        userId: u.id,
        levelId: levelId as string | null,
        carId: car?.cls.id ?? null,
        message,
        lang: wantsPersian(req) ? 'fa' : 'en',
        device,
        at: now(),
      });
      log.info(`Jaddeh bug report ${id} from ${u.username}`);
      const out: RaceReportSent = { id };
      res.status(201).json(out);
    },
  );

  return r;
}
