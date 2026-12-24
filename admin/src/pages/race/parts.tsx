/** What Jaddeh's pages in the panel share: links, bars, the tables of plays and challenges, and what an admin can do to a level. */
import { type ReactNode, useState } from 'react';
import { cleanLevelName, NAME_MAX, NAME_MIN } from '@race/game/userLevels';
import type { RaceEndReason } from '@race/net/types';
import {
  raceLevelState,
  type AdminPerson,
  type AdminRaceChallenge,
  type AdminRaceLevel,
  type AdminRaceLevelChange,
  type AdminRaceLevelState,
  type AdminRacePlays,
  type AdminRaceRun,
  type AdminRef,
} from '@server/admin-api';
import { api } from '../../api';
import { Button, Field, Modal, confirmDialog, toast, toastError } from '../../components/ui';
import { ago, count, dateTime, duration, meters, num } from '../../lib/format';
import { openChecksStore } from '../../lib/store';
import { Link } from '../../router';

/** Rows of a list on one page. */
export const PAGE = 50;

/** What a play is, under the numbers. */
export const PLAYS_NOTE = "A play is a run a signed-in player finished. A guest's runs are counted once they sign up.";

// ---------------------------------------------------------------- names

export function LevelLink({ level }: { level: AdminRef }) {
  return level.gone ? (
    <span className="muted">{level.name}</span>
  ) : (
    <Link to={`race/levels/${level.id}`}>
      <bdi>{level.name}</bdi>
    </Link>
  );
}

export const PlayerLink = ({ user }: { user: AdminPerson }) => <Link to={`race/players/${user.id}`}>{user.username}</Link>;

export const STATE_TEXT: Record<AdminRaceLevelState, string> = {
  pending: 'Waiting for approval',
  published: 'Listed',
  hidden: 'Hidden by its maker',
  unpublished: 'Unpublished',
  refused: 'Not approved',
  removed: 'Removed',
};
const STATE_PILL: Record<AdminRaceLevelState, string> = {
  pending: 'pill-amber',
  published: 'pill-published',
  hidden: 'pill-draft',
  unpublished: 'pill-amber',
  refused: 'pill-red',
  removed: 'pill-red',
};

/** Where a player's level stands (the game's own are always there). */
export function LevelPill({ level }: { level: AdminRaceLevel }) {
  const state = raceLevelState(level);
  return level.creator ? <span className={`pill ${STATE_PILL[state]}`}>{STATE_TEXT[state]}</span> : <span className="pill pill-jaddeh">Jaddeh's own</span>;
}

