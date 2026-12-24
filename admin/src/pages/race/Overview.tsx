import type { AdminRaceChecksOpen, AdminRaceOverview } from '@server/admin-api';
import { api } from '../../api';
import { Card, ErrorBox, PageHeader, Spinner, Stat } from '../../components/ui';
import { count, duration, meters, num } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { Link } from '../../router';
import { DayColumns } from './DayColumns';
import { Bars, LevelLink, PLAYS_NOTE, playsTitle, RunsTable } from './parts';

/** How many levels wait for an admin, in words. */
const checksText = ({ waiting, reported }: AdminRaceChecksOpen): string =>
  [
    waiting === 1 ? 'A new level waits for your approval.' : waiting > 1 && `${num(waiting)} new levels wait for your approval.`,
    reported === 1 ? 'A level was reported as inappropriate.' : reported > 1 && `${num(reported)} levels were reported as inappropriate.`,
  ]
    .filter(Boolean)
    .join(' ');

/** Jaddeh at a glance. */
export function Overview() {
  const o = useLoad(() => api.get<AdminRaceOverview>('/race/overview'), []);
  const d = o.data;
  return (
    <>
      <PageHeader title="Jaddeh" />
      {o.error && <ErrorBox error={o.error} onRetry={o.reload} />}
      {!d ? (
        o.loading && <Spinner />
      ) : (
        <>
          {d.checks.waiting + d.checks.reported > 0 && (
            <Card title="Levels to check" className="requests-card" actions={<Link to="race/checks">Open the list →</Link>}>
              {checksText(d.checks)}
            </Card>
          )}
          <div className="stats">
            <Stat label="Plays" value={num(d.played.plays)} hint={`${num(d.plays7d)} in the last 7 days`} to="race/levels" />
            <Stat label="Players" value={num(d.players)} hint={`${num(d.newPlayers7d)} new in the last 7 days`} to="race/players" />
            <Stat label="Players this week" value={num(d.active7d)} hint="played in the last 7 days" to="race/players?sort=last_seen" />
            <Stat label="Time played" value={duration(d.played.seconds)} hint={`${meters(d.played.distance)} driven`} />
            <Stat
              label="Levels by players"
              value={num(d.levels.made)}
              hint={`${num(d.levels.published)} listed${d.levels.unpublished + d.levels.removed > 0 ? ` · ${num(d.levels.unpublished + d.levels.removed)} taken down` : ''}`}
              to="race/levels?kind=players"
            />
            <Stat label="Challenges" value={num(d.challenges.sent)} hint={`${num(d.challenges.going)} open now`} to="race/players?filter=challengers&sort=most_challenges" />
            <Stat label="Coins bought" value={num(d.bought.coins)} hint={`${count(d.bought.purchases, 'purchase')} by ${count(d.bought.buyers, 'player')}`} to="race/coins" />
            <Stat label="Bug reports" value={num(d.openReports)} hint="waiting for an answer" to="race/reports" />
          </div>
          <Card title="Plays a day">
            <DayColumns days={d.days} />
          </Card>
          <div className="two-even">
            <Card title="Most played levels" actions={<Link to="race/levels">All levels →</Link>}>
              <Bars none="No plays yet." rows={d.topLevels.map((l) => ({ key: l.id, name: <LevelLink level={l} />, n: l.plays, title: playsTitle(l) }))} />
            </Card>
            <Card title="Most used vehicles" actions={<Link to="race/vehicles">All vehicles →</Link>}>
              <Bars none="No plays yet." rows={d.topVehicles.map((v) => ({ key: v.id, name: v.name, n: v.plays, title: playsTitle(v) }))} />
            </Card>
          </div>
          <Card title="Latest plays">
            <RunsTable runs={d.recent} />
          </Card>
          <p className="muted small">{PLAYS_NOTE}</p>
        </>
      )}
    </>
  );
}
