/// Draws random levels and tunes their moves with simulated players, off the main thread (it is CPU-heavy).
import { type RandomLevelOptions, randomTunedLevel } from '@game/content/generate';
import type { TuneResult } from '@game/content/simulate';

export interface GenerateRequest {
  options: RandomLevelOptions;
  /** Games per simulated player for each level tried. */
  runs: number;
  /** Levels to try before settling for the closest. */
  tries: number;
}

export type GenerateMessage =
  | { type: 'progress'; tryNo: number; done: number; total: number }
  | { type: 'done'; result: TuneResult }
  | { type: 'error'; message: string };

// The DOM lib types `self` as a Window; in a worker it is the worker scope.
const scope = self as unknown as { postMessage(m: GenerateMessage): void; onmessage: ((e: MessageEvent<GenerateRequest>) => void) | null };

scope.onmessage = (e) => {
  const { options, runs, tries } = e.data;
  let last = 0;
  try {
    const result = randomTunedLevel(options, {
      runs,
      tries,
      onProgress: (tryNo, done, total) => {
        const now = performance.now();
        if (done === total || now - last > 80) {
          last = now;
          scope.postMessage({ type: 'progress', tryNo, done, total });
        }
      },
    });
    scope.postMessage({ type: 'done', result });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
