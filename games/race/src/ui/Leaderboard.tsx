import { useCallback, useEffect, useState } from 'react';
import { getCar } from '../game/car/carData';
import { LEVELS, getLevel } from '../game/levels';
import { api, isOffline } from '../net/api';
import type { RaceBoard, RaceBoardRow } from '../net/types';
import { loadSave } from '../storage';
import { useAccount } from './Account';
import { ChevronIcon, TrophyIcon, UserIcon } from './icons';

type Load = { status: 'loading' } | { status: 'ready'; board: RaceBoard } | { status: 'failed'; offline: boolean };

function Row({ row, mine }: { row: RaceBoardRow; mine: boolean }) {
  return (
    <li className={`board-row ${mine ? 'mine' : ''}`}>
      <span className={`board-rank ${row.rank <= 3 ? `medal medal-${row.rank}` : ''}`}>{row.rank}</span>
      <span className="board-name">
        {row.username}
        {mine && <em> (you)</em>}
      </span>
      <span className="board-car">{getCar(row.carId).body.name}</span>
      <span className="board-distance">{row.distance.toLocaleString()} m</span>
    </li>
  );
}

export function Leaderboard({ onBack, onAccount }: { onBack: () => void; onAccount: () => void }) {
  const { account } = useAccount();
  const [levelId, setLevelId] = useState(() => loadSave().level);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const level = getLevel(levelId);

  const fetchBoard = useCallback(() => {
    let live = true;
    setLoad({ status: 'loading' });
    api.leaderboard(levelId).then(
      (board) => live && setLoad({ status: 'ready', board }),
      (e) => live && setLoad({ status: 'failed', offline: isOffline(e) }),
    );
    return () => {
      live = false;
    };
  }, [levelId]);

  // Refetch when the level changes or someone signs in (to show their own row).
  useEffect(fetchBoard, [fetchBoard, account?.user.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const board = load.status === 'ready' ? load.board : null;
  const me = board?.me ?? null;
  const meListed = !!me && !!board?.rows.some((r) => r.userId === me.userId);

  return (
    <div className="overlay overlay-garage">
      <div className="garage leaderboard">
        <header className="garage-head">
          <button className="btn btn-ghost btn-back" onClick={onBack}>
            <ChevronIcon dir="left" /> Back
          </button>
          <h2>
            <TrophyIcon /> Leaderboard
          </h2>
          <span />
        </header>

        <div className="board-levels" role="tablist" aria-label="Level">
          {LEVELS.map((l) => (
            <button key={l.id} role="tab" aria-selected={l.id === levelId} className={`btn btn-small ${l.id === levelId ? 'on' : ''}`} onClick={() => setLevelId(l.id)}>
              {l.name}
            </button>
          ))}
        </div>

        <div className="board-body">
          <p className="board-caption">
            Furthest distance in <strong>{level.name}</strong> · {level.place}. Runs driven while signed in count.
          </p>
          {load.status === 'loading' && <p className="board-note">Loading…</p>}
          {load.status === 'failed' && (
            <div className="board-note">
              <p>{load.offline ? 'Leaderboards need a connection to the game server.' : "Couldn't load the leaderboard."}</p>
              <button className="btn btn-small" onClick={fetchBoard}>
                Try again
              </button>
            </div>
          )}
          {board && board.rows.length === 0 && <p className="board-note">No runs here yet. Be the first on the board!</p>}
          {board && board.rows.length > 0 && (
            <ol className="board-list">
              {board.rows.map((r) => (
                <Row key={r.userId} row={r} mine={r.userId === me?.userId} />
              ))}
              {me && !meListed && (
                <>
                  <li className="board-gap" aria-hidden="true">
                    ⋯
                  </li>
                  <Row row={me} mine />
                </>
              )}
            </ol>
          )}
        </div>

        <footer className="board-foot">
          {account ? (
            !me && board && <p className="hint">Finish a run in {level.name} to get on this board.</p>
          ) : (
            <>
              <p className="hint">Sign in to put your best runs on the leaderboards.</p>
              <button className="btn btn-small btn-primary" onClick={onAccount}>
                <UserIcon size={18} /> Sign in
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
