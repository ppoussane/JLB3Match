import { useEffect, useState } from 'react';
import { bus, type Lights } from '../bus';

// Remember the latest state even while the HUD isn't mounted yet, so the
// lights show correctly from the very first frame of a run.
let last: Lights = { lit: 0, green: false, show: false };
bus.on('game:lights', (l) => {
  last = l;
});

/** The three start lights: they turn red one by one, then all go green. */
export function StartLights() {
  const [state, setState] = useState<Lights>(last);
  useEffect(() => bus.on('game:lights', setState), []);
  if (!state.show) return null;
  return (
    <div className={`start-lights ${state.green ? 'go' : ''}`} aria-live="polite">
      <div className="lights-box">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`lamp ${state.green ? 'green' : i < state.lit ? 'red' : ''}`} />
        ))}
      </div>
      <div className="lights-text">{state.green ? 'GO!' : state.lit > 0 ? 'Get ready…' : ''}</div>
    </div>
  );
}
