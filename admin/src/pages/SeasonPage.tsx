import { useEffect, useRef, useState } from 'react';
import { BOARD_SIZES, presetsFor } from '@game/content/board';
import type { TuneResult } from '@game/content/simulate';
import { PITCH_COLORS, type Venue } from '@game/content/types';
import { PIECES } from '@game/data/pieces';
import type { AdminLevel, AdminSeason, AdminStadium } from '@server/admin-api';
import { ApiError, api } from '../api';
import { MiniBoard, MiniPitch } from '../components/art';
import { Button, Card, ColorInput, ErrorBox, Field, IconButton, Modal, MoveButtons, PageHeader, Spinner, StatusPill, confirmDialog, moved, toast, toastError } from '../components/ui';
import { fromLocalInput, num, toLocalInput } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { goalText, levelsPerStadium, newLevel } from '../lib/level';
import { useStadiums } from '../lib/store';
import { Link, navigate } from '../router';
import { RandomLevel } from './RandomLevel';
import { RandomSeason } from './RandomSeason';
import { venueText } from './Seasons';

const PIECE_NAMES = PIECES.map((p) => p.name.toLowerCase());

export function SeasonPage({ id }: { id: number }) {
  const season = useLoad(async () => (await api.get<{ season: AdminSeason }>(`/seasons/${id}`)).season, [id]);
  const stadiums = useStadiums();
  const s = season.data;

  if (season.error && !s) return <ErrorBox error={season.error} onRetry={season.reload} />;
  if (!s) return <Spinner />;

  const setSeason = (next: AdminSeason): void => season.setData(next);

  const toggle = async (): Promise<void> => {
    try {
      const r = await api.post<{ season: AdminSeason }>(`/seasons/${s.id}/${s.status === 'published' ? 'unpublish' : 'publish'}`);
      setSeason(r.season);
      toast(r.season.status === 'published' ? 'Season published' : 'Season unpublished');
    } catch (e) {
      toastError(e);
    }
  };

  const remove = async (): Promise<void> => {
    if (!(await confirmDialog({ title: `Delete ${s.name}?`, message: `Its ${s.levels.length} level(s) are deleted too.`, confirm: 'Delete', danger: true }))) return;
    try {
      await api.del(`/seasons/${s.id}`);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'season_has_runs')) return toastError(e);
      if (!(await confirmDialog({ title: 'This season has been played', message: e.message, confirm: 'Delete anyway', danger: true }))) return;
      try {
        await api.del(`/seasons/${s.id}?force=1`);
      } catch (err) {
        return toastError(err);
      }
    }
    toast(`${s.name} deleted`);
    navigate('seasons');
  };

  return (
    <>
      <PageHeader
        back={
          <Link to="seasons" className="back">
            ← Seasons
          </Link>
        }
        title={
          <>
            {s.name} <StatusPill status={s.status} />
          </>
        }
      >
        <Button kind={s.status === 'published' ? 'secondary' : 'primary'} onClick={toggle}>
          {s.status === 'published' ? 'Unpublish' : 'Publish'}
        </Button>
        <Button kind="danger" onClick={remove}>
          Delete
        </Button>
      </PageHeader>
      <div className="two-col">
        <SeasonSettings season={s} stadiums={stadiums ?? []} onSaved={setSeason} />
        <LevelList season={s} onChange={setSeason} reload={season.reload} onAdded={(level) => season.setData((prev) => ({ ...prev!, levels: [...prev!.levels, level] }))} />
      </div>
    </>
  );
}

function SeasonSettings({ season, stadiums, onSaved }: { season: AdminSeason; stadiums: AdminStadium[]; onSaved: (s: AdminSeason) => void }) {
  const [name, setName] = useState(season.name);
  const [venue, setVenue] = useState<Venue>(season.venue);
  const [list, setList] = useState<number[]>(season.stadiums);
  const [startsAt, setStartsAt] = useState(toLocalInput(season.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(season.endsAt));
  const [pitch, setPitch] = useState(season.pitch);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(season.name);
    setVenue(season.venue);
    setList(season.stadiums);
    setPitch(season.pitch);
    setStartsAt(toLocalInput(season.startsAt));
    setEndsAt(toLocalInput(season.endsAt));
  }, [season]);

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const r = await api.put<{ season: AdminSeason }>(`/seasons/${season.id}`, {
        name,
        venue,
        stadiums: list,
        pitch,
        startsAt: fromLocalInput(startsAt),
        endsAt: fromLocalInput(endsAt),
      });
      onSaved(r.season);
      toast('Season saved');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Settings">
      <Field label="Name">
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </Field>
      <VenueEditor venue={venue} stadiums={list} all={stadiums} levelCount={season.levels.length} onVenue={setVenue} onStadiums={setList} />
      <Field label="Pitch colour" hint="The grass under the players in this season's levels. Give each season a slightly different green.">
        <div className="pitch-field">
          <ColorInput value={pitch} onChange={setPitch} swatches={PITCH_COLORS} />
          <MiniPitch grass={pitch} />
        </div>
      </Field>
      <fieldset className="fieldset">
        <legend>Competition</legend>
        <p className="field-hint">Only levels started between these dates count for the season tables. Leave a date empty for no limit.</p>
        <div className="row-2">
          <Field label="Starts">
            <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </Field>
          <Field label="Ends">
            <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </Field>
        </div>
        <p className="field-hint">Times are in your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
      </fieldset>
      <div className="form-actions">
        <Button kind="primary" busy={busy} onClick={save} disabled={!name.trim()}>
          Save settings
        </Button>
      </div>
    </Card>
  );
}

