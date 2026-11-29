import { useEffect, useState, type ReactNode } from 'react';
import { bus, type RunRank, type RunResult } from '../bus';
import { GAME_TITLE } from '../config';
import { getCar } from '../game/car/carData';
import { getLevel } from '../game/levels';
import { lastRunRank } from '../net/runs';
import type { SaveData } from '../storage';
import { SYNC_TEXT, useAccount } from './Account';
import {
  CarIcon,
  CoinIcon,
  FlagIcon,
  FuelIcon,
  GarageIcon,
  HomeIcon,
  MapIcon,
  PlayIcon,
  RestartIcon,
  SoundIcon,
  StarIcon,
  TrophyIcon,
  UserIcon,
  WrenchIcon,
} from './icons';

/** Top-left on the title screen: who is signed in (and whether their progress is saved), or a way to sign in. */
function AccountButton({ onClick }: { onClick: () => void }) {
  const { account, sync } = useAccount();
  return (
    <button className={`pill-btn account-pill ${account ? `sync-${sync}` : ''}`} onClick={onClick} title={SYNC_TEXT[sync]}>
      <UserIcon size={18} />
      <span>{account ? account.user.username : 'Sign in'}</span>
      {account && <i className="sync-dot" aria-label={SYNC_TEXT[sync]} />}
    </button>
  );
}

export function TitleScreen({
  save,
  muted,
  onStart,
  onGarage,
  onLevels,
  onLeaderboard,
  onAccount,
  onMute,
}: {
  save: SaveData;
  muted: boolean;
  onStart: () => void;
  onGarage: () => void;
  onLevels: () => void;
  onLeaderboard: () => void;
  onAccount: () => void;
  onMute: () => void;
}) {
  const [first, ...rest] = GAME_TITLE.split(' ');
  const car = getCar(save.selected);
  const level = getLevel(save.level);
  const best = save.levelBest[level.id] ?? 0;
  return (
    <div className="overlay overlay-title">
      <div className="title-card">
        <div className="logo">
          <span className="logo-a">{first}</span>
          {rest.length > 0 && <span className="logo-b">{rest.join(' ')}</span>}
        </div>
        <p className="tagline">
          {level.name} · {level.place}
        </p>

        <div className="stat-row">
          <div className="stat">
            <span className="stat-label">
              <FlagIcon /> Best here
            </span>
            <span className="stat-value">{best.toLocaleString()} m</span>
          </div>
          <div className="stat">
            <span className="stat-label">
              <CoinIcon size={16} /> Coins
            </span>
            <span className="stat-value">{save.bank.toLocaleString()}</span>
          </div>
        </div>

        <div className="chip-row">
          <span className="car-chip">
            <MapIcon size={16} /> {level.name}
          </span>
          <span className="car-chip">
            <CarIcon /> {car.body.name}
          </span>
        </div>

        <button className="btn btn-primary btn-big" onClick={onStart} autoFocus>
          <PlayIcon /> Start driving
        </button>
        <div className="btn-row btn-row-even">
          <button className="btn" onClick={onGarage}>
            <GarageIcon /> Garage
          </button>
          <button className="btn" onClick={onLevels}>
            <MapIcon /> Levels
          </button>
        </div>
        <p className="hint hint-desktop">
          <kbd>→</kbd> gas · <kbd>←</kbd> brake · keys also tilt the car in the air
        </p>
        <p className="hint hint-touch">Right pedal: gas · Left pedal: brake</p>
      </div>
      {/* Top left, clear of the title card: account, leaderboard, sound. */}
      <div className="title-corner">
        <AccountButton onClick={onAccount} />
        <button className="pill-btn" onClick={onLeaderboard} aria-label="Leaderboard">
          <TrophyIcon size={20} />
          <span className="pill-label">Leaderboard</span>
        </button>
        <button className="icon-btn" onClick={onMute} aria-label={muted ? 'Unmute' : 'Mute'}>
          <SoundIcon muted={muted} />
        </button>
      </div>
    </div>
  );
}

/** The server's place for this run, when it comes (signed-in players). */
function useRunRank(levelId: string): RunRank | null {
  const [rank, setRank] = useState<RunRank | null>(() => {
    const last = lastRunRank();
    return last?.levelId === levelId ? last : null;
  });
  useEffect(() => bus.on('net:runresult', (r) => r.levelId === levelId && setRank(r)), [levelId]);
  return rank;
}

