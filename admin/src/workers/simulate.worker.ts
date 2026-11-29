/// Runs simulated players off the main thread (simulateLevel is CPU-heavy).
import { simulateLevel } from '@game/content/simulate';
import type { LevelDef } from '@game/core/types';

export interface SimulateRequest {
  level: LevelDef;
  runs: number;
}

export type SimulateMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; report: ReturnType<typeof simulateLevel> }
  | { type: 'error'; message: string };

// The DOM lib types `self` as a Window; in a worker it is the worker scope.
const scope = self as unknown as { postMessage(m: SimulateMessage): void; onmessage: ((e: MessageEvent<SimulateRequest>) => void) | null };

scope.onmessage = (e) => {
  const { level, runs } = e.data;
  let last = 0;
  try {
    const report = simulateLevel(level, {
      runs,
      onProgress: (done, total) => {
        const now = performance.now();
        if (done === total || now - last > 80) {
          last = now;
          scope.postMessage({ type: 'progress', done, total });
        }
      },
    });
    scope.postMessage({ type: 'done', report });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
