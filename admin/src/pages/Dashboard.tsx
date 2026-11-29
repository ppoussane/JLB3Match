import type { AdminSeason, DashboardResponse } from '@server/admin-api';
import { api } from '../api';
import { Card, ErrorBox, PageHeader, Spinner, StatusPill } from '../components/ui';
import { num, pct } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { Link } from '../router';

export function Dashboard() {
  const dash = useLoad(() => api.get<DashboardResponse>('/dashboard'), []);
  const seasons = useLoad(async () => (await api.get<{ seasons: AdminSeason[] }>('/seasons')).seasons, []);
  const seasonName = new Map((seasons.data ?? []).map((s) => [s.id, s.name]));
  const d = dash.data;

  return (
    <>
      <PageHeader title="Dashboard" />
      {dash.error && <ErrorBox error={dash.error} onRetry={dash.reload} />}
      {!d ? (
        dash.loading && <Spinner />
      ) : (
        <>
          <div className="stats">
            <Stat label="Players" value={num(d.users)} />
            <Stat label="New this week" value={num(d.newUsers7d)} />
            <Stat label="Levels played today" value={num(d.runsToday)} hint="since midnight UTC" />
            <Stat label="Levels won today" value={num(d.winsToday)} hint={d.runsToday ? `${pct(d.winsToday / d.runsToday)} of plays` : undefined} />
          </div>
          <Card title="Levels">
            {d.levels.length === 0 ? (
              <p className="muted">No levels yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Season</th>
                      <th>Level</th>
                      <th>Status</th>
                      <th className="num">Plays</th>
                      <th className="num">Wins</th>
                      <th>Win rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.levels.map((l) => (
                      <tr key={l.levelId}>
                        <td className="muted">{seasonName.get(l.seasonId) ?? `Season ${l.seasonId}`}</td>
                        <td>
                          <Link to={`levels/${l.levelId}`}>{l.name || 'Untitled'}</Link>
                        </td>
                        <td>
                          <StatusPill status={l.status} />
                        </td>
                        <td className="num">{num(l.plays)}</td>
                        <td className="num">{num(l.wins)}</td>
                        <td>
                          <div className="rate">
                            <div className="rate-bar">
                              <div style={{ width: `${Math.round((l.winRate ?? 0) * 100)}%` }} />
                            </div>
                            <span>{pct(l.winRate)}</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}
