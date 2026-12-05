import { useState } from 'react';
import { themeById } from '@race/game/userLevels';
import { STORE_NAMES, type CoinStore } from '@race/net/store';
import type { RaceLevelStatus } from '@race/net/types';
import type { AdminPurchasesResponse, AdminRaceLevel, AdminRaceLevelsResponse } from '@server/admin-api';
import { api } from '../api';
import { Button, ErrorBox, PageHeader, Spinner, confirmDialog, toast, toastError } from '../components/ui';
import { date, dateTime, num } from '../lib/format';
import { useDebounced, useLoad } from '../lib/hooks';

const PAGE = 50;

type Tab = 'levels' | 'coins';

/** Road Atlas: the levels players made (an admin can remove one for everyone) and the coins bought in the stores. */
export function RaceAdmin() {
  const [tab, setTab] = useState<Tab>('levels');
  return (
    <>
      <PageHeader title="Road Atlas" />
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {(['levels', 'coins'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
              {t === 'levels' ? "Players' levels" : 'Coins bought'}
            </button>
          ))}
        </div>
      </div>
      {tab === 'levels' ? <PlayerLevels /> : <CoinPurchases />}
    </>
  );
}

const STATUS_TEXT: Record<RaceLevelStatus, string> = { published: 'Listed', hidden: 'Hidden by creator', removed: 'Removed' };

function Pager({ offset, total, onChange }: { offset: number; total: number; onChange: (offset: number) => void }) {
  if (total <= PAGE) return null;
  return (
    <div className="pager">
      <Button small disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - PAGE))}>
        ← Newer
      </Button>
      <span className="muted">
        {offset + 1}–{Math.min(offset + PAGE, total)} of {num(total)}
      </span>
      <Button small disabled={offset + PAGE >= total} onClick={() => onChange(offset + PAGE)}>
        Older →
      </Button>
    </div>
  );
}

