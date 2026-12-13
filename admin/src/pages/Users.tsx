import { useState } from 'react';
import { MAX_GIFT_COINS, MAX_JADDEH_COINS } from '@server/admin-api';
import type { AdminPasswordRequest, AdminUser, CoinGiftRequest, SignupGame, UsersResponse } from '@server/admin-api';
import { api } from '../api';
import { Crest } from '../components/art';
import { Button, Card, ErrorBox, Field, Modal, NumberInput, PageHeader, Spinner, confirmDialog, toast, toastError } from '../components/ui';
import { ago, date, num, phone } from '../lib/format';
import { useDebounced, useLoad } from '../lib/hooks';
import { passwordRequestsStore, usePasswordRequests, useTeams } from '../lib/store';

const PAGE = 50;

const GAME_NAME: Record<SignupGame, string> = { tarkib: 'Tarkib', jaddeh: 'Jaddeh' };
/** The tabs over the list: everyone, or the players who made their account in one game. */
const GAME_TABS: { key: SignupGame | ''; label: string }[] = [
  { key: '', label: 'All' },
  { key: 'tarkib', label: 'Joined in Tarkib' },
  { key: 'jaddeh', label: 'Joined in Jaddeh' },
];

const count = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;

/** Who gets a new password: a player, and the request they sent if they asked for it. */
interface Resetting {
  userId: number;
  username: string;
  accountPhone: string | null;
  request: AdminPasswordRequest | null;
}

