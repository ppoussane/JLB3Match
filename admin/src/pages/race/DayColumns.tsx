import { type CSSProperties, type KeyboardEvent, useState } from 'react';
import type { AdminRaceOverview } from '@server/admin-api';
import { count, num } from '../../lib/format';

type Day = AdminRaceOverview['days'][number];

/** A day in Iran ("2026-12-23") as people read it. */
const dayText = (day: string, long = false): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'short', ...(long ? { weekday: 'long' } : {}) });

/** The step between the axis's three lines, so the highest column fits under the top one: 1, 2, 5, 10, 20, 25, 50... */
export function axisStep(most: number): number {
  for (let ten = 1; ; ten *= 10) for (const s of [1, 2, 2.5, 5]) if (Number.isInteger(s * ten) && s * ten * 2 >= most) return s * ten;
}

/** Plays each day, one column a day: the numbers under the pointer (or with the arrow keys), and all of them in a table. */
export function DayColumns({ days }: { days: Day[] }) {
  const [at, setAt] = useState<number | null>(null);
  const step = axisStep(Math.max(...days.map((d) => d.plays)));
  const total = days.reduce((n, d) => n + d.plays, 0);
  const onKey = (e: KeyboardEvent): void => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    setAt((i) => Math.min(days.length - 1, Math.max(0, i === null ? days.length - 1 : i + by)));
  };
  const day = at === null ? null : days[at];
  return (
    <>
      <div className="chart">
        <div className="chart-axis" aria-hidden>
          {[2, 1, 0].map((i) => (
            <span key={i}>{num(step * i)}</span>
          ))}
        </div>
        <div
          className="chart-plot"
          role="img"
          aria-label={`${count(total, 'play')} in the last ${days.length} days${day ? `. ${dayText(day.day, true)}: ${count(day.plays, 'play')} by ${count(day.players, 'player')}` : ''}`}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setAt(null)}
          onPointerLeave={() => setAt(null)}
        >
          {days.map((d, i) => (
            <div key={d.day} className={`chart-day${i === at ? ' on' : ''}`} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
              {d.plays > 0 && <i style={{ height: `${(d.plays / (step * 2)) * 100}%` }} />}
            </div>
          ))}
          {day && at !== null && (
            <div className="chart-tip" style={{ '--x': `${((at + 0.5) / days.length) * 100}%`, '--y': `${(day.plays / (step * 2)) * 100}%` } as CSSProperties}>
              <strong>{count(day.plays, 'play')}</strong>
              <span>{count(day.players, 'player')}</span>
              <span>{dayText(day.day, true)}</span>
            </div>
          )}
        </div>
        <div className="chart-days" aria-hidden>
          {days.map((d, i) => (
            <span key={d.day}>{(days.length - 1 - i) % 7 === 0 ? (i === days.length - 1 ? 'Today' : dayText(d.day)) : ''}</span>
          ))}
        </div>
      </div>
      <details className="chart-table">
        <summary>The same as a table</summary>
        <div className="table-wrap">
          <table className="table compact">
            <thead>
              <tr>
                <th>Day (Iran time)</th>
                <th className="num">Plays</th>
                <th className="num">Players</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <td className="nowrap">{dayText(d.day, true)}</td>
                  <td className="num">{num(d.plays)}</td>
                  <td className="num">{num(d.players)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
