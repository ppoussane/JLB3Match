import { useState } from 'react';
import type { AdminCoinKind, AdminRaceLevel, AdminRacePlayerDetails } from '@server/admin-api';
import { api } from '../../api';
import { Button, Card, ErrorBox, PageHeader, Spinner, Stat } from '../../components/ui';
import { ago, count, date, dateTime, duration, meters, num, phone } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { asLeft, Link } from '../../router';
import { BarCell, Bars, ChallengesTable, LevelButtons, LevelLink, LevelPill, PlayerPills, playsTitle, RunsTable, setMayMakeLevels, stars } from './parts';
import { ReportList } from './ReportCard';

export const COIN_TEXT: Record<AdminCoinKind, string> = {
  purchase: 'Bought in a store',
  admin_grant: 'Given by an admin',
  run: 'Earned in a run',
  offline_run: 'Earned offline',
  carried: 'Earned before the server kept the coins',
  shop: 'Spent in the game',
  continue: 'Spent on carrying on a run',
  level_unlock: "Spent on a player's level",
  level_earning: 'Earned from their own level',
  challenge_prize: 'Won in a challenge',
  test_coins: "An admin's test coins",
};

const GAME_NAME = { tarkib: 'Tarkib', jaddeh: 'Jaddeh' } as const;

