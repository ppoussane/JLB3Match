import { STORE_NAMES, type CoinStore } from '@race/net/store';
import type { AdminPurchasesResponse } from '@server/admin-api';
import { api } from '../../api';
import { Card, ErrorBox, PageHeader, Pager, Select, Spinner, Stat } from '../../components/ui';
import { count, dateTime, num } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { useQuery } from '../../router';
import { Bars, PAGE, PlayerLink } from './parts';
import { COIN_TEXT } from './PlayerPage';

const STORES: [CoinStore | '', string][] = [['', 'All stores'], ...(Object.entries(STORE_NAMES) as [CoinStore, string][])];

/** The coins players bought in the stores, and how else coins came and went in their accounts. */
export function Coins() {
  const [q, set] = useQuery({ store: '', from: '0' });
  const from = Number(q.from) || 0;
  const list = useLoad(() => api.get<AdminPurchasesResponse>(`/race/purchases?store=${q.store}&offset=${from}&limit=${PAGE}`), [q.store, from]);
  const d = list.data;
  const of = (s: CoinStore) => d?.stores.find((x) => x.store === s);
  return (
    <>
      <PageHeader title="Coins" />
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        list.loading && <Spinner />
      ) : (
        <>
          <div className="stats">
            <Stat label="Coins bought" value={num(d.bought.coins)} hint={`in ${count(d.bought.purchases, 'purchase')}`} />
            <Stat
              label="Players who bought coins"
              value={num(d.bought.buyers)}
              hint={d.bought.buyers ? `${num(Math.round(d.bought.coins / d.bought.buyers))} coins each on average` : undefined}
            />
            {(['bazaar', 'myket'] as const).map((s) => (
              <Stat key={s} label={STORE_NAMES[s]} value={num(of(s)?.coins ?? 0)} hint={`coins in ${count(of(s)?.purchases ?? 0, 'purchase')}`} />
            ))}
          </div>
          <div className="two-even">
            <Card title="Who bought the most">
              <Bars
                none="Nobody has bought coins yet."
                rows={d.buyers.map((b) => ({ key: String(b.id), name: <PlayerLink user={b} />, n: b.coins, title: count(b.purchases, 'purchase') }))}
              />
            </Card>
            <Card title="Other coins that moved">
              {d.moved.length === 0 ? (
                <p className="muted">None yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table compact">
                    <thead>
                      <tr>
                        <th>What</th>
                        <th className="num">Times</th>
                        <th className="num">Coins</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.moved.map((m) => (
                        <tr key={m.kind}>
                          <td>{COIN_TEXT[m.kind] ?? m.kind}</td>
                          <td className="num">{num(m.times)}</td>
                          <td className="num nowrap">
                            {m.coins > 0 ? '+' : '−'}
                            {num(Math.abs(m.coins))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
          <Card title="Purchases" actions={<Select label="Store" value={q.store} options={STORES as [string, string][]} onChange={(store) => set({ store })} />}>
            {d.purchases.length === 0 ? (
              <p className="muted">No coins bought yet.</p>
            ) : (
              <div className={`table-wrap${list.loading ? ' stale' : ''}`}>
                <table className="table compact">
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
                        <td className="nowrap">{p.user ? <PlayerLink user={p.user} /> : <span className="muted">Deleted account</span>}</td>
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
            <Pager from={from} size={PAGE} total={d.total} onChange={(n) => set({ from: String(n) })} />
          </Card>
        </>
      )}
    </>
  );
}
