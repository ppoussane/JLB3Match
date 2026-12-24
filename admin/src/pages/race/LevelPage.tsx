import { featureOf } from '@race/game/userLevels';
import type { RaceEndReason } from '@race/net/types';
import type { AdminRaceLevelDetails } from '@server/admin-api';
import { api } from '../../api';
import { Card, ErrorBox, PageHeader, Spinner, Stat } from '../../components/ui';
import { ago, count, date, dateTime, duration, meters, num } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { asLeft, Link } from '../../router';
import { KeepButton, LevelReportList } from './Checks';
import { BarCell, Bars, ChallengesTable, END_TEXT, LevelButtons, LevelPill, PlayerLink, PlayerPills, playsTitle, RunsTable } from './parts';
import { ReportList } from './ReportCard';

/** One level: how much it's played, by whom and with what, and who opened it. */
export function LevelPage({ id }: { id: string }) {
  const level = useLoad(() => api.get<AdminRaceLevelDetails>(`/race/levels/${encodeURIComponent(id)}`), [id]);
  const d = level.data;
  const back = (
    <Link to={asLeft('race/levels')} className="back">
      ← Levels
    </Link>
  );
  if (!d)
    return (
      <>
        <PageHeader title="Level" back={back} />
        {level.error ? <ErrorBox error={level.error} onRetry={level.reload} /> : <Spinner />}
      </>
    );
  const l = d.level;
  const mostPlays = Math.max(...d.drivers.map((p) => p.plays), 0);
  const ends = (Object.entries(d.endings) as [RaceEndReason, number][]).sort((a, b) => b[1] - a[1]);
  const openReports = d.levelReports.some((r) => !r.closedAt);
  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            <bdi>{l.name}</bdi> <LevelPill level={l} />
          </>
        }
      >
        <LevelButtons
          level={l}
          onChange={(x) => {
            level.setData((prev) => ({ ...prev!, level: x }));
            // The change may have put away what players reported about it.
            if (openReports) void level.reload();
          }}
        />
      </PageHeader>
      <p className="facts">
        {l.creator && d.settings ? (
          <>
            <span>
              Made by <PlayerLink user={l.creator} /> on {date(l.createdAt)} <PlayerPills player={l.creator} />
            </span>
            <span>
              {l.place}: {featureOf(d.settings).toLowerCase()}
            </span>
            <span>{count(l.price, 'coin')} to open</span>
            {l.renamed && <span>Named by an admin</span>}
            <span>{l.id}</span>
          </>
        ) : (
          <>
            <span>{l.place}</span>
            <span>{l.price ? `${count(l.price, 'coin')} to open` : 'Open from the start'}</span>
          </>
        )}
      </p>
      <div className="stats">
        <Stat label="Plays" value={num(l.plays)} hint={d.starts !== null && d.starts > l.plays ? `of ${num(d.starts)} started` : `last: ${ago(l.lastPlayedAt)}`} />
        <Stat label="Players" value={num(l.players)} hint="have driven it" />
        <Stat label="Opened by" value={num(l.opened)} hint={l.creator ? 'players paid to open it' : 'players have it open'} />
        <Stat label="Time played" value={duration(l.seconds)} hint={`${meters(l.distance)} driven`} />
        <Stat label="Longest run" value={meters(l.best)} hint={l.plays ? `${meters(l.distance / l.plays)} on average` : undefined} />
        {l.creator && <Stat label="Rating" value={l.ratings ? `${l.rating.toFixed(1)} ★` : '–'} hint={count(l.ratings, 'rating')} />}
        {l.creator && <Stat label="Coins earned" value={num(l.earned)} hint={`by ${l.creator.username}`} />}
      </div>
      <div className="two-even">
        <Card title="Vehicles used here">
          <Bars none="No plays yet." rows={d.vehicles.map((v) => ({ key: v.id, name: v.name, n: v.plays, title: playsTitle(v) }))} />
        </Card>
        <Card title="How the runs ended">
          {l.plays === 0 ? <p className="muted">No plays yet.</p> : <Bars none="" rows={ends.map(([reason, n]) => ({ key: reason, name: END_TEXT[reason], n }))} />}
        </Card>
      </div>
      <div className="two-even">
        <Card title="Who plays it">
          {d.drivers.length === 0 ? (
            <p className="muted">Nobody yet.</p>
          ) : (
            <div className="table-wrap scroll">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Plays</th>
                    <th className="num">Longest</th>
                    <th>Last</th>
                  </tr>
                </thead>
                <tbody>
                  {d.drivers.map((p) => (
                    <tr key={p.id}>
                      <td className="long-name">
                        <PlayerLink user={p} />
                      </td>
                      <BarCell n={p.plays} most={mostPlays} title={playsTitle(p)} />
                      <td className="num nowrap">{num(p.best)} m</td>
                      <td className="nowrap">{ago(p.lastPlayedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {d.drivers.length < l.players && <p className="muted small list-note">The {num(d.drivers.length)} who play it most.</p>}
        </Card>
        <Card title="Who opened it">
          {d.openers.length === 0 ? (
            <p className="muted">Nobody yet.</p>
          ) : l.creator ? (
            <div className="table-wrap scroll">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th className="num">Paid</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {d.openers.map((p) => (
                    <tr key={p.id}>
                      <td className="nowrap">
                        <PlayerLink user={p} />
                      </td>
                      <td className="num nowrap">{count(p.price ?? 0, 'coin')}</td>
                      <td className="nowrap" title={dateTime(p.at)}>
                        {ago(p.at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="chips scroll">
              {d.openers.map((p) => (
                <li key={p.id}>
                  <PlayerLink user={p} />
                </li>
              ))}
            </ul>
          )}
          {d.openers.length < l.opened && <p className="muted small list-note">The latest {num(d.openers.length)}.</p>}
        </Card>
      </div>
      <Card title="Latest plays">
        <RunsTable runs={d.recent} without="level" />
      </Card>
      {d.challenges.length > 0 && (
        <Card title="Challenges here">
          <ChallengesTable challenges={d.challenges} without="level" />
        </Card>
      )}
      {d.levelReports.length > 0 && (
        <Card title="Reported as inappropriate" actions={openReports && <KeepButton level={l} onDone={level.reload} />}>
          <LevelReportList reports={d.levelReports} />
        </Card>
      )}
      {d.reports.length > 0 && (
        <Card title="Bugs reported here">
          <ReportList reports={d.reports} onChange={level.reload} />
        </Card>
      )}
    </>
  );
}