/** One player: everything they have done in Jaddeh. */
export function PlayerPage({ id }: { id: number }) {
  const player = useLoad(() => api.get<AdminRacePlayerDetails>(`/race/players/${id}`), [id]);
  const [busy, setBusy] = useState(false);
  const d = player.data;
  const back = (
    <Link to={asLeft('race/players')} className="back">
      ← Players
    </Link>
  );
  if (!d)
    return (
      <>
        <PageHeader title="Player" back={back} />
        {player.error ? <ErrorBox error={player.error} onRetry={player.reload} /> : <Spinner />}
      </>
    );
  const p = d.player;
  const mayMake = async (may: boolean): Promise<void> => {
    setBusy(true);
    if (await setMayMakeLevels(p, may)) await player.reload();
    setBusy(false);
  };
  const changed = (l: AdminRaceLevel): void => player.setData((prev) => ({ ...prev!, made: prev!.made.map((x) => (x.id === l.id ? l : x)) }));
  const mostMade = Math.max(0, ...d.made.map((l) => l.plays));
  const madePlays = d.made.reduce((n, l) => n + l.plays, 0);
  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            {p.username} <PlayerPills player={p} />
          </>
        }
      >
        <Button small busy={busy} onClick={() => mayMake(p.levelsBanned)}>
          {p.levelsBanned ? 'Let them make levels again' : 'Ban from making levels'}
        </Button>
        <Link to={`users?search=${encodeURIComponent(p.username)}`} className="btn btn-secondary btn-small" title="Coins, password, and banning the whole account">
          Their account
        </Link>
      </PageHeader>
      <p className="facts">
        <span>#{p.id}</span>
        <span>
          Joined {date(p.createdAt)}
          {d.account.signupGame && ` in ${GAME_NAME[d.account.signupGame]}`}
        </span>
        <span>Last seen {ago(p.lastSeenAt)}</span>
        {d.account.phone && <span dir="ltr">{phone(d.account.phone)}</span>}
        {d.account.email && <span dir="ltr">{d.account.email}</span>}
        {d.account.levelsBannedAt && <span className="warning-text">Banned from making levels on {date(d.account.levelsBannedAt)}</span>}
      </p>
      <div className="stats">
        <Stat label="Plays" value={num(p.plays)} hint={p.lastPlayedAt ? `last: ${ago(p.lastPlayedAt)}` : undefined} />
        <Stat label="Time played" value={duration(d.played.seconds)} hint={`${meters(d.played.distance)} driven`} />
        <Stat label="Longest run" value={meters(d.played.best)} hint={`on ${count(d.byLevel.length, 'level')} in all`} />
        <Stat label="Levels made" value={num(p.levels)} hint={`${count(madePlays, 'play')} by everyone`} />
        <Stat label="Challenges won" value={num(p.challengesWon)} hint={`${num(p.challengesSent)} sent · ${num(p.challengesReceived)} received`} />
        <Stat label="Coins" value={num(p.coins)} hint="to spend now" />
        <Stat label="Coins bought" value={num(p.coinsBought)} hint="in the stores" />
        <Stat label="Vehicles" value={d.garage ? num(d.garage.owned.length) : '–'} hint={d.garage ? 'in their garage' : 'no saved game yet'} />
      </div>

      <Card title={`Levels they made (${num(d.made.length)})`}>
        {d.made.length === 0 ? (
          <p className="muted">None{p.levelsBanned ? ', and they may not make any' : ' yet'}.</p>
        ) : (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Plays</th>
                  <th className="num">Players</th>
                  <th className="num">Opened by</th>
                  <th className="num">Price</th>
                  <th className="num">Earned</th>
                  <th>Rating</th>
                  <th>Made</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.made.map((l) => (
                  <tr key={l.id} className={l.status === 'removed' ? 'banned' : ''}>
                    <td>
                      <LevelLink level={l} /> <LevelPill level={l} />
                      <div className="muted small">
                        {l.place} · {l.id}
                      </div>
                    </td>
                    <BarCell n={l.plays} most={mostMade} title={playsTitle(l)} />
                    <td className="num">{num(l.players)}</td>
                    <td className="num">{num(l.opened)}</td>
                    <td className="num">{num(l.price)}</td>
                    <td className="num">{num(l.earned)}</td>
                    <td className="nowrap">{stars(l)}</td>
                    <td className="nowrap">{date(l.createdAt)}</td>
                    <td className="actions">
                      <LevelButtons level={l} onChange={changed} inList />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="two-even">
        <Card title="What they play">
          <Bars none="No plays yet." rows={d.byLevel.map((l) => ({ key: l.id, name: <LevelLink level={l} />, n: l.plays, title: playsTitle(l) }))} />
        </Card>
        <Card title="What they drive">
          <Bars none="No plays yet." rows={d.byVehicle.map((v) => ({ key: v.id, name: v.name, n: v.plays, title: playsTitle(v) }))} />
        </Card>
      </div>

      <Card title={d.challenges.length ? `Challenges: ${num(p.challengesSent)} sent, ${num(p.challengesReceived)} received` : 'Challenges'}>
        {d.challenges.length === 0 ? <p className="muted">They haven't sent or got any yet.</p> : <ChallengesTable challenges={d.challenges} />}
      </Card>

      <Card title="Latest plays">
        <RunsTable runs={d.recent} without="player" />
      </Card>

      <div className="two-even">
        <Card title="Garage">
          {!d.garage ? (
            <p className="muted">They haven't saved a game in their account yet.</p>
          ) : (
            <>
              <h3>Vehicles they own</h3>
              <ul className="chips">
                {d.garage.owned.map((v) => (
                  <li key={v.id} className={v.id === d.garage!.picked.id ? 'on' : ''} title={v.id === d.garage!.picked.id ? 'Picked to drive now' : undefined}>
                    {v.name}
                    {v.upgrades > 0 && <span className="muted"> · {count(v.upgrades, 'upgrade')}</span>}
                  </li>
                ))}
              </ul>
              <h3>Jaddeh's levels they opened</h3>
              <ul className="chips">
                {d.garage.levels.map((l) => (
                  <li key={l.id}>
                    <LevelLink level={l} />
                  </li>
                ))}
              </ul>
              <p className="muted small list-note">Saved {ago(d.garage.savedAt)}</p>
            </>
          )}
        </Card>
        <Card title="Players' levels they opened">
          {d.opened.length === 0 ? (
            <p className="muted">None yet.</p>
          ) : (
            <div className="table-wrap scroll">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th className="num">Paid</th>
                    <th>Their rating</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {d.opened.map((o) => {
                    const rated = d.ratings.find((r) => r.level.id === o.level.id);
                    return (
                      <tr key={o.level.id}>
                        <td>
                          <LevelLink level={o.level} />
                        </td>
                        <td className="num nowrap">{count(o.price, 'coin')}</td>
                        <td className="nowrap">{rated ? `${rated.stars} ★` : '–'}</td>
                        <td className="nowrap" title={dateTime(o.at)}>
                          {ago(o.at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="Coins in and out">
        <p className="muted small">
          The last 100 changes to their coins, newest first. Runs, and what they bought in the game, are here since the server keeps the coins (December 2026).
        </p>
        {d.coinLog.length === 0 ? (
          <p className="muted">Nothing yet.</p>
        ) : (
          <div className="table-wrap scroll">
            <table className="table compact">
              <thead>
                <tr>
                  <th>When</th>
                  <th>What</th>
                  <th>For</th>
                  <th className="num">Coins</th>
                </tr>
              </thead>
              <tbody>
                {d.coinLog.map((c, i) => (
                  <tr key={i}>
                    <td className="nowrap" title={dateTime(c.at)}>
                      {ago(c.at)}
                    </td>
                    <td className="nowrap">{COIN_TEXT[c.kind] ?? c.kind}</td>
                    <td>{c.level ? <LevelLink level={c.level} /> : (c.item ?? <span className="muted">–</span>)}</td>
                    <td className="num nowrap">
                      {c.coins > 0 ? '+' : '−'}
                      {num(Math.abs(c.coins))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {d.reports.length > 0 && (
        <Card title={`Bugs they reported (${num(d.reports.length)})`}>
          <ReportList reports={d.reports} onChange={player.reload} />
        </Card>
      )}
    </>
  );
}
