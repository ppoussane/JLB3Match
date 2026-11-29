import { useEffect, useState, type ReactNode } from 'react';
import { bus, type HudState, type Toast } from '../bus';
import { Dashboard } from './Dashboard';
import { CoinIcon, FlagIcon, FuelIcon, PauseIcon, WrenchIcon } from './icons';
import { StartLights } from './StartLights';

const EMPTY: HudState = { distance: 0, best: 0, coins: 0, fuel: 1, health: 1, speedKmh: 0 };

function Gauge({ value, kind, icon }: { value: number; kind: 'fuel' | 'health'; icon: ReactNode }) {
  const pct = Math.max(0, Math.min(1, value));
  const low = pct < (kind === 'fuel' ? 0.22 : 0.3);
  return (
    <div className={`gauge gauge-${kind} ${low ? 'low' : ''}`}>
      <span className="gauge-icon">{icon}</span>
      <div className="gauge-track">
        <div className="gauge-fill" style={{ transform: `scaleX(${pct})` }} />
      </div>
    </div>
  );
}

function Toasts() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(
    () =>
      bus.on('game:toast', (t) => {
        setItems((list) => [...list.slice(-2), t]);
        window.setTimeout(() => setItems((list) => list.filter((x) => x.id !== t.id)), 1900);
      }),
    [],
  );
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Hud({ onPause, showPause }: { onPause: () => void; showPause: boolean }) {
  const [hud, setHud] = useState<HudState>(EMPTY);
  useEffect(() => bus.on('game:hud', setHud), []);

  return (
    <div className="hud">
      <div className="hud-left">
        <Gauge kind="fuel" value={hud.fuel} icon={<FuelIcon />} />
        <Gauge kind="health" value={hud.health} icon={<WrenchIcon />} />
      </div>

      <div className="hud-center">
        <div className="distance">
          {hud.distance.toLocaleString()}
          <span className="unit">m</span>
        </div>
        {hud.best > 0 && (
          <div className="best">
            <FlagIcon /> Best {hud.best.toLocaleString()} m
          </div>
        )}
      </div>

      <div className="hud-right">
        <div className="coins">
          <CoinIcon />
          <span key={hud.coins} className="bump">
            {hud.coins.toLocaleString()}
          </span>
        </div>
        {showPause && (
          <button className="icon-btn" onClick={onPause} aria-label="Pause">
            <PauseIcon />
          </button>
        )}
      </div>

      <Dashboard />
      <StartLights />
      <Toasts />
    </div>
  );
}
