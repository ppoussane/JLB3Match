import type { AdminRaceVehicle, AdminRaceVehiclesResponse } from '@server/admin-api';
import { api } from '../../api';
import { ErrorBox, PageHeader, Select, Spinner, Tabs } from '../../components/ui';
import { ago, count, meters, num } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { useQuery } from '../../router';
import { PERIODS } from './Levels';
import { BarCell, PLAYS_NOTE, playsTitle, SortBy } from './parts';

type Sort = 'most_used' | 'least_used' | 'most_owned' | 'least_owned' | 'dearest' | 'garage';
const SORTS: [Sort, string][] = [
  ['most_used', 'Most used first'],
  ['least_used', 'Least used first'],
  ['most_owned', 'Owned by most first'],
  ['least_owned', 'Owned by fewest first'],
  ['dearest', 'Most expensive first'],
  ['garage', "The garage's order"],
];
/** Ties stay in the garage's order. */
const ORDER: Record<Sort, (a: AdminRaceVehicle, b: AdminRaceVehicle) => number> = {
  most_used: (a, b) => b.plays - a.plays || b.players - a.players,
  least_used: (a, b) => a.plays - b.plays || a.players - b.players,
  most_owned: (a, b) => b.owners - a.owners || b.plays - a.plays,
  least_owned: (a, b) => a.owners - b.owners || a.plays - b.plays,
  dearest: (a, b) => b.price - a.price,
  garage: () => 0,
};

/** Every vehicle in the garage: which are driven most and least, and how many players have them. */
export function Vehicles() {
  const [q, set] = useQuery({ kind: 'all', sort: 'most_used', period: 'all' });
  const list = useLoad(async () => (await api.get<AdminRaceVehiclesResponse>(`/race/vehicles?period=${q.period}`)).vehicles, [q.period]);
  const rows = list.data?.filter((v) => q.kind === 'all' || v.kind === q.kind).sort(ORDER[q.sort as Sort] ?? ORDER.most_used);
  const most = Math.max(0, ...(rows ?? []).map((v) => v.plays));
  const plays = (rows ?? []).reduce((n, v) => n + v.plays, 0);
  const order = { value: q.sort, onChange: (sort: Sort) => set({ sort }) };
  return (
    <>
      <PageHeader title="Vehicles" />
      <div className="toolbar">
        <Tabs
          label="Kind"
          value={q.kind}
          options={[
            ['all', 'All'],
            ['car', 'Cars'],
            ['bike', 'Motorcycles'],
          ]}
          onChange={(kind) => set({ kind })}
        />
        <Select label="Plays counted" value={q.period} options={PERIODS as [string, string][]} onChange={(period) => set({ period })} />
        <Select label="Order" value={q.sort} options={SORTS as [string, string][]} onChange={(sort) => set({ sort })} />
      </div>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!rows ? (
        list.loading && <Spinner />
      ) : (
        <>
          <p className="list-sum">
            {count(rows.length, 'vehicle')} · {count(plays, 'play')} · {num(rows.filter((v) => v.plays === 0).length)} never used{q.period === 'all' ? '' : ' in that time'}
          </p>
          <div className={`table-wrap card${list.loading ? ' stale' : ''}`}>
            <table className="table name-first">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>
                    <SortBy most="most_used" least="least_used" {...order}>
                      Plays
                    </SortBy>
                  </th>
                  <th className="num">Share</th>
                  <th className="num">Players</th>
                  <th className="num">Driven</th>
                  <th className="num" title="Players who have it in their garage">
                    <SortBy most="most_owned" least="least_owned" {...order}>
                      Owned by
                    </SortBy>
                  </th>
                  <th className="num" title="Players who have it picked to drive now">
                    Picked now
                  </th>
                  <th className="num">Price</th>
                  <th>Last used</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong>{v.name}</strong>
                      <div className="muted small">{v.segment}</div>
                    </td>
                    <BarCell n={v.plays} most={most} title={playsTitle(v)} />
                    <td className="num">{plays ? `${((v.plays / plays) * 100).toFixed(v.plays > 0 && v.plays / plays < 0.1 ? 1 : 0)}%` : '–'}</td>
                    <td className="num">{num(v.players)}</td>
                    <td className="num nowrap">{meters(v.distance)}</td>
                    <td className="num">{num(v.owners)}</td>
                    <td className="num">{num(v.picked)}</td>
                    <td className="num">{v.price ? num(v.price) : 'Free'}</td>
                    <td className="nowrap">{ago(v.lastPlayedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small list-note">{PLAYS_NOTE}</p>
        </>
      )}
    </>
  );
}
