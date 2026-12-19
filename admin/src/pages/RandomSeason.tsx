/**
 * "Random levels": a whole season's levels at random. randomSeasonPlan (the game's generate.ts) picks each level's
 * difficulty, rising through the season or the same for all, and its main goal, never the same twice in a row. Each
 * level is then drawn and played by simulated players to set its moves, as "Random level" does (RandomLevel.tsx), a
 * few at a time in Web Workers. They join the season in order as they're ready, each with a name no other level of
 * the season has (while its goal has names left).
 */
import { useEffect, useRef, useState } from 'react';
import { BOARD_SIZES } from '@game/content/board';
import { DIFFICULTIES, type SeasonDifficulty, freshName, randomSeasonPlan } from '@game/content/generate';
import type { TuneResult } from '@game/content/simulate';
import type { AdminLevel, AdminSeason } from '@server/admin-api';
import { api, errorMessage } from '../api';
import { Button, Field, NumberInput, toast } from '../components/ui';
import type { GenerateMessage, GenerateRequest } from '../workers/generate.worker';

/** As for one random level: games per simulated player for each level tried, and levels tried before settling for the closest. */
const RUNS = 20;
const TRIES = 10;
const MAX_LEVELS = 40;

const CHOICES: readonly SeasonDifficulty[] = ['rising', ...DIFFICULTIES];

/** Levels made at the same time: one per spare processor core, up to four. */
const workerCount = (): number => Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));

const levels = (n: number): string => `${n} level${n === 1 ? '' : 's'}`;

interface Progress {
  made: number;
  added: number;
  total: number;
}

