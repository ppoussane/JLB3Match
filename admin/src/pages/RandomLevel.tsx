/**
 * "Random level": draws a level from everything a level can have (shapes, obstacles, goals) and plays it with
 * simulated players to set its moves, stars and difficulty. Runs in a Web Worker (generate.worker.ts). Used when
 * adding a level to a season and in the level editor.
 */
import { useEffect, useRef, useState } from 'react';
import { BOARD_SIZES } from '@game/content/board';
import { DIFFICULTIES, type Difficulty, LEVEL_KINDS, type LevelKind, type RandomLevelOptions } from '@game/content/generate';
import type { TuneResult } from '@game/content/simulate';
import { Button, Field, toast } from '../components/ui';
import { pct } from '../lib/format';
import { GOAL_LABELS } from '../lib/level';
import type { GenerateMessage, GenerateRequest } from '../workers/generate.worker';

/** Games per simulated player for each level tried, and levels tried before settling for the closest. */
const RUNS = 20;
const TRIES = 10;

const DIFFICULTY_ABOUT: Record<Difficulty, string> = {
  easy: 'about 9 in 10 games won',
  medium: 'about 7 in 10',
  hard: 'about half',
  'very hard': 'about 1 in 3',
};

interface Progress {
  tryNo: number;
  done: number;
  total: number;
}

export function RandomLevel({ onLevel, action = 'Create random level' }: { onLevel: (r: TuneResult) => void | Promise<void>; action?: string }) {
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [kind, setKind] = useState<LevelKind | ''>('');
  const [size, setSize] = useState<number | ''>('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  const stop = (): void => {
    worker.current?.terminate();
    worker.current = null;
    setProgress(null);
  };

  const run = (): void => {
    stop();
    setError(null);
    const w = new Worker(new URL('../workers/generate.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setProgress({ tryNo: 1, done: 0, total: RUNS * 3 });
    w.onmessage = async (e: MessageEvent<GenerateMessage>) => {
      const m = e.data;
      if (m.type === 'progress') return setProgress({ tryNo: m.tryNo, done: m.done, total: m.total });
      stop();
      if (m.type === 'error') return setError(m.message);
      const { level, report, hit } = m.result;
      toast(
        hit
          ? `A ${difficulty} level: ${level.moves} moves, ${pct(report.winRate)} of simulated games won`
          : `No level landed on ${difficulty} in ${TRIES} tries. The closest plays as ${level.difficulty} (${pct(report.winRate)} won).`,
        hit ? 'ok' : 'info',
      );
      setSaving(true);
      try {
        await onLevel(m.result);
      } finally {
        setSaving(false);
      }
    };
    w.onerror = (e) => {
      stop();
      setError(e.message || 'Making the level stopped with an error.');
    };
    const board = size === '' ? {} : { rows: BOARD_SIZES[size].rows, cols: BOARD_SIZES[size].cols };
    const options: RandomLevelOptions = { seed: (Math.random() * 2 ** 32) >>> 0, difficulty, ...(kind ? { kind } : {}), ...board };
    const req: GenerateRequest = { options, runs: RUNS, tries: TRIES };
    w.postMessage(req);
  };

  const running = progress !== null;
  return (
    <div className="random-level">
      <Field label="Difficulty" hint={`Simulated players win ${DIFFICULTY_ABOUT[difficulty]}.`}>
        <div className="difficulty-pick" role="radiogroup">
          {DIFFICULTIES.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={d === difficulty}
              className={`difficulty-chip difficulty-${d.replace(' ', '-')}${d === difficulty ? ' on' : ''}`}
              disabled={running || saving}
              onClick={() => setDifficulty(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </Field>
      <div className="row-2">
        <Field label="Main goal">
          <select value={kind} disabled={running || saving} onChange={(e) => setKind(e.target.value as LevelKind | '')}>
            <option value="">Any (harder kinds on harder levels)</option>
            {LEVEL_KINDS.map((k) => (
              <option key={k} value={k}>
                {GOAL_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Board">
          <select value={size} disabled={running || saving} onChange={(e) => setSize(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">Any (mostly 9 x 9)</option>
            {BOARD_SIZES.map((s, i) => (
              <option key={s.name} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="form-actions left">
        {running ? (
          <Button onClick={stop}>Stop</Button>
        ) : (
          <Button kind="primary" onClick={run} busy={saving}>
            🎲 {action}
          </Button>
        )}
      </div>
      {running && (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
          <div className="progress-bar" style={{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }} />
          <span>
            Level {progress.tryNo} of up to {TRIES}: {progress.done} / {progress.total} simulated games
          </span>
        </div>
      )}
      {error && <div className="error-box">{error}</div>}
      <p className="field-hint">
        Picks a shape, goals and obstacles at random, then plays the level with simulated players and sets the moves so it plays at the difficulty chosen. You can change anything afterwards in the editor.
      </p>
    </div>
  );
}
