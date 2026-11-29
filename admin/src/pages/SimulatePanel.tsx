/** "Test with simulated players": runs simulateLevel in a Web Worker and suggests stars and times. */
import { useEffect, useRef, useState } from 'react';
import type { Bot, SimulationReport } from '@game/content/simulate';
import type { LevelDef, SpeedTimes } from '@game/core/types';
import { Button } from '../components/ui';
import { num, pct } from '../lib/format';
import { stableStringify } from '../lib/level';
import type { SimulateMessage, SimulateRequest } from '../workers/simulate.worker';

const RUNS = 30;

const BOT_NAMES: Record<Bot, { name: string; about: string }> = {
  random: { name: 'Careless', about: 'any swap that works' },
  mixed: { name: 'Casual', about: 'careful half the time' },
  greedy: { name: 'Careful', about: 'the best-looking swap' },
};

interface State {
  running: boolean;
  done: number;
  total: number;
  report: SimulationReport | null;
  error: string | null;
  /** The level the report is for. */
  key: string | null;
}

export function SimulatePanel({ level, blocked, onApply }: { level: LevelDef; blocked: string | null; onApply: (s: { stars: [number, number, number]; times: SpeedTimes }) => void }) {
  const [s, setS] = useState<State>({ running: false, done: 0, total: 0, report: null, error: null, key: null });
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  const run = (): void => {
    worker.current?.terminate();
    const w = new Worker(new URL('../workers/simulate.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const key = stableStringify(level);
    setS({ running: true, done: 0, total: RUNS * 3, report: null, error: null, key });
    w.onmessage = (e: MessageEvent<SimulateMessage>) => {
      const m = e.data;
      if (m.type === 'progress') setS((p) => ({ ...p, done: m.done, total: m.total }));
      else {
        w.terminate();
        worker.current = null;
        if (m.type === 'done') setS((p) => ({ ...p, running: false, report: m.report }));
        else setS((p) => ({ ...p, running: false, error: m.message }));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      worker.current = null;
      setS((p) => ({ ...p, running: false, error: e.message || 'The simulation stopped with an error.' }));
    };
    const req: SimulateRequest = { level, runs: RUNS };
    w.postMessage(req);
  };

  const cancel = (): void => {
    worker.current?.terminate();
    worker.current = null;
    setS((p) => ({ ...p, running: false }));
  };

  const r = s.report;
  const stale = r && s.key !== stableStringify(level);

  return (
    <div className="simulate">
      <p className="field-hint">
        {RUNS} games each by careless, casual and careful simulated players, on the same boards every time. The mix of players is a quarter careless, half casual and a quarter careful.
      </p>
      <div className="form-actions left">
        {s.running ? (
          <Button onClick={cancel}>Stop</Button>
        ) : (
          <Button kind="primary" onClick={run} disabled={!!blocked} title={blocked ?? undefined}>
            {r ? 'Test again' : 'Test with simulated players'}
          </Button>
        )}
        {blocked && !s.running && <span className="field-hint">{blocked}</span>}
      </div>
      {s.running && (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={s.total} aria-valuenow={s.done}>
          <div className="progress-bar" style={{ width: `${s.total ? (100 * s.done) / s.total : 0}%` }} />
          <span>
            {s.done} / {s.total} games
          </span>
        </div>
      )}
      {s.error && <div className="error-box">{s.error}</div>}
      {r && (
        <div className={`sim-report${stale ? ' stale' : ''}`}>
          {stale && <p className="warning-text">The level has changed since this test.</p>}
          <div className="sim-summary">
            <div>
              <span className="stat-value">{pct(r.winRate)}</span>
              <span className="stat-label">win rate</span>
            </div>
            <div>
              <span className={`difficulty difficulty-${r.difficulty.replace(' ', '-')}`}>{r.difficulty}</span>
              <span className="stat-label">difficulty</span>
            </div>
          </div>
          <p className="field-hint">Moves and totals of the winning games: 10th percentile · median · 90th percentile.</p>
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Player</th>
                  <th className="num">Wins</th>
                  <th className="num" title="Swaps used in winning games: 10th percentile, median, 90th percentile">Moves used</th>
                  <th className="num" title="Totals of winning games (match points plus unused moves): 10th percentile, median, 90th percentile">Winning totals</th>
                </tr>
              </thead>
              <tbody>
                {r.bots.map((b) => (
                  <tr key={b.bot}>
                    <td>
                      {BOT_NAMES[b.bot].name}
                      <span className="bot-about">{BOT_NAMES[b.bot].about}</span>
                    </td>
                    <td className="num">
                      {b.wins}/{b.runs}
                    </td>
                    <td className="num">{b.wins ? b.moves.join(' · ') : '–'}</td>
                    <td className="num">{b.wins ? b.totals.map(num).join(' · ') : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sim-suggest">
            <div>
              <strong>Suggested stars:</strong> {r.suggested.stars.map(num).join(' / ')}
            </div>
            <div>
              <strong>Suggested times:</strong> average {r.suggested.times.average} s, top 10% {r.suggested.times.top10} s, record {r.suggested.times.record} s
            </div>
            <Button small kind="primary" onClick={() => onApply(r.suggested)}>
              Apply suggestions
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
