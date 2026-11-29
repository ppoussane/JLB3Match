import { useEffect, useRef } from 'react';
import type { CarBodyDef } from '../game/car/carData';
import { drawCarPreview } from '../game/car/carDraw';

/** Draws a car with the same art code the game uses, sized to its box. */
export function CarPreview({ body, locked }: { body: CarBodyDef; locked: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      drawCarPreview(ctx, body, w, h);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [body]);

  return <canvas ref={ref} className={`car-preview ${locked ? 'locked' : ''}`} />;
}
