import { useEffect, useState } from 'react';
import { sound } from '../game/audio/sound';
import { LEVELS, getLevel, starsFor } from '../game/levels';
import { selectLevel, unlockLevel } from '../progress';
import { loadSave } from '../storage';
import { CheckIcon, ChevronIcon, CoinIcon, LockIcon, MapIcon, PlayIcon, StarIcon } from './icons';
import { LevelPreview } from './LevelPreview';

const DIFFICULTY = ['', 'Easy', 'Medium', 'Hard'];

export function Levels({ onBack, onDrive }: { onBack: () => void; onDrive: () => void }) {
  const [save, setSave] = useState(loadSave);
  const [walletKey, setWalletKey] = useState(0);
  const current = getLevel(save.level);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const pick = (id: string) => {
    const next = selectLevel(id);
    if (next) setSave(next);
  };

  const unlock = (id: string) => {
    const next = unlockLevel(id);
    if (!next) {
      sound.play('denied');
      return;
    }
    setSave(next);
    setWalletKey((k) => k + 1);
    sound.play('buy');
  };

  return (
    <div className="overlay overlay-garage">
      <div className="garage levels">
        <header className="garage-head">
          <button className="btn btn-ghost btn-back" onClick={onBack}>
            <ChevronIcon dir="left" /> Back
          </button>
          <h2>
            <MapIcon /> Levels
          </h2>
          <div key={walletKey} className="wallet">
            <CoinIcon /> {save.bank.toLocaleString()}
          </div>
        </header>

        <div className="level-grid">
          {LEVELS.map((level) => {
            const unlocked = save.levels.includes(level.id);
            const best = save.levelBest[level.id] ?? 0;
            const stars = starsFor(level, best);
            const selected = save.level === level.id;
            return (
              <div
                key={level.id}
                className={`level-card ${selected ? 'selected' : ''} ${unlocked ? '' : 'locked'}`}
                onClick={() => unlocked && pick(level.id)}
                role="button"
                tabIndex={unlocked ? 0 : -1}
                onKeyDown={(e) => {
                  if (unlocked && (e.key === 'Enter' || e.key === ' ')) pick(level.id);
                }}
                aria-label={`${level.name}, ${level.place}${unlocked ? '' : ', locked'}`}
              >
                <div className="level-thumb">
                  <LevelPreview theme={level.theme} />
                  {!unlocked && (
                    <span className="thumb-lock">
                      <LockIcon size={22} />
                    </span>
                  )}
                  {selected && (
                    <span className="stage-tag tag-mine">
                      <CheckIcon /> Selected
                    </span>
                  )}
                  <span className={`level-diff diff-${level.difficulty}`}>{DIFFICULTY[level.difficulty]}</span>
                </div>
                <div className="level-body">
                  <div className="level-name">{level.name}</div>
                  <div className="level-place">
                    {level.place} · <span className="level-feature">{level.feature}</span>
                  </div>
                  {unlocked ? (
                    <div className="level-progress">
                      <span className="stars">
                        {[0, 1, 2].map((i) => (
                          <StarIcon key={i} filled={i < stars} />
                        ))}
                      </span>
                      <span className="muted">{best > 0 ? `Best ${best.toLocaleString()} m` : 'Not driven yet'}</span>
                    </div>
                  ) : (
                    <button
                      className="btn btn-buy btn-small"
                      disabled={save.bank < level.price}
                      onClick={(e) => {
                        e.stopPropagation();
                        unlock(level.id);
                      }}
                    >
                      Unlock <CoinIcon size={16} /> {level.price.toLocaleString()}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <footer className="garage-foot">
          <span className="foot-hint">Earn stars by reaching each level's goal distances.</span>
          <button className="btn btn-primary btn-drive" onClick={onDrive}>
            <PlayIcon /> Drive in {current.name}
          </button>
        </footer>
      </div>
    </div>
  );
}
