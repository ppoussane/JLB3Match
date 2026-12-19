import { useEffect, useMemo, useState } from 'react';
import { DIFFICULTIES, boardOf, checkLevel } from '@game/content/board';
import type { Difficulty, LevelDef } from '@game/core/types';
import type { AdminLevel } from '@server/admin-api';
import { ApiError, api } from '../api';
import { PieceIcon } from '../components/art';
import { Button, Card, ErrorBox, Field, Modal, NumberInput, PageHeader, Spinner, StatusPill, toast, toastError } from '../components/ui';
import { useLoad } from '../lib/hooks';
import { gameUrl, playtestUrl, stableStringify, withBoard } from '../lib/level';
import { Link, setLeaveGuard } from '../router';
import { BoardPainter } from './BoardPainter';
import { GoalsEditor } from './GoalsEditor';
import { RandomLevel } from './RandomLevel';
import { SimulatePanel } from './SimulatePanel';

const definitionOnly = ({ id: _id, ...def }: LevelDef): Omit<LevelDef, 'id'> => def;

export function LevelEditor({ id }: { id: number }) {
  const loaded = useLoad(async () => (await api.get<{ level: AdminLevel }>(`/levels/${id}`)).level, [id]);
  const [meta, setMeta] = useState<AdminLevel | null>(null);
  const [def, setDef] = useState<LevelDef | null>(null);
  const [saved, setSaved] = useState<LevelDef | null>(null);
  const [past, setPast] = useState<LevelDef[]>([]);
  const [future, setFuture] = useState<LevelDef[]>([]);
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    if (!loaded.data) return;
    setMeta(loaded.data);
    setDef(loaded.data.definition);
    setSaved(loaded.data.definition);
  }, [loaded.data]);

  const dirty = !!def && !!saved && stableStringify(def) !== stableStringify(saved);
  const check = useMemo(() => (def ? checkLevel(def) : { errors: [], warnings: [] }), [def]);

  useEffect(() => {
    if (!dirty) return;
    setLeaveGuard(() => window.confirm('Leave without saving your changes to this level?'));
    const onUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      setLeaveGuard(null);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);

  /** Remembers the current state for undo (board strokes, goals, presets). */
  const snapshot = (): void => {
    if (!def) return;
    setPast((p) => [...p.slice(-49), def]);
    setFuture([]);
  };
  const undo = (): void => {
    if (!def || past.length === 0) return;
    setFuture((f) => [def, ...f]);
    setDef(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  };
  const redo = (): void => {
    if (!def || future.length === 0) return;
    setPast((p) => [...p, def]);
    setDef(future[0]);
    setFuture((f) => f.slice(1));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loaded.error && !meta) return <ErrorBox error={loaded.error} onRetry={loaded.reload} />;
  if (!meta || !def) return <Spinner />;

  const set = (patch: Partial<LevelDef>): void => setDef({ ...def, ...patch });

  const save = async (): Promise<AdminLevel | null> => {
    setBusy('save');
    setServerErrors([]);
    try {
      const r = await api.put<{ level: AdminLevel }>(`/levels/${meta.id}`, { definition: definitionOnly(def) });
      setMeta(r.level);
      setDef(r.level.definition);
      setSaved(r.level.definition);
      toast(r.level.version !== meta.version ? `Saved (version ${r.level.version})` : 'Saved');
      return r.level;
    } catch (e) {
      if (e instanceof ApiError && e.errors.length) setServerErrors(e.errors);
      toastError(e);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const publish = async (on: boolean): Promise<void> => {
    if (dirty && !(await save())) return;
    setBusy('publish');
    setServerErrors([]);
    try {
      const r = await api.post<{ level: AdminLevel }>(`/levels/${meta.id}/${on ? 'publish' : 'unpublish'}`);
      setMeta(r.level);
      toast(on ? 'Published: the level is in the game' : 'Unpublished: the level is hidden from the game');
    } catch (e) {
      if (e instanceof ApiError && e.errors.length) setServerErrors(e.errors);
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const playtest = (): void => {
    window.open(playtestUrl(gameUrl(import.meta.env.DEV, location), def, meta?.pitch), '_blank', 'noopener');
  };

  const board = boardOf(def);
  const hasBalls = def.goals.some((g) => g.type === 'balls');
  const publishedWithErrors = meta.status === 'published' && check.errors.length > 0;

  return (
    <>
      <PageHeader
        back={
          <Link to={`seasons/${meta.seasonId}`} className="back">
            ← Season
          </Link>
        }
        title={
          <>
            {def.name || 'Untitled level'} <StatusPill status={meta.status} />
            <span className="version">v{meta.version}</span>
            {dirty && <span className="dirty">Unsaved changes</span>}
          </>
        }
      >
        <Button small kind="ghost" onClick={undo} disabled={past.length === 0} title="Undo (Ctrl+Z)">
          Undo
        </Button>
        <Button small kind="ghost" onClick={redo} disabled={future.length === 0} title="Redo (Ctrl+Shift+Z)">
          Redo
        </Button>
        <Button onClick={() => setDrawing(true)} title="Replaces this level with a random one of the difficulty you pick (Undo brings this one back)">
          🎲 Random level
        </Button>
        <Button onClick={playtest} title="Opens the game in a new tab with this level, as it is now (unsaved changes included)">
          Play test in game
        </Button>
        <Button kind="primary" onClick={save} busy={busy === 'save'} disabled={!dirty || publishedWithErrors} title={publishedWithErrors ? 'A published level must have no problems. Fix them or unpublish first.' : undefined}>
          Save
        </Button>
        {meta.status === 'published' ? (
          <Button onClick={() => publish(false)} busy={busy === 'publish'}>
            Unpublish
          </Button>
        ) : (
          <Button kind="primary" onClick={() => publish(true)} busy={busy === 'publish'} disabled={check.errors.length > 0} title={check.errors.length ? 'Fix the problems first' : dirty ? 'Saves, then publishes' : undefined}>
            {dirty ? 'Save & publish' : 'Publish'}
          </Button>
        )}
      </PageHeader>

      {drawing && (
        <Modal title="Replace with a random level" onClose={() => setDrawing(false)}>
          <p className="field-hint">The board, goals, moves, stars, name and intro are all replaced. Nothing is saved until you save, and Undo brings this level back.</p>
          <RandomLevel
            action="Draw a random level"
            onLevel={({ level }) => {
              snapshot();
              setDef({ ...level, id: def.id });
              setDrawing(false);
            }}
          />
        </Modal>
      )}

      <div className="editor">
        <div className="editor-board">
          <Card title="Board">
            <BoardPainter
              board={board}
              grass={meta?.pitch}
              onStrokeStart={snapshot}
              onChange={(b) => setDef((d) => (d ? withBoard(d, b) : d))}
            />
          </Card>
          <Card title="Checks">
            <Checks errors={[...new Set([...check.errors, ...serverErrors])]} warnings={check.warnings} />
          </Card>
        </div>

        <div className="editor-side">
          <Card title="Level">
            <Field label="Name">
              <input value={def.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Intro" hint="Shown before kick-off.">
              <input value={def.intro ?? ''} maxLength={200} onChange={(e) => set({ intro: e.target.value })} />
            </Field>
            <div className="row-3">
              <Field label="Player types" hint={<PieceRow colors={def.colors} />}>
                <select value={def.colors} onChange={(e) => set({ colors: Number(e.target.value) })}>
                  {[3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Moves">
                <NumberInput value={def.moves} min={1} max={999} onChange={(n) => set({ moves: Math.round(n) })} />
              </Field>
              <Field label="Footballs on board" hint={hasBalls ? 'At once.' : 'Only with a football goal.'}>
                <NumberInput value={def.ballsOnBoard ?? 1} min={1} max={9} onChange={(n) => set({ ballsOnBoard: Math.round(n) })} disabled={!hasBalls} />
              </Field>
            </div>
            <Field label="Difficulty" hint="Shown to players on the level map and before kick-off. The simulated players below suggest one.">
              <select value={def.difficulty ?? ''} onChange={(e) => set({ difficulty: (e.target.value || undefined) as Difficulty | undefined })}>
                <option value="">Not shown</option>
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d[0].toUpperCase() + d.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
          </Card>

          <Card title="Goals">
            <GoalsEditor
              level={def}
              onChange={(goals) => {
                snapshot();
                set({ goals });
              }}
            />
          </Card>

          <Card title="Stars">
            <p className="field-hint">Total score (match points and 1,000 for each unused move) needed for each star.</p>
            <div className="row-3">
              {([0, 1, 2] as const).map((i) => (
                <Field key={i} label={'★'.repeat(i + 1)}>
                  <NumberInput
                    value={def.stars[i]}
                    min={0}
                    step={500}
                    onChange={(n) => {
                      const stars = [...def.stars] as [number, number, number];
                      stars[i] = Math.round(n);
                      set({ stars });
                    }}
                  />
                </Field>
              ))}
            </div>
          </Card>

          <Card title="Simulated players">
            <SimulatePanel
              level={def}
              blocked={check.errors.length ? 'Fix the problems first.' : null}
              onApply={(s) => {
                snapshot();
                set({ stars: s.stars, times: s.times, difficulty: s.difficulty });
                toast('Suggested stars and difficulty applied (not saved yet)', 'info');
              }}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

function PieceRow({ colors }: { colors: number }) {
  return (
    <span className="piece-row">
      {Array.from({ length: colors }, (_, i) => (
        <PieceIcon key={i} index={i} size={16} />
      ))}
    </span>
  );
}

function Checks({ errors, warnings }: { errors: string[]; warnings: string[] }) {
  if (!errors.length && !warnings.length) return <p className="ok-text">✓ No problems found. The level can be published.</p>;
  return (
    <ul className="checks">
      {errors.map((e) => (
        <li key={e} className="check-error">
          {e}
        </li>
      ))}
      {warnings.map((w) => (
        <li key={w} className="check-warning">
          {w}
        </li>
      ))}
    </ul>
  );
}
