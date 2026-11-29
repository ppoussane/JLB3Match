import { useEffect, useRef } from 'react';
import { drawThemePreview } from '../game/art/backdrop';
import type { Theme } from '../game/art/theme';

/** A little painting of a level's theme, drawn with the same code as the game's backgrounds. */
export function LevelPreview({ theme }: { theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) drawThemePreview(ctx, theme, w, h);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [theme]);
  return <canvas ref={ref} className="level-canvas" />;
}