/** What an admin has decided about a player. */
export function PlayerPills({ player }: { player: { banned: boolean; levelsBanned?: boolean } }) {
  return (
    <>
      {player.banned && <span className="pill pill-red">Banned</span>}
      {player.levelsBanned && <span className="pill pill-amber">Can't make levels</span>}
    </>
  );
}

export const stars = (l: { rating: number; ratings: number }): string => (l.ratings ? `${l.rating.toFixed(1)} ★ (${num(l.ratings)})` : '–');

// ---------------------------------------------------------------- lists

/** A table's heading that orders the list by its column: the most first, and with `least`, the fewest when pressed again. */
export function SortBy<T extends string>({ value, most, least, onChange, children }: { value: string; most: T; least?: T; onChange: (sort: T) => void; children: ReactNode }) {
  const on = value === most || value === least;
  return (
    <button type="button" className={`sort${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange(value === most && least ? least : most)}>
      {children} <span aria-hidden>{value === least ? '↑' : '↓'}</span>
    </button>
  );
}

// ---------------------------------------------------------------- bars

/** How big a number is next to the biggest one in its list. */
export function Bar({ n, most }: { n: number; most: number }) {
  return (
    <span className="bar" aria-hidden>
      {n > 0 && <i style={{ width: `${Math.max(2, (n / Math.max(1, most)) * 100)}%` }} />}
    </span>
  );
}

/** A number with its bar, in a table. */
export function BarCell({ n, most, title }: { n: number; most: number; title?: string }) {
  return (
    <td title={title}>
      <span className="bar-cell">
        <span className="bar-n">{num(n)}</span>
        <Bar n={n} most={most} />
      </span>
    </td>
  );
}

/** Names with a bar and a number each, biggest first; those past the first few are a click away. */
export function Bars({ rows, first = 10, none }: { rows: { key: string; name: ReactNode; n: number; title?: string }[]; first?: number; none: string }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <p className="muted">{none}</p>;
  const most = Math.max(...rows.map((r) => r.n));
  return (
    <>
      <ul className="bars">
        {rows.slice(0, all ? undefined : first).map((r) => (
          <li key={r.key} title={r.title}>
            <span className="bars-name">{r.name}</span>
            <Bar n={r.n} most={most} />
            <span className="bars-n">{num(r.n)}</span>
          </li>
        ))}
      </ul>
      {rows.length > first && (
        <button type="button" className="more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}

/** The rest of what is known about some plays, for a tooltip. */
export const playsTitle = (p: AdminRacePlays): string =>
  `${count(p.plays, 'play')} by ${count(p.players, 'player')} · ${meters(p.distance)} in ${duration(p.seconds)} · longest ${meters(p.best)}`;

// ---------------------------------------------------------------- tables

export const END_TEXT: Record<RaceEndReason, string> = { fuel: 'Out of fuel', wreck: 'Wrecked', flip: 'Turned over', quit: 'Player stopped' };

/** Finished runs, the last to end first (the server goes by when they started). */
export function RunsTable({ runs, without }: { runs: AdminRaceRun[]; without?: 'player' | 'level' }) {
  if (runs.length === 0) return <p className="muted">No plays yet.</p>;
  const latest = [...runs].sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt));
  return (
    <div className="table-wrap scroll">
      <table className="table compact">
        <thead>
          <tr>
            <th>When</th>
            {without !== 'player' && <th>Player</th>}
            {without !== 'level' && <th>Level</th>}
            <th>Vehicle</th>
            <th className="num">Distance</th>
            <th className="num">Time</th>
            <th className="num">Coins</th>
            <th>Ended</th>
          </tr>
        </thead>
        <tbody>
          {latest.map((r) => (
            <tr key={r.id}>
              <td className="nowrap" title={dateTime(r.finishedAt)}>
                {ago(r.finishedAt)}
              </td>
              {without !== 'player' && (
                <td className="nowrap">
                  <PlayerLink user={r.user} />
                </td>
              )}
              {without !== 'level' && (
                <td className="nowrap">
                  <LevelLink level={r.level} />
                </td>
              )}
              <td className="nowrap">{r.vehicle.name}</td>
              <td className="num nowrap">{num(r.distance)} m</td>
              <td className="num nowrap">{duration((Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000)}</td>
              <td className="num">{num(r.coins)}</td>
              <td className="nowrap">{r.reason ? END_TEXT[r.reason] : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function challengeResult(c: AdminRaceChallenge): string {
  switch (c.status) {
    case 'pending':
      return `Waiting for ${c.opponent.username}`;
    case 'active':
      return `Going on until ${dateTime(c.endsAt)}`;
    case 'finished':
      return c.winnerId === c.challenger.id ? `${c.challenger.username} won` : c.winnerId === c.opponent.id ? `${c.opponent.username} won` : 'Finished';
    case 'declined':
      return `${c.opponent.username} said no`;
    case 'cancelled':
      return `${c.challenger.username} took it back`;
    case 'expired':
      return 'No answer in time';
  }
}

export function ChallengesTable({ challenges, without }: { challenges: AdminRaceChallenge[]; without?: 'level' }) {
  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead>
          <tr>
            <th>Sent</th>
            <th>From</th>
            <th>To</th>
            {without !== 'level' && <th>Level</th>}
            <th className="num">To beat</th>
            <th className="num">Best try</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {challenges.map((c) => (
            <tr key={c.id}>
              <td className="nowrap" title={dateTime(c.createdAt)}>
                {ago(c.createdAt)}
              </td>
              <td className="nowrap">
                <PlayerLink user={c.challenger} />
              </td>
              <td className="nowrap">
                <PlayerLink user={c.opponent} />
              </td>
              {without !== 'level' && (
                <td className="nowrap">
                  <LevelLink level={c.level} />
                </td>
              )}
              <td className="num nowrap">{num(c.target)} m</td>
              <td className="num nowrap">{c.best === null ? '–' : `${num(c.best)} m`}</td>
              <td className="nowrap">{challengeResult(c)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- a player's level

/**
 * What an admin can do to a player's level: approve a new one or refuse it, give it another name, unpublish it, remove
 * it, and the way back (nothing for the game's own). `inList`: without Remove, which is on the level's own page.
 */
export function LevelButtons({ level, onChange, inList }: { level: AdminRaceLevel; onChange: (l: AdminRaceLevel) => void; inList?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  if (!level.creator) return null;
  const maker = level.creator.username;
  const openers = level.opened === 1 ? 'The player who opened it' : `The ${num(level.opened)} players who opened it`;

  const change = async (body: AdminRaceLevelChange, done: (l: AdminRaceLevel) => string): Promise<boolean> => {
    setBusy(true);
    try {
      const r = await api.put<{ level: AdminRaceLevel }>(`/race/levels/${level.id}`, body);
      openChecksStore.refresh().catch(() => undefined);
      onChange(r.level);
      toast(done(r.level));
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // A new level goes out by the name on the screen: its maker may have given it another one meanwhile.
  const publish = (): Promise<boolean> =>
    level.approved
      ? change({ status: 'published' }, (l) => `“${l.name}” is listed again`)
      : change({ name: level.name, status: 'published' }, (l) => `“${l.name}” is approved: other players can find it now`);
  const hide = async (): Promise<void> => {
    const sure = level.approved
      ? await confirmDialog({
          title: `Unpublish “${level.name}”?`,
          message: `It leaves the lists in the game, and ${maker} can't list it again.${level.opened > 0 ? ` ${openers} can still drive it.` : ''} You can publish it again later.`,
          confirm: 'Unpublish',
          danger: true,
        })
      : await confirmDialog({
          title: `Refuse “${level.name}”?`,
          message: `Only ${maker} can drive it.${level.status === 'pending' ? " The game tells them it wasn't approved." : ''} You can still approve it later.`,
          confirm: 'Refuse',
          danger: true,
        });
    if (sure) await change({ status: 'hidden' }, (l) => (level.approved ? `“${l.name}” is unpublished` : `“${l.name}” isn't approved`));
  };
  const remove = async (): Promise<void> => {
    if (
      !(await confirmDialog({
        title: `Remove “${level.name}”?`,
        message: `It disappears for everyone, ${maker} too.${level.opened > 0 ? ` ${openers} can't drive it any more, and the coins they paid aren't given back.` : ''} You can put it back later.`,
        confirm: 'Remove',
        danger: true,
      }))
    )
      return;
    await change({ status: 'removed' }, (l) => `“${l.name}” is removed`);
  };

  const state = raceLevelState(level);
  const hideButton = (
    <Button small disabled={busy} onClick={hide}>
      {level.approved ? 'Unpublish' : 'Refuse'}
    </Button>
  );
  return (
    <>
      {(state === 'pending' || state === 'refused') && (
        <Button small kind="primary" disabled={busy} onClick={publish}>
          Approve
        </Button>
      )}
      {state === 'pending' && hideButton}
      <Button small disabled={busy} onClick={() => setNaming(true)}>
        Rename
      </Button>
      {(state === 'published' || state === 'hidden') && hideButton}
      {state === 'unpublished' && (
        <Button small disabled={busy} onClick={publish}>
          Publish again
        </Button>
      )}
      {state === 'removed' ? (
        <Button small disabled={busy} onClick={publish}>
          Put back
        </Button>
      ) : (
        !inList && (
          <Button small kind="danger" disabled={busy} onClick={remove}>
            Remove
          </Button>
        )
      )}
      {naming && (
        <Rename
          level={level}
          busy={busy}
          onClose={() => setNaming(false)}
          onSave={async (name) => (await change({ name }, (l) => `It's called “${l.name}” now`)) && setNaming(false)}
        />
      )}
    </>
  );
}