export function PauseMenu({
  muted,
  onResume,
  onRestart,
  onTitle,
  onMute,
}: {
  muted: boolean;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onMute: () => void;
}) {
  return (
    <div className="overlay overlay-dim">
      <div className="card">
        <h2>Paused</h2>
        <button className="btn btn-primary" onClick={onResume} autoFocus>
          <PlayIcon /> Resume
        </button>
        <button className="btn" onClick={onRestart}>
          <RestartIcon /> Restart
        </button>
        <button className="btn" onClick={onMute}>
          <SoundIcon muted={muted} /> Sound {muted ? 'off' : 'on'}
        </button>
        <button className="btn btn-ghost" onClick={onTitle}>
          <HomeIcon /> Main menu
        </button>
      </div>
    </div>
  );
}

const REASONS: Record<RunResult['reason'], { title: string; icon: ReactNode }> = {
  fuel: { title: 'Out of fuel', icon: <FuelIcon size={30} /> },
  wreck: { title: 'Wrecked!', icon: <WrenchIcon size={30} /> },
  flip: { title: 'Flipped over', icon: <RestartIcon size={30} /> },
};

export function GameOver({
  result,
  onRetry,
  onGarage,
  onTitle,
  onAccount,
}: {
  result: RunResult;
  onRetry: () => void;
  onGarage: () => void;
  onTitle: () => void;
  onAccount: () => void;
}) {
  const reason = REASONS[result.reason];
  const { account } = useAccount();
  const ranked = useRunRank(result.levelId);
  return (
    <div className="overlay overlay-dim">
      <div className="card card-result">
        <div className={`reason reason-${result.reason}`}>
          {reason.icon}
          <span>{reason.title}</span>
        </div>

        <div className="result-distance">
          {result.distance.toLocaleString()}
          <span className="unit">m</span>
        </div>
        <div className="result-stars" title={`Goals: ${result.goals.map((g) => `${g} m`).join(', ')}`}>
          {result.goals.map((g, i) => (
            <span key={g} className="result-star">
              <StarIcon size={30} filled={i < result.stars} />
              <small>{g.toLocaleString()} m</small>
            </span>
          ))}
        </div>
        {result.newBest ? (
          <div className="ribbon">New best in {result.level}!</div>
        ) : (
          <div className="sub">
            Best in {result.level}: {result.best.toLocaleString()} m
          </div>
        )}
        {ranked?.newBest && ranked.rank !== null && (
          <div className="rank-line">
            <TrophyIcon size={20} /> #{ranked.rank.toLocaleString()} on the {result.level} leaderboard
          </div>
        )}
        {!account && result.newBest && result.distance > 0 && (
          <button className="btn btn-ghost btn-small rank-cta" onClick={onAccount}>
            <UserIcon size={16} /> Sign in to put your runs on the leaderboard
          </button>
        )}

        <div className="tally">
          <div className="tally-row">
            <span>Coins collected</span>
            <span className="tally-value">
              <CoinIcon size={18} /> {result.coins.toLocaleString()}
            </span>
          </div>
          <div className="tally-row">
            <span>
              Stunt bonus
              {result.flips > 0 && <em> · {result.flips} flip{result.flips > 1 ? 's' : ''}</em>}
              {result.bestAir > 0 && <em> · {result.bestAir}s air</em>}
            </span>
            <span className="tally-value">
              <CoinIcon size={18} /> {result.bonus.toLocaleString()}
            </span>
          </div>
          <div className="tally-row tally-total">
            <span>Total coins</span>
            <span className="tally-value">
              <CoinIcon size={18} /> {result.bank.toLocaleString()}
            </span>
          </div>
        </div>
        <p className="sub teaser">Spend your coins in the garage on upgrades and new cars.</p>

        <button className="btn btn-primary" onClick={onRetry} autoFocus>
          <RestartIcon /> Drive again
        </button>
        <div className="btn-row btn-row-even">
          <button className="btn" onClick={onGarage}>
            <GarageIcon /> Garage
          </button>
          <button className="btn btn-ghost" onClick={onTitle}>
            <HomeIcon /> Menu
          </button>
        </div>
      </div>
    </div>
  );
}

export function RotateHint() {
  return (
    <div className="rotate-hint">
      <div className="rotate-phone" />
      <p>Turn your phone sideways to play</p>
    </div>
  );
}
