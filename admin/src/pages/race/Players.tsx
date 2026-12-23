import type { AdminRacePlayerFilter, AdminRacePlayersResponse, AdminRacePlayerSort } from '@server/admin-api';
import { api } from '../../api';
import { ErrorBox, PageHeader, Pager, Select, Spinner } from '../../components/ui';
import { ago, count, date, meters, num } from '../../lib/format';
import { useDebounced, useLoad } from '../../lib/hooks';
import { Link, useQuery } from '../../router';
import { BarCell, PAGE, PlayerPills, SortBy } from './parts';

const FILTERS: [AdminRacePlayerFilter, string][] = [
  ['all', 'All players'],
  ['makers', 'Made a level'],
  ['buyers', 'Bought coins'],
  ['challengers', 'Took part in challenges'],
  ['stopped', 'Banned from making levels'],
  ['banned', 'Banned'],
];
const SORTS: [AdminRacePlayerSort, string][] = [
  ['most_played', 'Most plays first'],
  ['least_played', 'Fewest plays first'],
  ['most_levels', 'Most levels made first'],
  ['most_challenges', 'Most challenges first'],
  ['most_bought', 'Most coins bought first'],
  ['most_coins', 'Most coins first'],
  ['last_seen', 'Last seen first'],
  ['newest', 'Newest first'],
];

/** Everyone who has an account from Jaddeh or has played it, with what they've done there. */
export function Players() {
  const [q, set] = useQuery({ search: '', filter: 'all', sort: 'most_played', from: '0' });
  const search = useDebounced(q.search.trim(), 300);
  const from = Number(q.from) || 0;
  const list = useLoad(
    () => api.get<AdminRacePlayersResponse>(`/race/players?${new URLSearchParams({ search, filter: q.filter, sort: q.sort, offset: String(from), limit: String(PAGE) })}`),
    [search, q.filter, q.sort, from],
  );
  const d = list.data;
  const most = Math.max(0, ...(d?.players ?? []).map((p) => p.plays));
  const by = (label: string, most: AdminRacePlayerSort, least?: AdminRacePlayerSort) => (
    <SortBy value={q.sort} most={most} least={least} onChange={(sort) => set({ sort })}>
      {label}
    </SortBy>
  );
  return (
    <>
      <PageHeader title="Players" />
      <div className="toolbar">
        <input type="search" className="search" placeholder="Search by username, mobile number, email or id" value={q.search} onChange={(e) => set({ search: e.target.value })} />
        <Select label="Which players" value={q.filter} options={FILTERS as [string, string][]} onChange={(filter) => set({ filter })} />
        <Select label="Order" value={q.sort} options={SORTS as [string, string][]} onChange={(sort) => set({ sort })} />
      </div>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        list.loading && <Spinner />
      ) : (
        <>
          <p className="list-sum">{count(d.total, 'player')}</p>
          {d.players.length === 0 ? (
            <p className="muted">No players found.</p>
          ) : (
            <div className={`table-wrap card${list.loading ? ' stale' : ''}`}>
              <table className="table name-first">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>{by('Plays', 'most_played', 'least_played')}</th>
                    <th className="num">Driven</th>
                    <th className="num">{by('Levels made', 'most_levels')}</th>
                    <th className="num" title="Challenges they sent or got, and the ones they won">
                      {by('Challenges', 'most_challenges')}
                    </th>
                    <th className="num">{by('Coins', 'most_coins')}</th>
                    <th className="num">{by('Bought', 'most_bought')}</th>
                    <th>{by('Last seen', 'last_seen')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.players.map((p) => (
                    <tr key={p.id} className={p.banned ? 'banned' : ''}>
                      <td className="nowrap">
                        <Link to={`race/players/${p.id}`} className="row-title">
                          {p.username}
                        </Link>{' '}
                        <span className="muted">#{p.id}</span> <PlayerPills player={p} />
                        <div className="muted small">Joined {date(p.createdAt)}</div>
                      </td>
                      <BarCell n={p.plays} most={most} title={p.lastPlayedAt ? `Last played ${ago(p.lastPlayedAt)}` : undefined} />
                      <td className="num nowrap">{meters(p.distance)}</td>
                      <td className="num">{num(p.levels)}</td>
                      <td className="num nowrap" title={`${num(p.challengesSent)} sent, ${num(p.challengesReceived)} received, ${num(p.challengesWon)} won`}>
                        {num(p.challengesSent + p.challengesReceived)} <span className="muted">({num(p.challengesWon)} won)</span>
                      </td>
                      <td className="num">{num(p.coins)}</td>
                      <td className="num">{num(p.coinsBought)}</td>
                      <td className="nowrap">{ago(p.lastSeenAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager from={from} size={PAGE} total={d.total} onChange={(n) => set({ from: String(n) })} />
        </>
      )}
    </>
  );
}