function Rename({ level, busy, onClose, onSave }: { level: AdminRaceLevel; busy: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(level.name);
  const clean = cleanLevelName(name);
  return (
    <Modal title={`Rename “${level.name}”`} onClose={onClose} small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (clean && clean !== level.name) onSave(clean);
        }}
      >
        <Field
          label="Name"
          hint={`${level.creator!.username} can't change it afterwards.`}
          error={clean ? null : `Level names are ${NAME_MIN} to ${NAME_MAX} letters, digits or spaces.`}
        >
          <input value={name} dir="auto" maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
        </Field>
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary" busy={busy} disabled={!clean || clean === level.name}>
            Rename
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- making levels

/** Bans a player from making levels (only that: they can go on playing), or lets them again. Returns whether it went through. */
export async function setMayMakeLevels(player: AdminPerson & { levels?: number }, may: boolean): Promise<boolean> {
  if (
    !may &&
    !(await confirmDialog({
      title: `Ban ${player.username} from making levels?`,
      message: `They can go on playing${player.levels ? `, and the ${count(player.levels, 'level')} they made ${player.levels === 1 ? 'stays as it is' : 'stay as they are'}` : ''}. The game tells them they can't make new levels. You can let them again later.`,
      confirm: 'Ban',
      danger: true,
    }))
  )
    return false;
  try {
    await api.post(`/race/players/${player.id}/levels-${may ? 'unban' : 'ban'}`);
    toast(may ? `${player.username} can make levels again` : `${player.username} can't make levels any more`);
    return true;
  } catch (e) {
    toastError(e);
    return false;
  }
}
