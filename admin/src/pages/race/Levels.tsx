import {
  type AdminRaceLevel,
  type AdminRaceLevelKind,
  type AdminRaceLevelSort,
  type AdminRaceLevelsResponse,
  type AdminRaceLevelState,
  type AdminRacePeriod,
} from '@server/admin-api';
import { api } from '../../api';
import { ErrorBox, PageHeader, Pager, Select, Spinner } from '../../components/ui';
import { ago, count, num } from '../../lib/format';
import { useDebounced, useLoad } from '../../lib/hooks';
import { Link, useQuery } from '../../router';
import { BarCell, LevelButtons, LevelPill, PAGE, PlayerLink, PLAYS_NOTE, playsTitle, SortBy, stars, STATE_TEXT } from './parts';

const KINDS: [AdminRaceLevelKind, string][] = [
  ['all', 'All levels'],
  ['game', "Jaddeh's own levels"],
  ['players', "Players' levels"],
];
const STATES: [AdminRaceLevelState | '', string][] = [['', 'Any status'], ...(Object.entries(STATE_TEXT) as [AdminRaceLevelState, string][])];
const SORTS: [AdminRaceLevelSort, string][] = [
  ['most_played', 'Most played first'],
  ['least_played', 'Least played first'],
  ['most_opened', 'Opened by most first'],
  ['least_opened', 'Opened by fewest first'],
  ['best_rated', 'Best rated first'],
  ['most_earned', 'Most coins earned first'],
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
];
export const PERIODS: [AdminRacePeriod, string][] = [
  ['all', 'Plays: all time'],
  ['30d', 'Plays: last 30 days'],
  ['7d', 'Plays: last 7 days'],
];

/** The game's own levels and players' together: how much each is played, and what an admin can do to the players'. */
export function Levels() {
  const [q, set] = useQuery({ search: '', kind: 'all', status: '', sort: 'most_played', period: 'all', from: '0' });
  const search = useDebounced(q.search.trim(), 300);
  const from = Number(q.from) || 0;
  const list = useLoad(
    () =>
      api.get<AdminRaceLevelsResponse>(
        `/race/levels?${new URLSearchParams({ search, kind: q.kind, status: q.status, sort: q.sort, period: q.period, offset: String(from), limit: String(PAGE) })}`,
      ),
    [search, q.kind, q.status, q.sort, q.period, from],
  );
  const d = list.data;
  // The answer to a change counts all its plays: the list may show those of a week.
  const changed = (l: AdminRaceLevel): void =>
    list.setData((x) => ({
      ...x!,
      levels: x!.levels.map((o) =>
        o.id === l.id ? { ...l, plays: o.plays, players: o.players, distance: o.distance, seconds: o.seconds, best: o.best, lastPlayedAt: o.lastPlayedAt } : o,
      ),
    }));
  const order = { value: q.sort, onChange: (sort: AdminRaceLevelSort) => set({ sort }) };
  return (
    <>
      <PageHeader title="Levels" />
      <div className="toolbar">
        <input type="search" className="search" placeholder="Search by name, place, maker or id (u12)" value={q.search} onChange={(e) => set({ search: e.target.value })} />
        <Select label="Whose levels" value={q.kind} options={KINDS as [string, string][]} onChange={(kind) => set({ kind })} />
        <Select label="Status" value={q.status} options={STATES as [string, string][]} onChange={(status) => set({ status })} />
        <Select label="Plays counted" value={q.period} options={PERIODS as [string, string][]} onChange={(period) => set({ period })} />
        <Select label="Order" value={q.sort} options={SORTS as [string, string][]} onChange={(sort) => set({ sort })} />
      </div>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        list.loading && <Spinner />
      ) : (
        <>
          <p className="list-sum">
            {count(d.total, 'level')} · {count(d.plays, 'play')}
          </p>
          {d.levels.length === 0 ? (
            <p className="muted">No levels found.</p>
          ) : (
            <div className={`table-wrap card${list.loading ? ' stale' : ''}`}>
              <table className="table name-first">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th>Made by</th>
                    <th>
                      <SortBy most="most_played" least="least_played" {...order}>
                        Plays
                      </SortBy>
                    </th>
                    <th className="num">Players</th>
                    <th className="num" title="Players who have the level open: they paid for it, or it's open from the start">
                      <SortBy most="most_opened" least="least_opened" {...order}>
                        Opened by
                      </SortBy>
                    </th>
                    <th>Rating</th>
                    <th>Last played</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {d.levels.map((l) => (
                    <tr key={l.id} className={l.status === 'removed' ? 'banned' : ''}>
                      <td>
                        <Link to={`race/levels/${l.id}`} className="row-title">
                          <bdi>{l.name}</bdi>
                        </Link>{' '}
                        {l.creator && l.status !== 'published' && <LevelPill level={l} />}
                        <div className="muted small">
                          {l.place} · {l.price ? count(l.price, 'coin') : 'free'}
                        </div>
                      </td>
                      <td className="nowrap">{l.creator ? <PlayerLink user={l.creator} /> : <span className="muted">Jaddeh</span>}</td>
                      <BarCell n={l.plays} most={d.mostPlays} title={playsTitle(l)} />
                      <td className="num">{num(l.players)}</td>
                      <td className="num">{num(l.opened)}</td>
                      <td className="nowrap">{stars(l)}</td>
                      <td className="nowrap">{ago(l.lastPlayedAt)}</td>
                      <td className="actions">
                        <LevelButtons level={l} onChange={changed} inList />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager from={from} size={PAGE} total={d.total} onChange={(n) => set({ from: String(n) })} />
          <p className="muted small list-note">{PLAYS_NOTE}</p>
        </>
      )}
    </>
  );
}