/** Where the season's levels are played. */
export function VenueEditor({
  venue,
  stadiums,
  all,
  levelCount,
  onVenue,
  onStadiums,
}: {
  venue: Venue;
  stadiums: number[];
  all: AdminStadium[];
  levelCount: number;
  onVenue: (v: Venue) => void;
  onStadiums: (ids: number[]) => void;
}) {
  const [pick, setPick] = useState<number | ''>('');
  const names = new Map(all.map((s) => [s.id, s.name]));
  const perStadium = levelsPerStadium(stadiums, levelCount);
  return (
    <fieldset className="fieldset">
      <legend>Venue</legend>
      <label className="radio">
        <input type="radio" checked={venue === 'home'} onChange={() => onVenue('home')} />
        <span>
          <strong>Home stadium of the player's club</strong>
          <span className="field-hint">Every level is played at the home ground of the club the player supports.</span>
        </span>
      </label>
      <label className="radio">
        <input type="radio" checked={venue === 'list'} onChange={() => onVenue('list')} />
        <span>
          <strong>A list of stadiums</strong>
          <span className="field-hint">
            The levels go round the list in order: level 1 at the first stadium, level 2 at the second, and so on, starting again from the top when the list runs out. With one stadium the whole season
            is played there.
          </span>
        </span>
      </label>
      {venue === 'list' && (
        <div className="venue-list">
          {stadiums.length === 0 && <p className="muted">Add at least one stadium.</p>}
          {stadiums.map((sid, i) => (
            <div key={`${sid}-${i}`} className="venue-item">
              <span className="order">{i + 1}</span>
              <span className="grow">
                {names.get(sid) ?? `Stadium ${sid}`}
                {levelCount > 0 && <span className="field-hint"> {perStadium[i].length ? `levels ${perStadium[i].join(', ')}` : 'no levels yet'}</span>}
              </span>
              <MoveButtons index={i} count={stadiums.length} onMove={(a, b) => onStadiums(moved(stadiums, a, b))} />
              <IconButton label="Remove" onClick={() => onStadiums(stadiums.filter((_, j) => j !== i))}>
                ✕
              </IconButton>
            </div>
          ))}
          <div className="venue-add">
            <select value={pick} onChange={(e) => setPick(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Choose a stadium…</option>
              {all.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>
            <Button
              small
              disabled={pick === ''}
              onClick={() => {
                if (pick !== '') onStadiums([...stadiums, pick]);
                setPick('');
              }}
            >
              Add
            </Button>
          </div>
          <p className="field-hint">{venueText({ venue, stadiums }, names)}</p>
        </div>
      )}
    </fieldset>
  );
}

function LevelList({ season, onChange, reload, onAdded }: { season: AdminSeason; onChange: (s: AdminSeason) => void; reload: () => Promise<void>; onAdded: (level: AdminLevel) => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [randomizing, setRandomizing] = useState(false);
  const randomRunning = useRef(false);
  const levels = season.levels;
  const setLevels = (list: AdminLevel[]): void => onChange({ ...season, levels: list });

  const move = async (from: number, to: number): Promise<void> => {
    const list = moved(levels, from, to);
    setLevels(list);
    try {
      await api.put(`/seasons/${season.id}/levels/order`, { ids: list.map((l) => l.id) });
    } catch (e) {
      toastError(e);
      void reload();
    }
  };

  const toggle = async (l: AdminLevel): Promise<void> => {
    setBusy(l.id);
    try {
      const r = await api.post<{ level: AdminLevel }>(`/levels/${l.id}/${l.status === 'published' ? 'unpublish' : 'publish'}`);
      setLevels(levels.map((x) => (x.id === l.id ? r.level : x)));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const duplicate = async (l: AdminLevel): Promise<void> => {
    setBusy(l.id);
    try {
      await api.post(`/levels/${l.id}/duplicate`);
      await reload();
      toast('Level duplicated (as a draft)');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (l: AdminLevel): Promise<void> => {
    const name = l.definition.name || 'this level';
    if (!(await confirmDialog({ title: `Delete ${name}?`, message: "This can't be undone.", confirm: 'Delete', danger: true }))) return;
    try {
      await api.del(`/levels/${l.id}`);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'level_has_runs')) return toastError(e);
      if (!(await confirmDialog({ title: 'This level has been played', message: e.message, confirm: 'Delete anyway', danger: true }))) return;
      try {
        await api.del(`/levels/${l.id}?force=1`);
      } catch (err) {
        return toastError(err);
      }
    }
    setLevels(levels.filter((x) => x.id !== l.id));
    toast('Level deleted');
  };

  const closeRandom = async (): Promise<void> => {
    if (randomRunning.current && !(await confirmDialog({ title: 'Stop making levels?', message: 'The levels added so far stay in the season.', confirm: 'Stop', danger: true }))) return;
    setRandomizing(false);
  };

  return (
    <Card
      title={`Levels (${levels.length})`}
      actions={
        <>
          <Button small onClick={() => setRandomizing(true)}>
            🎲 Random levels
          </Button>
          <Button kind="primary" small onClick={() => setCreating(true)}>
            New level
          </Button>
        </>
      }
    >
      {levels.length === 0 ? (
        <p className="muted">No levels yet. Add the first one, or make the whole season at random.</p>
      ) : (
        <div className="list">
          {levels.map((l, i) => (
            <div key={l.id} className="list-row level-row">
              <span className="order">{i + 1}</span>
              <MiniBoard level={l.definition} size={46} />
              <div className="grow">
                <Link to={`levels/${l.id}`} className="row-title">
                  {l.definition.name || 'Untitled'}
                </Link>
                <div className="row-meta">
                  <span>{l.definition.goals.map((g) => goalText(g, PIECE_NAMES)).join(' · ') || 'No goals'}</span>
                  <span>{l.definition.moves} moves</span>
                  {l.definition.difficulty && <span className={`difficulty-tag difficulty-${l.definition.difficulty.replace(' ', '-')}`}>{l.definition.difficulty}</span>}
                  {l.plays > 0 && (
                    <span>
                      {num(l.plays)} plays, {Math.round((l.wins / l.plays) * 100)}% won
                    </span>
                  )}
                  {l.check.errors.length > 0 && <span className="error-text">{l.check.errors.length} problem(s)</span>}
                </div>
              </div>
              <StatusPill status={l.status} />
              <div className="row-actions">
                <Button small busy={busy === l.id} onClick={() => toggle(l)} disabled={l.status === 'draft' && l.check.errors.length > 0} title={l.check.errors.join(' ')}>
                  {l.status === 'published' ? 'Unpublish' : 'Publish'}
                </Button>
                <Button small kind="ghost" onClick={() => duplicate(l)}>
                  Duplicate
                </Button>
                <Button small kind="ghost" onClick={() => remove(l)}>
                  Delete
                </Button>
                <MoveButtons index={i} count={levels.length} onMove={move} />
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && <NewLevel seasonId={season.id} onClose={() => setCreating(false)} />}
      {randomizing && (
        <Modal title={`Random levels for ${season.name}`} onClose={closeRandom} wide>
          <RandomSeason season={season} onAdded={onAdded} onRunning={(r) => (randomRunning.current = r)} onDone={() => setRandomizing(false)} />
        </Modal>
      )}
    </Card>
  );
}

function NewLevel({ seasonId, onClose }: { seasonId: number; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const create = async (shape: string): Promise<void> => {
    setBusy(shape);
    try {
      const r = await api.post<{ level: AdminLevel }>(`/seasons/${seasonId}/levels`, { definition: newLevel(shape) });
      navigate(`levels/${r.level.id}`);
    } catch (e) {
      toastError(e);
      setBusy(null);
    }
  };
  const createRandom = async ({ level }: TuneResult): Promise<void> => {
    const { id: _id, ...definition } = level;
    try {
      const r = await api.post<{ level: AdminLevel }>(`/seasons/${seasonId}/levels`, { definition });
      navigate(`levels/${r.level.id}`);
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Modal title="New level" onClose={onClose} wide>
      <section className="random-level-box">
        <h3>A random level</h3>
        <RandomLevel onLevel={createRandom} />
      </section>
      <h3>Or start from a shape</h3>
      <p className="field-hint">You can change the size and shape and paint cells in the editor afterwards.</p>
      {BOARD_SIZES.map((size) => (
        <section key={size.name} className="shape-size">
          <h3>{size.name}</h3>
          <div className="shape-grid">
            {presetsFor(size.rows, size.cols).map(([key, s]) => (
              <button key={key} type="button" className="shape-choice" disabled={busy !== null} onClick={() => create(key)}>
                <MiniBoard level={{ ...size, board: { shape: s.shape, items: [] } }} size={72} />
                <span>{busy === key ? 'Creating…' : s.name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </Modal>
  );
}
