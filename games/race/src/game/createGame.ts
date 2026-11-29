import Phaser from 'phaser';
import { MAX_DPR } from '../config';
import { RaceScene } from './scenes/RaceScene';

// In development, editing game code reloads the page instead of hot-swapping
// the running game (which would leave React and Phaser out of sync).
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());

/**
 * Starts Phaser inside `parent`. The canvas is rendered at device-pixel
 * resolution (capped) and shown at CSS size, so it stays sharp on phones.
 * Returns a function that tears the game down.
 */
export function createGame(parent: HTMLElement): () => void {
  const ratio = () => Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const size = () => ({ w: Math.max(1, parent.clientWidth), h: Math.max(1, parent.clientHeight) });

  const { w, h } = size();
  const r = ratio();
  const game = new Phaser.Game({
    // WebGL when available, Canvas otherwise (some locked-down browsers have no WebGL).
    type: Phaser.AUTO,
    parent,
    width: Math.round(w * r),
    height: Math.round(h * r),
    backgroundColor: '#d6f0ff',
    scale: { mode: Phaser.Scale.NONE, zoom: 1 / r },
    render: { antialias: true, powerPreference: 'high-performance' },
    audio: { noAudio: true },
    banner: false,
    scene: [RaceScene],
  });

  let last = `${w}x${h}@${r}`;
  const onResize = () => {
    const { w, h } = size();
    const r = ratio();
    const key = `${w}x${h}@${r}`;
    if (key === last) return;
    last = key;
    game.scale.resize(Math.round(w * r), Math.round(h * r));
    game.scale.setZoom(1 / r);
  };
  const observer = new ResizeObserver(onResize);
  observer.observe(parent);

  return () => {
    observer.disconnect();
    game.destroy(true);
  };
}
