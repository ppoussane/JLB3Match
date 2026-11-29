import { useEffect, useState } from 'react';
import { bus } from '../bus';
import { PedalArt } from './icons';

function Pedal({ kind }: { kind: 'gas' | 'brake' }) {
  const [down, setDown] = useState(false);
  const set = (v: boolean) => {
    setDown(v);
    bus.emit('ui:input', { [kind]: v });
  };
  return (
    <button
      className={`pedal pedal-${kind} ${down ? 'down' : ''}`}
      aria-label={kind === 'gas' ? 'Gas' : 'Brake'}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <PedalArt kind={kind} />
      <span className="pedal-label">{kind === 'gas' ? 'GAS' : 'BRAKE'}</span>
    </button>
  );
}

/** On-screen pedals for touch screens (hidden on desktop by CSS). */
export function Pedals() {
  useEffect(() => () => bus.emit('ui:input', { gas: false, brake: false }), []);
  return (
    <div className="pedals">
      <Pedal kind="brake" />
      <Pedal kind="gas" />
    </div>
  );
}

let hintShown = false;

/** Keyboard reminder shown briefly on desktop, once per session. */
export function KeyHint() {
  const [show, setShow] = useState(!hintShown);
  useEffect(() => {
    hintShown = true;
    const t = window.setTimeout(() => setShow(false), 6000);
    return () => window.clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className="key-hint">
      <kbd>←</kbd> brake / reverse <span className="dot">·</span> <kbd>→</kbd> gas <span className="dot">·</span> tilt in the
      air with the same keys <span className="dot">·</span> <kbd>Esc</kbd> pause
    </div>
  );
}
