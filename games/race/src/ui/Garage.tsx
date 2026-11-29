import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { sound, type Sfx } from '../game/audio/sound';
import { CARS, getCar } from '../game/car/carData';
import { MAX_LEVEL, STATS, UPGRADES, applyUpgrades, statBars, upgradeCost, type UpgradeId } from '../game/car/upgrades';
import { buyCar, buyUpgrade, selectCar } from '../progress';
import { levelsFor, loadSave, type SaveData } from '../storage';
import { CarPreview } from './CarPreview';
import {
  CheckIcon,
  ChevronIcon,
  CoinIcon,
  EngineIcon,
  FuelIcon,
  GarageIcon,
  LockIcon,
  PlayIcon,
  ShieldIcon,
  SpringIcon,
  TireIcon,
} from './icons';

const UPGRADE_ICONS: Record<UpgradeId, ReactNode> = {
  engine: <EngineIcon />,
  tires: <TireIcon />,
  suspension: <SpringIcon />,
  fuel: <FuelIcon />,
  body: <ShieldIcon />,
};

const pct = (v: number) => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;

export function Garage({ onBack, onDrive }: { onBack: () => void; onDrive: () => void }) {
  const [save, setSave] = useState(loadSave);
  const [index, setIndex] = useState(() => Math.max(0, CARS.findIndex((c) => c.cls.id === save.selected)));
  const [flash, setFlash] = useState<UpgradeId | null>(null);
  const [walletKey, setWalletKey] = useState(0);

  const { cls, body } = CARS[index];
  const owned = save.owned.includes(cls.id);
  const isSelected = save.selected === cls.id;
  const levels = levelsFor(save, cls.id);
  const now = statBars(applyUpgrades(cls, levels));
  const base = statBars(cls);
  const driveCar = owned ? CARS[index] : getCar(save.selected);

  const go = useCallback((dir: number) => setIndex((i) => (i + dir + CARS.length) % CARS.length), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onBack]);

  const apply = (next: SaveData | null, sfx: Sfx): boolean => {
    if (!next) {
      sound.play('denied');
      return false;
    }
    setSave(next);
    setWalletKey((k) => k + 1);
    sound.play(sfx);
    return true;
  };

  const onBuy = () => apply(buyCar(cls.id), 'buy');
  const onSelect = () => {
    const next = selectCar(cls.id);
    if (next) setSave(next);
  };
  const onUpgrade = (id: UpgradeId) => {
    if (!apply(buyUpgrade(cls.id, id), 'upgrade')) return;
    setFlash(id);
    window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 600);
  };
  const onDriveClick = () => {
    if (owned && !isSelected) selectCar(cls.id);
    onDrive();
  };

  return (
    <div className="overlay overlay-garage">
      <div className="garage">
        <header className="garage-head">
          <button className="btn btn-ghost btn-back" onClick={onBack}>
            <ChevronIcon dir="left" /> Back
          </button>
          <h2>
            <GarageIcon /> Garage
          </h2>
          <div key={walletKey} className="wallet">
            <CoinIcon /> {save.bank.toLocaleString()}
          </div>
        </header>

        <div className="garage-body">
          <section className="showroom">
            <div className="stage">
              <CarPreview key={body.id} body={body} locked={!owned} />
              <button className="stage-nav prev" onClick={() => go(-1)} aria-label="Previous car">
                <ChevronIcon dir="left" />
              </button>
              <button className="stage-nav next" onClick={() => go(1)} aria-label="Next car">
                <ChevronIcon dir="right" />
              </button>
              {!owned && (
                <div className="stage-tag tag-locked">
                  <LockIcon /> Locked
                </div>
              )}
              {isSelected && (
                <div className="stage-tag tag-mine">
                  <CheckIcon /> Your car
                </div>
              )}
            </div>

            <div className="car-title">
              <span className="car-name">{body.name}</span>
              <span className="car-class">{cls.name}</span>
            </div>
            <div className="dots">
              {CARS.map((c, i) => (
                <button key={c.cls.id} className={i === index ? 'on' : ''} onClick={() => setIndex(i)} aria-label={c.body.name} />
              ))}
            </div>

            <div className="stats">
              {STATS.map((s) => (
                <Fragment key={s.id}>
                  <span className="stat-name">{s.name}</span>
                  <div className="stat-bar">
                    <div className="stat-boost" style={{ width: pct(now[s.id]) }} />
                    <div className="stat-base" style={{ width: pct(base[s.id]) }} />
                  </div>
                </Fragment>
              ))}
            </div>

            <div className="showroom-action">
              {!owned && (
                <>
                  <button className="btn btn-buy" onClick={onBuy} disabled={save.bank < cls.price}>
                    Buy for <CoinIcon size={18} /> {cls.price.toLocaleString()}
                  </button>
                  {save.bank < cls.price && (
                    <span className="need">Collect {(cls.price - save.bank).toLocaleString()} more coins</span>
                  )}
                </>
              )}
              {owned && !isSelected && (
                <button className="btn" onClick={onSelect}>
                  <CheckIcon /> Use this car
                </button>
              )}
            </div>
          </section>

          <section className="upgrades">
            <h3>
              Upgrades <span className="muted">· {body.name}</span>
            </h3>
            {UPGRADES.map((u) => {
              const level = levels[u.id];
              const maxed = level >= MAX_LEVEL;
              const cost = upgradeCost(cls, level);
              const short = save.bank < cost;
              return (
                <div key={u.id} className={`upgrade ${flash === u.id ? 'flash' : ''} ${owned ? '' : 'disabled'}`}>
                  <span className={`upgrade-icon icon-${u.id}`}>{UPGRADE_ICONS[u.id]}</span>
                  <div className="upgrade-info">
                    <div className="upgrade-name">{u.name}</div>
                    <div className="upgrade-desc">{u.desc}</div>
                    <div className="pips">
                      {Array.from({ length: MAX_LEVEL }, (_, i) => (
                        <span key={i} className={i < level ? 'pip on' : 'pip'} />
                      ))}
                    </div>
                  </div>
                  <button
                    className={`btn btn-upgrade ${maxed ? 'maxed' : ''} ${short && !maxed ? 'short' : ''}`}
                    disabled={!owned || maxed || short}
                    onClick={() => onUpgrade(u.id)}
                    aria-label={maxed ? `${u.name} fully upgraded` : `Upgrade ${u.name} for ${cost} coins`}
                  >
                    {maxed ? (
                      'MAX'
                    ) : (
                      <>
                        <CoinIcon size={16} /> {cost.toLocaleString()}
                      </>
                    )}
                  </button>
                </div>
              );
            })}
            {!owned && (
              <p className="locked-note">
                <LockIcon /> Buy the {body.name} to upgrade it.
              </p>
            )}
          </section>
        </div>

        <footer className="garage-foot">
          <span className="foot-hint">
            <kbd>←</kbd> <kbd>→</kbd> switch cars · upgrades stay with each car
          </span>
          <button className="btn btn-primary btn-drive" onClick={onDriveClick}>
            <PlayIcon /> Drive the {driveCar.body.name}
          </button>
        </footer>
      </div>
    </div>
  );
}
