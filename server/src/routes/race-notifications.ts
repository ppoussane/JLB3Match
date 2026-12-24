/**
 * A Jaddeh player's notifications (/api/race/notifications; what they are in notifications.ts): the list for the bell,
 * and marking them read. The game asks for the list about once a minute while it's open, so it first ends what time
 * has ended in the player's challenges: those results are notifications too. Games that know about answers to bug
 * reports say so (`reports`); the ones from before get neither those, nor any kind that came later, nor a count that
 * includes them.
 */
import { Router } from 'express';
import type { RaceNotificationsUnread } from '@race/net/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { settleChallenges } from '../challenges';
import { LATER_KINDS, notificationList, unreadNotifications } from '../notifications';
import { int, obj } from '../validate';

export function raceNotificationRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e: unknown) => log.error('last_seen_at update failed', e));

  r.get('/', signedIn, async (req, res) => {
    const u = req.user!;
    await settleChallenges(db, u.id, now());
    res.setHeader('Cache-Control', 'no-store');
    res.json(await notificationList(db, u.id, req.query.reports === '1'));
  });

  // The player has seen the list up to `upTo` (the newest they were shown).
  r.post('/read', signedIn, async (req, res) => {
    const u = req.user!;
    const body = obj(req.body);
    const upTo = int(body.upTo, 'upTo', 0, Number.MAX_SAFE_INTEGER);
    const reports = body.reports === true;
    await db.run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND game = 'jaddeh' AND id <= ? AND read_at IS NULL${reports ? '' : ` AND kind NOT IN ${LATER_KINDS}`}`, [
      now(),
      u.id,
      upTo,
    ]);
    const out: RaceNotificationsUnread = { unread: await unreadNotifications(db, u.id, reports) };
    res.json(out);
  });

  return r;
}
