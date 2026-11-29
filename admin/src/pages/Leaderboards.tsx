import { useEffect, useState } from 'react';
import type { LeaderboardKind } from '@game/content/types';
import type { AdminSeason, LeaderboardResponse } from '@server/admin-api';
import { api } from '../api';
import { Crest } from '../components/art';
import { ErrorBox, PageHeader, Spinner } from '../components/ui';
import { num } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { useTeams } from '../lib/store';
import { windowText } from './Seasons';

export function Leaderboards() {
  const seasons = useLoad(async () => (await api.get<{ seasons: AdminSeason[] }>('/seasons')).seasons, []);
  const [seasonId, setSeasonId] = useState<number | null>(null);
  const [kind, setKind] = useState<LeaderboardKind>('players');
  useEffect(() => {
    if (seasonId === null && seasons.data?.length) setSeasonId(seasons.data[0].id);
  }, [seasons.data, seasonId]);
  const board = useLoad(async () => (seasonId ? api.get<LeaderboardResponse>(`/seasons/${seasonId}/leaderboard?kind=${kind}&limit=100`) : null), [seasonId, kind]);
  const teams = useTeams();
  const teamById = new Map((teams ?? []).map((t) => [t.id, t]));
  const season = seasons.data?.find((s) => s.id === seasonId);

  return (
    <>
      <PageHeader title="Leaderboards" />
      {seasons.error && <ErrorBox error={seasons.error} onRetry={seasons.reload} />}
      <div className="toolbar">
        <select value={seasonId ?? ''} onChange={(e) => setSeasonId(Number(e.target.value))} aria-label="Season">
          {(seasons.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.status === 'draft' ? ' (draft)' : ''}
            </option>
          ))}
        </select>
        <div className="tabs" role="tablist">
          {(['players', 'teams'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} className={`tab${kind === k ? ' active' : ''}`} onClick={() => setKind(k)}>
              {k === 'players' ? 'Players' : 'Teams'}
            </button>
          ))}
        </div>
        {season && <span className="muted">{windowText(season)}</span>}
      </div>
      <p className="page-intro">
        Season points are each player's best verified total on each of the season's levels, added up. Team points add up the fans of each club. Banned players are left out. The top 100 are shown.
      </p>
      {board.error && <ErrorBox error={board.error} onRetry={board.reload} />}
      {!board.data ? (
        board.loading && <Spinner />
      ) : board.data.rows.length === 0 ? (
        <p className="muted">Nobody has scored in this season yet.</p>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>{kind === 'players' ? 'Player' : 'Club'}</th>
                {kind === 'players' && <th>Club</th>}
                <th className="num">Points</th>
                {kind === 'teams' && <th className="num">Fans who scored</th>}
              </tr>
            </thead>
            <tbody>
              {board.data.rows.map((r) => {
                const team = teamById.get(r.teamId);
                return (
                  <tr key={r.id}>
                    <td className="num rank">{r.rank}</td>
                    <td>
                      {kind === 'teams' ? (
                        <span className="team-cell">
                          {team && <Crest team={team} size={22} />}
                          {r.name}
                        </span>
                      ) : (
                        <strong>{r.name}</strong>
                      )}
                    </td>
                    {kind === 'players' && (
                      <td>
                        <span className="team-cell">
                          {team && <Crest team={team} size={20} />}
                          {team?.name ?? r.teamId}
                        </span>
                      </td>
                    )}
                    <td className="num">{num(r.points)}</td>
                    {kind === 'teams' && <td className="num">{num(r.fans ?? 0)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
