import { useState } from 'react';
import type { AdminUser, UsersResponse } from '@server/admin-api';
import { api } from '../api';
import { Crest } from '../components/art';
import { Button, ErrorBox, PageHeader, Spinner, confirmDialog, toast, toastError } from '../components/ui';
import { ago, date, num } from '../lib/format';
import { useDebounced, useLoad } from '../lib/hooks';
import { useTeams } from '../lib/store';

const PAGE = 50;

export function Users() {
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const q = useDebounced(search.trim(), 300);
  const users = useLoad(() => api.get<UsersResponse>(`/users?search=${encodeURIComponent(q)}&offset=${offset}&limit=${PAGE}`), [q, offset]);
  const teams = useTeams();
  const teamById = new Map((teams ?? []).map((t) => [t.id, t]));
  const [busy, setBusy] = useState<number | null>(null);

  const replace = (u: AdminUser): void => users.setData((d) => ({ total: d?.total ?? 0, users: (d?.users ?? []).map((x) => (x.id === u.id ? u : x)) }));

  const ban = async (u: AdminUser, banned: boolean): Promise<void> => {
    if (banned && !(await confirmDialog({ title: `Ban ${u.username}?`, message: 'They are signed out, can no longer sign in, and leave the leaderboards.', confirm: 'Ban', danger: true }))) return;
    setBusy(u.id);
    try {
      const r = await api.post<{ user: AdminUser }>(`/users/${u.id}/${banned ? 'ban' : 'unban'}`);
      replace(r.user);
      toast(banned ? `${u.username} is banned` : `${u.username} can play again`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (u: AdminUser): Promise<void> => {
    if (!(await confirmDialog({ title: `Delete ${u.username}?`, message: "Their account, runs and points are deleted. This can't be undone.", confirm: 'Delete', danger: true }))) return;
    setBusy(u.id);
    try {
      await api.del(`/users/${u.id}`);
      users.setData((d) => ({ total: Math.max(0, (d?.total ?? 1) - 1), users: (d?.users ?? []).filter((x) => x.id !== u.id) }));
      toast(`${u.username} deleted`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const d = users.data;
  return (
    <>
      <PageHeader title="Players" />
      <div className="toolbar">
        <input
          type="search"
          className="search"
          placeholder="Search by username, email, phone or id"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setOffset(0);
          }}
        />
        {d && <span className="muted">{num(d.total)} player{d.total === 1 ? '' : 's'}</span>}
      </div>
      {users.error && <ErrorBox error={users.error} onRetry={users.reload} />}
      {!d ? (
        <Spinner />
      ) : d.users.length === 0 ? (
        <p className="muted">No players found.</p>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Player</th>
                <th>Club</th>
                <th>Joined</th>
                <th>Last seen</th>
                <th className="num">Runs</th>
                <th className="num">Wins</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.users.map((u) => {
                const team = u.teamId === null ? undefined : teamById.get(u.teamId);
                return (
                  <tr key={u.id} className={u.banned ? 'banned' : ''}>
                    <td className="nowrap">
                      <strong>{u.username}</strong> <span className="muted">#{u.id}</span>
                      {u.banned && <span className="pill pill-banned">Banned</span>}
                      {(u.email || u.phone) && <div className="muted small">{u.email ?? u.phone}</div>}
                    </td>
                    <td className="nowrap">
                      <span className="team-cell">
                        {team && <Crest team={team} size={20} />}
                        {team?.name ?? (u.teamId === null ? <span className="muted">No club yet</span> : u.teamId)}
                      </span>
                    </td>
                    <td className="nowrap">{date(u.createdAt)}</td>
                    <td className="nowrap">{ago(u.lastSeenAt)}</td>
                    <td className="num">{num(u.runs)}</td>
                    <td className="num">{num(u.wins)}</td>
                    <td className="actions">
                      <Button small busy={busy === u.id} onClick={() => ban(u, !u.banned)}>
                        {u.banned ? 'Unban' : 'Ban'}
                      </Button>
                      <Button small kind="ghost" disabled={busy === u.id} onClick={() => remove(u)}>
                        Delete
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {d && d.total > PAGE && (
        <div className="pager">
          <Button small disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
            ← Newer
          </Button>
          <span className="muted">
            {offset + 1}–{Math.min(offset + PAGE, d.total)} of {num(d.total)}
          </span>
          <Button small disabled={offset + PAGE >= d.total} onClick={() => setOffset(offset + PAGE)}>
            Older →
          </Button>
        </div>
      )}
    </>
  );
}