export function Users() {
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [game, setGame] = useState<SignupGame | ''>('');
  const q = useDebounced(search.trim(), 300);
  const users = useLoad(
    () => api.get<UsersResponse>(`/users?search=${encodeURIComponent(q)}&offset=${offset}&limit=${PAGE}${game ? `&game=${game}` : ''}`),
    [q, offset, game],
  );
  const teams = useTeams();
  const teamById = new Map((teams ?? []).map((t) => [t.id, t]));
  const [busy, setBusy] = useState<number | null>(null);
  const [resetting, setResetting] = useState<Resetting | null>(null);
  const [giving, setGiving] = useState<AdminUser | null>(null);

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
      passwordRequestsStore.refresh().catch(() => undefined);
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
      <PasswordRequests onAnswer={(r) => setResetting({ userId: r.userId, username: r.username, accountPhone: r.accountPhone, request: r })} />
      <div className="toolbar">
        <input
          type="search"
          className="search"
          placeholder="Search by username, mobile number, email or id"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setOffset(0);
          }}
        />
        <div className="tabs" role="tablist" aria-label="Game the account was made in">
          {GAME_TABS.map((g) => (
            <button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={game === g.key}
              className={`tab${game === g.key ? ' active' : ''}`}
              onClick={() => {
                setGame(g.key);
                setOffset(0);
              }}
            >
              {g.label}
            </button>
          ))}
        </div>
        {d && <span className="muted">{count(d.total, 'player')}</span>}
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
                <th title="The game the account was made in (for accounts from before 11 Dec 2026: the one they played first)">Joined in</th>
                <th>Tarkib</th>
                <th>Jaddeh</th>
                <th>Joined</th>
                <th>Last seen</th>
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
                      {u.passwordReset && (
                        <span className="pill pill-draft" title="An admin set their password and they haven't picked their own yet">
                          New password sent
                        </span>
                      )}
                      {!u.hasPassword && (
                        <span className="pill" title="Made with a texted code or Google: no password until an admin sets one">
                          No password
                        </span>
                      )}
                      {(u.phone || u.email) && (
                        <div className="muted small">
                          {[u.phone && `${phone(u.phone)}${u.phoneVerified ? ' ✓' : ''}`, u.email].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="nowrap">
                      {u.signupGame ? <span className={`pill pill-${u.signupGame}`}>{GAME_NAME[u.signupGame]}</span> : <span className="muted">—</span>}
                    </td>
                    <td className="nowrap">
                      {u.teamId === null && u.runs === 0 ? (
                        <span className="muted">Not played</span>
                      ) : (
                        <>
                          <span className="team-cell">
                            {team && <Crest team={team} size={20} />}
                            {team?.name ?? (u.teamId === null ? <span className="muted">No club yet</span> : u.teamId)}
                          </span>
                          <div className="muted small">
                            {count(u.runs, 'run')} · {num(u.wins)} won
                          </div>
                        </>
                      )}
                      <TarkibCoins c={u.tarkibCoins} />
                    </td>
                    <td className="nowrap">
                      {u.jaddeh.played ? (
                        <>
                          {count(u.jaddeh.runs, 'drive')}
                          {u.jaddeh.levels > 0 && <div className="muted small">{count(u.jaddeh.levels, 'level')} made</div>}
                          <div className="coins">{count(u.jaddeh.coins, 'coin')}</div>
                        </>
                      ) : (
                        <span className="muted">Not played</span>
                      )}
                    </td>
                    <td className="nowrap">{date(u.createdAt)}</td>
                    <td className="nowrap">{ago(u.lastSeenAt)}</td>
                    <td className="actions">
                      <Button small disabled={busy === u.id} onClick={() => setGiving(u)}>
                        Give coins
                      </Button>
                      <Button small disabled={busy === u.id} onClick={() => setResetting({ userId: u.id, username: u.username, accountPhone: u.phone, request: null })}>
                        Set password
                      </Button>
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
      {giving && <GiveCoins user={giving} onClose={() => setGiving(null)} onDone={replace} />}
      {resetting && (
        <SetPassword
          who={resetting}
          onClose={() => setResetting(null)}
          onDone={(u) => {
            replace(u);
            passwordRequestsStore.refresh().catch(() => undefined);
          }}
        />
      )}
    </>
  );
}

/** Tarkib's coins: what the player's game last reported (Tarkib keeps them on the device), and gifts on their way. */
function TarkibCoins({ c }: { c: AdminUser['tarkibCoins'] }) {
  return (
    <>
      {c.coins !== null && (
        <div className="coins" title={`What their game had (reported ${ago(c.reportedAt)}): Tarkib keeps coins on the player's device`}>
          {count(c.coins, 'coin')}
        </div>
      )}
      {c.waiting > 0 && (
        <div className="muted small" title="Given by an admin: their game picks them up the next time it opens signed in">
          +{num(c.waiting)} on the way
        </div>
      )}
    </>
  );
}

/** Amounts a click away in the coins form. */
const GIFT_AMOUNTS = [100, 1_000, 10_000, 100_000, 1_000_000];

/** Gives a player coins in one game: Jaddeh's arrive at once, Tarkib's the next time their game opens signed in. */
function GiveCoins({ user, onClose, onDone }: { user: AdminUser; onClose: () => void; onDone: (u: AdminUser) => void }) {
  const [game, setGame] = useState<SignupGame>(user.signupGame ?? 'tarkib');
  const [coins, setCoins] = useState(1_000);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const most = game === 'jaddeh' ? Math.min(MAX_GIFT_COINS, Math.max(0, MAX_JADDEH_COINS - user.jaddeh.coins)) : MAX_GIFT_COINS;
  const ok = Number.isInteger(coins) && coins >= 1 && coins <= most;
  const tarkib = user.tarkibCoins;

  const give = async (): Promise<void> => {
    if (!ok) return;
    setBusy(true);
    try {
      const body: CoinGiftRequest = { game, coins, ...(note.trim() ? { note: note.trim() } : {}) };
      const r = await api.post<{ user: AdminUser }>(`/users/${user.id}/coins`, body);
      onDone(r.user);
      toast(`${count(coins, 'coin')} for ${user.username} in ${GAME_NAME[game]}`);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Give ${user.username} coins`} onClose={onClose} small>
      <div className="tabs" role="tablist" aria-label="Game">
        {(['tarkib', 'jaddeh'] as const).map((g) => (
          <button key={g} type="button" role="tab" aria-selected={game === g} className={`tab${game === g ? ' active' : ''}`} onClick={() => setGame(g)}>
            {GAME_NAME[g]}
          </button>
        ))}
      </div>
      {game === 'jaddeh' ? (
        <p>
          They have <strong>{count(user.jaddeh.coins, 'coin')}</strong> in Jaddeh. The coins go into their account now, and the game shows them the next time it syncs.
        </p>
      ) : (
        <p>
          {tarkib.coins === null ? (
            "Their game hasn't said how many coins they have yet."
          ) : (
            <>
              Their game had <strong>{count(tarkib.coins, 'coin')}</strong> (reported {ago(tarkib.reportedAt)}).
            </>
          )}{' '}
          Tarkib keeps coins on the player's device, so these arrive the next time they open it signed in
          {tarkib.waiting > 0 ? `, with the ${num(tarkib.waiting)} already on the way` : ''}.
        </p>
      )}
      <Field label="Coins" hint={most > 0 ? `1 to ${num(most)}` : 'Their Jaddeh account holds no more coins.'}>
        <NumberInput value={coins} onChange={setCoins} min={1} max={most} step={1} disabled={most === 0} />
      </Field>
      <div className="quick-amounts">
        {GIFT_AMOUNTS.filter((n) => n <= most).map((n) => (
          <Button key={n} small kind={coins === n ? 'primary' : 'secondary'} onClick={() => setCoins(n)}>
            {num(n)}
          </Button>
        ))}
      </div>
      <Field label="Note" hint="Optional: why, for the admins. The player doesn't see it.">
        <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="modal-actions">
        <Button kind="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button kind="primary" busy={busy} disabled={!ok} onClick={give}>
          {ok ? `Give ${count(coins, 'coin')}` : 'Give coins'}
        </Button>
      </div>
    </Modal>
  );
}

/** How the number a player asked at compares with the one on their account: the same is a good sign it's them. */
function numberCheck(r: AdminPasswordRequest): { text: string; ok: boolean } {
  if (r.accountPhone === r.phone) return { text: 'the number on their account', ok: true };
  if (r.accountPhone === null) return { text: 'their account has no number: make sure it is them', ok: false };
  return { text: `their account has ${phone(r.accountPhone)}: make sure it is them`, ok: false };
}

/** Forgotten passwords waiting for an answer, at the top of the page (nothing when there are none). */
function PasswordRequests({ onAnswer }: { onAnswer: (r: AdminPasswordRequest) => void }) {
  const requests = usePasswordRequests();
  const [busy, setBusy] = useState<number | null>(null);
  if (!requests?.length) return null;

  const dismiss = async (r: AdminPasswordRequest): Promise<void> => {
    if (!(await confirmDialog({ title: `Close ${r.username}'s request?`, message: 'Their password stays as it is. Do this for a request they did not send.', confirm: 'Close request' }))) return;
    setBusy(r.id);
    try {
      await api.post(`/password-requests/${r.id}/dismiss`);
      passwordRequestsStore.set(requests.filter((x) => x.id !== r.id));
      toast('Request closed');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title={`Forgotten passwords (${requests.length})`} className="requests-card">
      <p className="muted small">
        These players asked for a new password in a game. Set one, then send it to the number they gave (texts can't go out from here yet). After they sign in with it, the
        game asks them to pick their own.
      </p>
      <div className="list">
        {requests.map((r) => {
          const check = numberCheck(r);
          return (
            <div key={r.id} className="list-row">
              <div className="grow">
                <div className="row-title">
                  {r.username} <span className="muted">#{r.userId}</span>
                  {r.banned && <span className="pill pill-banned">Banned</span>}
                </div>
                <div className="row-meta">
                  <span>asked {ago(r.createdAt)}</span>
                  <span>
                    send to <strong dir="ltr">{phone(r.phone)}</strong>
                  </span>
                  <span className={check.ok ? 'ok-text' : 'warning-text'}>{check.text}</span>
                </div>
              </div>
              <div className="row-actions">
                <Button small kind="primary" disabled={busy === r.id} onClick={() => onAnswer(r)}>
                  Set new password
                </Button>
                <Button small kind="ghost" busy={busy === r.id} onClick={() => dismiss(r)}>
                  Close
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Easy to read out and type: no 0/o or 1/l/i. Two groups of four, like "kq7m-4tzp". */
function newPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const chars = [...bytes].map((b) => letters[b % letters.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

/** The text to send the player with their new password, in Persian (the players' language); the password on a line of its own, so it never wraps. */
const messageFor = (username: string, password: string): string =>
  `رمز تازه‌ی حساب «${username}» در بازی‌های چاره:\n${password}\nبا آن وارد شو و بعد در تنظیمات حساب، رمز خودت را بگذار.`;

async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast("Couldn't copy: select it and copy it yourself", 'error');
  }
}

/** Sets a player's password, then shows it with a message to send them. */
function SetPassword({ who, onClose, onDone }: { who: Resetting; onClose: () => void; onDone: (u: AdminUser) => void }) {
  const [password, setPassword] = useState(newPassword);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const sendTo = who.request?.phone ?? who.accountPhone;
  const tooShort = password.trim().length < 8;

  const save = async (): Promise<void> => {
    if (tooShort) return;
    setBusy(true);
    try {
      const r = await api.put<{ user: AdminUser }>(`/users/${who.userId}/password`, { password: password.trim() });
      onDone(r.user);
      setDone(password.trim());
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const message = messageFor(who.username, done);
    return (
      <Modal title={`${who.username}'s new password`} onClose={onClose} small>
        <p>
          The password is set and {who.username} is signed out everywhere. Send it to them
          {sendTo ? (
            <>
              {' '}
              at <strong dir="ltr">{phone(sendTo)}</strong>
            </>
          ) : (
            ' (their account has no number)'
          )}
          :
        </p>
        <div className="new-password">
          <code dir="ltr">{done}</code>
          <Button small onClick={() => copy(done, 'Password')}>
            Copy
          </Button>
        </div>
        <Field label="A message to send with it" hint="After signing in with it, the game asks them to pick their own password.">
          <textarea className="message-box" dir="rtl" readOnly rows={4} value={message} onFocus={(e) => e.currentTarget.select()} />
        </Field>
        <div className="modal-actions">
          {sendTo && (
            <a className="btn btn-secondary btn-small" href={`sms:${sendTo}?&body=${encodeURIComponent(message)}`}>
              Open in Messages
            </a>
          )}
          <Button small onClick={() => copy(message, 'Message')}>
            Copy message
          </Button>
          <Button kind="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`New password for ${who.username}`} onClose={onClose} small>
      {who.request ? (
        <p>
          {who.username} asked {ago(who.request.createdAt)} for a new password at <strong dir="ltr">{phone(who.request.phone)}</strong>:{' '}
          <span className={numberCheck(who.request).ok ? 'ok-text' : 'warning-text'}>{numberCheck(who.request).text}</span>.
        </p>
      ) : (
        <p>For when {who.username} has forgotten their password and you know it's really them.</p>
      )}
      <Field label="New password" hint="At least 8 characters. They're signed out everywhere, and the game asks them to pick their own after signing in with it.">
        <div className="password-row">
          <input value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" maxLength={200} />
          <Button small onClick={() => setPassword(newPassword())}>
            Make another
          </Button>
        </div>
      </Field>
      <div className="modal-actions">
        <Button kind="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button kind="primary" busy={busy} disabled={tooShort} onClick={save}>
          Set password
        </Button>
      </div>
    </Modal>
  );
}