function PlayerLevels() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<RaceLevelStatus | ''>('');
  const [offset, setOffset] = useState(0);
  const q = useDebounced(search.trim(), 300);
  const list = useLoad(() => api.get<AdminRaceLevelsResponse>(`/race/levels?search=${encodeURIComponent(q)}&status=${status}&offset=${offset}&limit=${PAGE}`), [q, status, offset]);
  const [busy, setBusy] = useState<number | null>(null);

  const setLevelStatus = async (l: AdminRaceLevel, next: RaceLevelStatus): Promise<void> => {
    if (
      next === 'removed' &&
      !(await confirmDialog({
        title: `Remove “${l.name}”?`,
        message: `It disappears for everyone, including the ${num(l.unlocks)} player${l.unlocks === 1 ? '' : 's'} who bought it (their coins aren't refunded). You can put it back later.`,
        confirm: 'Remove',
        danger: true,
      }))
    )
      return;
    setBusy(l.id);
    try {
      const r = await api.put<{ level: AdminRaceLevel }>(`/race/levels/${l.id}`, { status: next });
      list.setData((d) => ({ total: d?.total ?? 0, levels: (d?.levels ?? []).map((x) => (x.id === l.id ? r.level : x)) }));
      toast(next === 'removed' ? `“${l.name}” removed` : `“${l.name}” is back`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const d = list.data;
  return (
    <>
      <div className="toolbar">
        <input
          type="search"
          className="search"
          placeholder="Search by name, creator or id (u12)"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setOffset(0);
          }}
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as RaceLevelStatus | '');
            setOffset(0);
          }}
        >
          <option value="">Any status</option>
          <option value="published">Listed</option>
          <option value="hidden">Hidden by creator</option>
          <option value="removed">Removed</option>
        </select>
        {d && <span className="muted">{num(d.total)} level{d.total === 1 ? '' : 's'}</span>}
      </div>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        <Spinner />
      ) : d.levels.length === 0 ? (
        <p className="muted">No levels found.</p>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Level</th>
                <th>Creator</th>
                <th>Place</th>
                <th className="num">Price</th>
                <th className="num">Stars</th>
                <th className="num">Plays</th>
                <th className="num">Bought</th>
                <th className="num">Earned</th>
                <th>Made</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.levels.map((l) => (
                <tr key={l.id} className={l.status === 'removed' ? 'banned' : ''}>
                  <td className="nowrap">
                    <strong>{l.name}</strong> <span className="muted">{l.gameId}</span>{' '}
                    <span className={`pill ${l.status === 'published' ? 'pill-published' : l.status === 'removed' ? 'pill-banned' : 'pill-draft'}`}>{STATUS_TEXT[l.status]}</span>
                  </td>
                  <td className="nowrap">
                    {l.creator.username} <span className="muted">#{l.creator.id}</span>
                    {l.creator.banned && <span className="pill pill-banned">Banned</span>}
                  </td>
                  <td className="nowrap">{themeById(l.settings.theme)?.name ?? l.settings.theme}</td>
                  <td className="num">{num(l.price)}</td>
                  <td className="num">{l.ratings ? `${l.rating.toFixed(1)} (${num(l.ratings)})` : '–'}</td>
                  <td className="num">{num(l.plays)}</td>
                  <td className="num">{num(l.unlocks)}</td>
                  <td className="num">{num(l.earned)}</td>
                  <td className="nowrap">{date(l.createdAt)}</td>
                  <td className="actions">
                    {l.status === 'removed' ? (
                      <Button small busy={busy === l.id} onClick={() => setLevelStatus(l, 'published')}>
                        Put back
                      </Button>
                    ) : (
                      <Button small kind="ghost" busy={busy === l.id} onClick={() => setLevelStatus(l, 'removed')}>
                        Remove
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && <Pager offset={offset} total={d.total} onChange={setOffset} />}
    </>
  );
}

function CoinPurchases() {
  const [store, setStore] = useState<CoinStore | ''>('');
  const [offset, setOffset] = useState(0);
  const list = useLoad(() => api.get<AdminPurchasesResponse>(`/race/purchases?store=${store}&offset=${offset}&limit=${PAGE}`), [store, offset]);
  const d = list.data;
  return (
    <>
      {d && (
        <div className="stats">
          {(['bazaar', 'myket'] as const).map((s) => {
            const row = d.stores.find((x) => x.store === s);
            return (
              <div key={s} className="stat">
                <span className="stat-value">{num(row?.purchases ?? 0)}</span>
                <span className="stat-label">{STORE_NAMES[s]} purchases</span>
                <span className="stat-hint">{num(row?.coins ?? 0)} coins</span>
              </div>
            );
          })}
        </div>
      )}
      <div className="toolbar">
        <select
          value={store}
          onChange={(e) => {
            setStore(e.target.value as CoinStore | '');
            setOffset(0);
          }}
        >
          <option value="">All stores</option>
          <option value="bazaar">{STORE_NAMES.bazaar}</option>
          <option value="myket">{STORE_NAMES.myket}</option>
          <option value="test">{STORE_NAMES.test}</option>
        </select>
        {d && <span className="muted">{num(d.total)} purchase{d.total === 1 ? '' : 's'}</span>}
      </div>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        <Spinner />
      ) : d.purchases.length === 0 ? (
        <p className="muted">No coins bought yet.</p>
      ) : (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Player</th>
                <th>Store</th>
                <th>Pack</th>
                <th className="num">Coins</th>
                <th>Order</th>
              </tr>
            </thead>
            <tbody>
              {d.purchases.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap">{dateTime(p.createdAt)}</td>
                  <td className="nowrap">{p.user ? `${p.user.username} #${p.user.id}` : <span className="muted">Deleted account</span>}</td>
                  <td className="nowrap">{STORE_NAMES[p.store] ?? p.store}</td>
                  <td className="nowrap">{p.productId}</td>
                  <td className="num">{num(p.coins)}</td>
                  <td className="nowrap muted">{p.orderId ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && <Pager offset={offset} total={d.total} onChange={setOffset} />}
    </>
  );
}
