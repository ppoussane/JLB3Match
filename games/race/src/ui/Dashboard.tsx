import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { telemetry } from '../telemetry';

// A retro instrument cluster: tachometer, gear shifter and speedometer.
// Needles are moved directly in an animation loop (no React re-renders).

const START = 135; // degrees, clockwise from +x (screen coordinates)
const SWEEP = 270;
const angleFor = (v: number, max: number) => START + SWEEP * Math.min(1, Math.max(0, v / max));

function polar(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
}

function arcPath(r: number, from: number, to: number): string {
  const [x0, y0] = polar(r, from);
  const [x1, y1] = polar(r, to);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

interface DialProps {
  max: number;
  major: number;
  minor: number;
  label: string;
  needleRef: RefObject<SVGGElement | null>;
  redRef?: RefObject<SVGPathElement | null>;
  children?: ReactNode;
}

function Dial({ max, major, minor, label, needleRef, redRef, children }: DialProps) {
  const id = useId().replace(/:/g, '');
  const ticks = [];
  for (let v = 0; v <= max + 1e-6; v += minor) {
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    const a = angleFor(v, max);
    const [x0, y0] = polar(80, a);
    const [x1, y1] = polar(isMajor ? 67 : 73, a);
    ticks.push(<line key={`t${v}`} x1={x0} y1={y0} x2={x1} y2={y1} className={isMajor ? 'tick major' : 'tick'} />);
    if (isMajor) {
      const [tx, ty] = polar(55, a);
      ticks.push(
        <text key={`l${v}`} x={tx} y={ty} className="dial-num">
          {Math.round(v)}
        </text>,
      );
    }
  }
  return (
    <svg className="dial" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id={`bezel${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f4f6f8" />
          <stop offset="0.45" stopColor="#8d949e" />
          <stop offset="0.55" stopColor="#5d636c" />
          <stop offset="1" stopColor="#e3e7ec" />
        </linearGradient>
        <radialGradient id={`face${id}`} cx="0.5" cy="0.42" r="0.6">
          <stop offset="0" stopColor="#2c3038" />
          <stop offset="1" stopColor="#0f1115" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill={`url(#bezel${id})`} />
      <circle cx="100" cy="100" r="89" fill={`url(#face${id})`} />
      {redRef && <path ref={redRef} className="dial-red" d="" />}
      {ticks}
      <text x="100" y="146" className="dial-label">
        {label}
      </text>
      {children}
      <g ref={needleRef} transform={`rotate(${START} 100 100)`}>
        <polygon points="96,100 100,95.5 176,99 176,101 100,104.5" className="needle" />
      </g>
      <circle cx="100" cy="100" r="11" className="cap" />
      <circle cx="97" cy="97" r="4" fill="rgba(255,255,255,0.25)" />
      <ellipse cx="100" cy="58" rx="62" ry="30" fill="rgba(255,255,255,0.05)" />
    </svg>
  );
}

const SLOTS: Record<string, [number, number]> = {
  '1': [30, 30],
  '2': [30, 90],
  '3': [60, 30],
  '4': [60, 90],
  '5': [90, 30],
  R: [90, 90],
  N: [60, 60],
};

export function Dashboard() {
  const tachNeedle = useRef<SVGGElement>(null);
  const speedNeedle = useRef<SVGGElement>(null);
  const redZone = useRef<SVGPathElement>(null);
  const speedDigits = useRef<SVGTextElement>(null);
  const knob = useRef<SVGGElement>(null);
  const gearText = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let rpm = 0;
    let speed = 0;
    let gear = '';
    let redline = -1;
    let shifting = false;
    const tick = () => {
      rpm += (telemetry.rpm - rpm) * 0.3;
      speed += (telemetry.speedKmh - speed) * 0.3;
      // A touch of needle shake at high revs, like an old gauge.
      const wobble = rpm > 1000 ? Math.sin(performance.now() / 23) * 0.6 : 0;
      tachNeedle.current?.setAttribute('transform', `rotate(${angleFor(rpm / 1000, 8) + wobble} 100 100)`);
      speedNeedle.current?.setAttribute('transform', `rotate(${angleFor(speed, 120)} 100 100)`);
      if (speedDigits.current) speedDigits.current.textContent = String(Math.round(speed)).padStart(3, '0');
      if (telemetry.redline !== redline && redZone.current) {
        redline = telemetry.redline;
        redZone.current.setAttribute('d', arcPath(80, angleFor(redline / 1000, 8), angleFor(8, 8)));
      }
      if (telemetry.gear !== gear) {
        gear = telemetry.gear;
        const [x, y] = SLOTS[gear] ?? SLOTS.N;
        if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
        if (gearText.current) {
          gearText.current.textContent = gear;
          gearText.current.dataset.gear = gear;
        }
      }
      if (telemetry.shifting !== shifting && gearText.current) {
        shifting = telemetry.shifting;
        gearText.current.classList.toggle('shifting', shifting);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="dashboard">
      <Dial max={8} major={1} minor={0.5} label="RPM ×1000" needleRef={tachNeedle} redRef={redZone} />

      <div className="shifter">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <radialGradient id="knobGrad" cx="0.35" cy="0.3" r="0.8">
              <stop offset="0" stopColor="#6b717c" />
              <stop offset="0.6" stopColor="#1d2026" />
              <stop offset="1" stopColor="#0b0c0f" />
            </radialGradient>
          </defs>
          <rect x="4" y="4" width="112" height="112" rx="18" className="shifter-plate" />
          <path d="M30 30 V90 M60 30 V90 M90 30 V90 M30 60 H90" className="shifter-gate" />
          {(['1', '2', '3', '4', '5', 'R'] as const).map((g) => {
            const [x, y] = SLOTS[g];
            return (
              <text key={g} x={x} y={y < 60 ? y - 14 : y + 18} className={`shifter-num ${g === 'R' ? 'rev' : ''}`}>
                {g}
              </text>
            );
          })}
          <g ref={knob} className="shifter-knob" style={{ transform: 'translate(60px, 60px)' }}>
            <circle r="11" fill="url(#knobGrad)" />
            <circle cx="-3.5" cy="-3.5" r="3" fill="rgba(255,255,255,0.35)" />
          </g>
        </svg>
        <div ref={gearText} className="gear-readout" data-gear="N">
          N
        </div>
      </div>

      <Dial max={120} major={20} minor={10} label="km/h" needleRef={speedNeedle}>
        <rect x="76" y="116" width="48" height="19" rx="3" className="odo" />
        <text ref={speedDigits} x="100" y="126" className="odo-digits">
          000
        </text>
      </Dial>
    </div>
  );
}
