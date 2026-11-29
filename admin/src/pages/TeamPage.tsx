import { useEffect, useState } from 'react';
import { KIT_PATTERNS } from '@game/content/types';
import type { KitPattern, PlayerDef } from '@game/content/types';
import { PIECES } from '@game/data/pieces';
import type { AdminTeam, TeamInput } from '@server/admin-api';
import { ApiError, api } from '../api';
import { Crest, Tile } from '../components/art';
import { Button, Card, ColorInput, ErrorBox, Field, ImageField, MoveButtons, PageHeader, Spinner, confirmDialog, moved, toast, toastError } from '../components/ui';
import { slugify } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { teamsStore, useStadiums } from '../lib/store';
import { Link, navigate } from '../router';
import { PlayerForm } from './PlayerForm';
import { MIN_SQUAD } from './Teams';

const NEW_TEAM: TeamInput = { name: '', short: '', slug: '', primary: '#d7263d', secondary: '#ffffff', trim: '#ffffff', pattern: 'plain', stadiumId: 0, badge: null };

const POSITION_ORDER = { GK: 0, DF: 1, MF: 2, FW: 3 } as const;

export function TeamPage({ id }: { id: number | null }) {
  const team = useLoad(async () => (id ? (await api.get<{ team: AdminTeam }>(`/teams/${id}`)).team : null), [id]);
  if (id && team.error && !team.data) return <ErrorBox error={team.error} onRetry={team.reload} />;
  if (id && !team.data) return <Spinner />;
  return <TeamEditor team={team.data} onChange={(t) => team.setData(t)} />;
}

