import { useEffect, useRef } from 'react';
import { createGame } from './createGame';

/** Hosts the Phaser canvas. Created once; the React UI floats on top. */
export function PhaserView() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return createGame(ref.current);
  }, []);
  return <div ref={ref} className="game-canvas" />;
}
