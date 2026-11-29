import { boardOf, countItems, isObstacleGoal } from '@game/content/board';
import type { Goal, LevelDef } from '@game/core/types';
import { PIECES } from '@game/data/pieces';
import { PieceIcon } from '../components/art';
import { Button, IconButton, NumberInput } from '../components/ui';
import { GOAL_LABELS, GOAL_TYPES, defaultGoal } from '../lib/level';

/** At most this many goals fit on the game's screen (checkLevel agrees). */
const MAX_GOALS = 4;

export function GoalsEditor({ level, onChange }: { level: LevelDef; onChange: (goals: Goal[]) => void }) {
  const goals = level.goals;
  const counts = countItems(boardOf(level));
  const set = (i: number, g: Goal): void => onChange(goals.map((x, j) => (j === i ? g : x)));

  return (
    <div className="goals">
      {goals.map((g, i) => (
        <div key={i} className="goal-row">
          <select value={g.type} onChange={(e) => set(i, defaultGoal(e.target.value as Goal['type'], level))} aria-label="Goal type">
            {GOAL_TYPES.map((t) => (
              <option key={t} value={t}>
                {GOAL_LABELS[t]}
              </option>
            ))}
          </select>
          {g.type === 'collect' && (
            <div className="piece-picker" role="radiogroup" aria-label="Player type">
              {PIECES.slice(0, Math.max(1, Math.min(level.colors, PIECES.length))).map((p, ci) => (
                <button key={ci} type="button" role="radio" aria-checked={g.color === ci} className={`piece-choice${g.color === ci ? ' active' : ''}`} title={`${p.name} (${p.shape})`} onClick={() => set(i, { ...g, color: ci })}>
                  <PieceIcon index={ci} size={24} />
                </button>
              ))}
            </div>
          )}
          {g.type === 'score' ? (
            <label className="inline-field">
              <span>Target</span>
              <NumberInput value={g.target} min={1} step={500} onChange={(n) => set(i, { ...g, target: Math.max(0, Math.round(n)) })} />
            </label>
          ) : (
            <label className="inline-field">
              <span>Count</span>
              <NumberInput value={g.count} min={1} onChange={(n) => set(i, { ...g, count: Math.max(0, Math.round(n)) } as Goal)} />
            </label>
          )}
          {isObstacleGoal(g) && (
            <Button small kind="ghost" onClick={() => set(i, { ...g, count: counts[g.type] })} disabled={counts[g.type] === 0} title="Set the count to every one placed on the board">
              All on the board ({counts[g.type]})
            </Button>
          )}
          <IconButton label="Remove goal" onClick={() => onChange(goals.filter((_, j) => j !== i))}>
            ✕
          </IconButton>
        </div>
      ))}
      <Button small onClick={() => onChange([...goals, defaultGoal(nextType(goals, counts), level)])} disabled={goals.length >= MAX_GOALS}>
        Add goal
      </Button>
      {goals.length >= MAX_GOALS && <span className="field-hint"> At most {MAX_GOALS} goals fit on the screen.</span>}
    </div>
  );
}

/** A goal type worth suggesting next: an obstacle on the board that has no goal yet, else collecting. */
function nextType(goals: Goal[], counts: Record<'ice' | 'frozen' | 'stone' | 'bus', number>): Goal['type'] {
  for (const t of ['bus', 'stone', 'frozen', 'ice'] as const) if (counts[t] > 0 && !goals.some((g) => g.type === t)) return t;
  return 'collect';
}