export function RandomSeason({
  season,
  onAdded,
  onRunning,
  onDone,
}: {
  season: AdminSeason;
  onAdded: (level: AdminLevel) => void;
  /** Whether levels are being made, so closing the window can ask first. */
  onRunning?: (running: boolean) => void;
  onDone: () => void;
}) {
  const [count, setCount] = useState(15);
  const [difficulty, setDifficulty] = useState<SeasonDifficulty>('rising');
  const [size, setSize] = useState<number | ''>('');
  const [publish, setPublish] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopRun = useRef<(() => void) | null>(null);
  // Closing the window stops it; the levels already added stay.
  useEffect(() => () => stopRun.current?.(), []);

  const running = progress !== null;
  useEffect(() => {
    onRunning?.(running);
  }, [running]);

  const total = Math.max(1, Math.min(MAX_LEVELS, Math.round(count) || 1));

  const start = (): void => {
    setError(null);
    const board = size === '' ? {} : { rows: BOARD_SIZES[size].rows, cols: BOARD_SIZES[size].cols };
    const plan = randomSeasonPlan({ count: total, seed: (Math.random() * 2 ** 32) >>> 0, difficulty, ...board });
    const results: TuneResult[] = [];
    const taken = new Set(season.levels.map((l) => l.definition.name));
    const workers: Worker[] = [];
    let next = 0;
    let made = 0;
    let added = 0;
    let off = 0; // levels that play at another difficulty than planned (none of their tries landed on it)
    let stopped = false;
    let saving = Promise.resolve();
    const show = (): void => setProgress({ made, added, total });

    /** Stops making levels; the ones added so far stay in the season. */
    const stop = (problem?: string): void => {
      if (stopped) return;
      stopped = true;
      for (const w of workers) w.terminate();
      stopRun.current = null;
      // A level being saved still arrives.
      void saving.then(() => {
        setProgress(null);
        if (problem) setError(added ? `${problem} The ${levels(added)} made before that are in the season.` : problem);
        else toast(`Stopped: ${added ? `${levels(added)} added` : 'no levels added'}`, 'info');
      });
    };

    /** Adds the levels that are ready, in order: level 3 waits for level 2. */
    const saveReady = (): void => {
      saving = saving.then(async () => {
        try {
          while (!stopped && results[added]) {
            const { level: drawn, hit } = results[added];
            const { id: _id, ...definition } = drawn;
            definition.name = freshName(definition, taken);
            taken.add(definition.name);
            let { level } = await api.post<{ level: AdminLevel }>(`/seasons/${season.id}/levels`, { definition });
            if (publish && level.check.errors.length === 0) ({ level } = await api.post<{ level: AdminLevel }>(`/levels/${level.id}/publish`));
            added++;
            if (!hit) off++;
            onAdded(level);
            show();
          }
        } catch (e) {
          return stop(errorMessage(e));
        }
        if (stopped || added < total) return;
        stopped = true;
        stopRun.current = null;
        setProgress(null);
        const offText = off ? ` ${off === 1 ? 'One plays' : `${off} play`} at another difficulty than planned: see the labels.` : '';
        toast(`${levels(total)} added${publish ? ' and published' : ' as drafts'}.${offText}`);
        onDone();
      });
    };

    /** Gives a worker the next level to make, or lets it go when there are none left. */
    const give = (w: Worker): void => {
      if (stopped || next >= total) return w.terminate();
      const i = next++;
      w.onmessage = (e: MessageEvent<GenerateMessage>) => {
        const m = e.data;
        if (m.type === 'progress' || stopped) return;
        if (m.type === 'error') return stop(m.message);
        results[i] = m.result;
        made++;
        show();
        saveReady();
        give(w);
      };
      const req: GenerateRequest = { options: plan[i], runs: RUNS, tries: TRIES };
      w.postMessage(req);
    };

    stopRun.current = () => stop();
    show();
    for (let k = 0; k < Math.min(workerCount(), total); k++) {
      const w = new Worker(new URL('../workers/generate.worker.ts', import.meta.url), { type: 'module' });
      w.onerror = (e) => stop(e.message || 'Making a level stopped with an error.');
      workers.push(w);
      give(w);
    }
  };

  return (
    <div className="random-level">
      <div className="row-2">
        <Field
          label="Levels"
          hint={season.levels.length ? `Up to ${MAX_LEVELS}, added after the ${levels(season.levels.length)} already here.` : `Up to ${MAX_LEVELS}. Built-in seasons have 14 to 16.`}
        >
          <NumberInput value={count} min={1} max={MAX_LEVELS} step={1} disabled={running} onChange={setCount} />
        </Field>
        <Field label="Board">
          <select value={size} disabled={running} onChange={(e) => setSize(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">Any (mostly 9 x 9)</option>
            {BOARD_SIZES.map((s, i) => (
              <option key={s.name} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Difficulty" hint={difficulty === 'rising' ? 'Easy at first, then medium and hard, and very hard for the last few.' : `Every level ${difficulty}.`}>
        <div className="difficulty-pick" role="radiogroup">
          {CHOICES.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={d === difficulty}
              className={`difficulty-chip difficulty-${d.replace(' ', '-')}${d === difficulty ? ' on' : ''}`}
              disabled={running}
              onClick={() => setDifficulty(d)}
            >
              {d === 'rising' ? 'Getting harder' : d}
            </button>
          ))}
        </div>
      </Field>
      <label className="checkbox">
        <input type="checkbox" checked={publish} disabled={running} onChange={(e) => setPublish(e.target.checked)} />
        <span>Publish each level as it's added (otherwise they're drafts, for you to try first)</span>
      </label>
      <div className="form-actions left">
        {running ? (
          <Button onClick={() => stopRun.current?.()}>Stop</Button>
        ) : (
          <Button kind="primary" onClick={start}>
            🎲 Make {levels(total)}
          </Button>
        )}
      </div>
      {progress && (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.added}>
          <div className="progress-bar" style={{ width: `${(100 * progress.made) / progress.total}%` }} />
          <span>
            {progress.made} of {levels(progress.total)} made, {progress.added} added to the season
          </span>
        </div>
      )}
      {error && <div className="error-box">{error}</div>}
      <p className="field-hint">
        Each level is drawn at random, with a main goal different from the level before, then played by simulated players to set its moves, like a single random level (a few at a time). They arrive in
        order, each with a name of its own, and you can change any of them afterwards.
      </p>
    </div>
  );
}