function TeamEditor({ team, onChange }: { team: AdminTeam | null; onChange: (t: AdminTeam) => void }) {
  const stadiums = useStadiums();
  const [form, setForm] = useState<TeamInput>(team ?? NEW_TEAM);
  const [slugTouched, setSlugTouched] = useState(!!team);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<PlayerDef | 'new' | null>(null);
  useEffect(() => {
    if (!form.stadiumId && stadiums?.length) setForm((f) => ({ ...f, stadiumId: stadiums[0].id }));
  }, [stadiums, form.stadiumId]);

  const set = (patch: Partial<TeamInput>): void => setForm((f) => ({ ...f, ...patch }));

  const save = async (): Promise<void> => {
    setBusy(true);
    const body: TeamInput = { name: form.name, short: form.short, slug: form.slug, primary: form.primary, secondary: form.secondary, trim: form.trim, pattern: form.pattern, stadiumId: form.stadiumId, badge: form.badge ?? null };
    try {
      if (team) {
        const r = await api.put<{ team: AdminTeam }>(`/teams/${team.id}`, body);
        onChange(r.team);
        setForm(r.team);
        toast('Team saved');
      } else {
        const r = await api.post<{ team: AdminTeam }>('/teams', body);
        toast('Team created: now add its players');
        navigate(`teams/${r.team.id}`, { replace: true });
      }
      void teamsStore.refresh();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!team) return;
    if (!(await confirmDialog({ title: `Delete ${team.name}?`, message: `Its ${team.players.length} players are deleted too.`, confirm: 'Delete', danger: true }))) return;
    try {
      await api.del(`/teams/${team.id}`);
      toast(`${team.name} deleted`);
      void teamsStore.refresh();
      navigate('teams');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : String(e), 'error');
    }
  };

  const players = team?.players ?? [];
  const setPlayers = (list: PlayerDef[]): void => {
    if (team) onChange({ ...team, players: list });
  };

  const movePlayer = async (from: number, to: number): Promise<void> => {
    if (!team) return;
    const list = moved(players, from, to);
    setPlayers(list);
    try {
      await api.put(`/teams/${team.id}/players/order`, { ids: list.map((p) => p.id) });
    } catch (e) {
      toastError(e);
    }
  };

  const sortByPosition = async (): Promise<void> => {
    if (!team) return;
    const list = [...players].sort((a, b) => POSITION_ORDER[a.position] - POSITION_ORDER[b.position] || a.number - b.number);
    setPlayers(list);
    try {
      await api.put(`/teams/${team.id}/players/order`, { ids: list.map((p) => p.id) });
    } catch (e) {
      toastError(e);
    }
  };

  const removePlayer = async (p: PlayerDef): Promise<void> => {
    if (!(await confirmDialog({ title: `Delete ${p.name}?`, confirm: 'Delete', danger: true }))) return;
    try {
      await api.del(`/players/${p.id}`);
      setPlayers(players.filter((x) => x.id !== p.id));
      void teamsStore.refresh();
    } catch (e) {
      toastError(e);
    }
  };

  const kit = { primary: form.primary, secondary: form.secondary, trim: form.trim, pattern: form.pattern };
  const short = players.length < MIN_SQUAD;

  return (
    <>
      <PageHeader
        back={
          <Link to="teams" className="back">
            ← Teams
          </Link>
        }
        title={team ? team.name : 'New team'}
      >
        {team && (
          <Button kind="danger" onClick={remove}>
            Delete team
          </Button>
        )}
      </PageHeader>
      <div className="two-col">
        <Card title="Club">
          <div className="crest-row">
            <Crest team={{ ...kit, short: form.short || '?', badge: form.badge }} size={84} />
            {!form.badge && <span className="field-hint">The game draws this crest from the kit. Upload one to replace it.</span>}
          </div>
          <div className="row-2">
            <Field label="Name">
              <input
                value={form.name}
                maxLength={80}
                onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })}
              />
            </Field>
            <Field label="Short name" hint="1 to 3 letters, for the crest.">
              <input value={form.short} maxLength={3} onChange={(e) => set({ short: e.target.value.toUpperCase() })} />
            </Field>
          </div>
          <div className="row-2">
            <Field label="Slug" hint="A short code that never changes (old saves use it).">
              <input
                value={form.slug}
                maxLength={40}
                onChange={(e) => {
                  setSlugTouched(true);
                  set({ slug: e.target.value.toLowerCase() });
                }}
              />
            </Field>
            <Field label="Home stadium">
              <select value={form.stadiumId || ''} onChange={(e) => set({ stadiumId: Number(e.target.value) })}>
                {(stadiums ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <fieldset className="fieldset">
            <legend>Kit</legend>
            <div className="row-3">
              <Field label="Primary">
                <ColorInput value={form.primary} onChange={(primary) => set({ primary })} />
              </Field>
              <Field label="Secondary">
                <ColorInput value={form.secondary} onChange={(secondary) => set({ secondary })} />
              </Field>
              <Field label="Trim">
                <ColorInput value={form.trim} onChange={(trim) => set({ trim })} />
              </Field>
            </div>
            <Field label="Pattern">
              <select value={form.pattern} onChange={(e) => set({ pattern: e.target.value as KitPattern })}>
                {KIT_PATTERNS.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
          </fieldset>
          <Field label="Crest image">
            <ImageField value={form.badge} onChange={(badge) => set({ badge })} label="crest" square />
          </Field>
          <div className="form-actions">
            <Button kind="primary" busy={busy} onClick={save} disabled={!form.name.trim() || !form.short.trim() || !form.slug.trim() || !form.stadiumId}>
              {team ? 'Save team' : 'Create team'}
            </Button>
          </div>
        </Card>

        <Card
          title={`Squad (${players.length})`}
          actions={
            team && (
              <>
                <Button small kind="ghost" onClick={sortByPosition} disabled={players.length < 2}>
                  Sort by position
                </Button>
                <Button small kind="primary" onClick={() => setEditing('new')}>
                  Add player
                </Button>
              </>
            )
          }
        >
          {!team ? (
            <p className="muted">Create the team first, then add its players.</p>
          ) : (
            <>
              <p className={short ? 'warning-text' : 'ok-text'}>
                {short
                  ? `Add ${MIN_SQUAD - players.length} more player${MIN_SQUAD - players.length === 1 ? '' : 's'}: a team needs at least ${MIN_SQUAD} to appear in the game.`
                  : '✓ The team appears in the game. Players choose 4 to 6 of the squad before each level.'}
              </p>
              <div className="list">
                {players.map((p, i) => (
                  <div key={p.id} className="list-row player-row">
                    <Tile piece={PIECES[i % PIECES.length]} face={p.face} kit={kit} photo={p.photo} size={48} />
                    <div className="grow">
                      <div className="row-title">
                        {p.name} <span className="muted">#{p.number}</span>
                      </div>
                      <div className="row-meta">
                        <span>{p.position}</span>
                        {p.photo && <span>photo</span>}
                      </div>
                    </div>
                    <Button small kind="ghost" onClick={() => setEditing(p)}>
                      Edit
                    </Button>
                    <Button small kind="ghost" onClick={() => removePlayer(p)}>
                      Delete
                    </Button>
                    <MoveButtons index={i} count={players.length} onMove={movePlayer} />
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
      {editing && team && (
        <PlayerForm
          teamId={team.id}
          kit={kit}
          player={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(p) => {
            setPlayers(players.some((x) => x.id === p.id) ? players.map((x) => (x.id === p.id ? p : x)) : [...players, p]);
            void teamsStore.refresh();
          }}
        />
      )}
    </>
  );
}
