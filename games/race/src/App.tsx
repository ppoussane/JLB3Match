import { useCallback, useEffect, useRef, useState } from 'react';
import { bus, type RunResult } from './bus';
import { sound } from './game/audio/sound';
import { PhaserView } from './game/PhaserView';
import { onProgressReload } from './net/sync';
import { loadSave, writeSave } from './storage';
import { AccountScreen } from './ui/Account';
import { Garage } from './ui/Garage';
import { Hud } from './ui/Hud';
import { Leaderboard } from './ui/Leaderboard';
import { Levels } from './ui/Levels';
import { KeyHint, Pedals } from './ui/Pedals';
import { GameOver, PauseMenu, RotateHint, TitleScreen } from './ui/Screens';

type Screen = 'title' | 'playing' | 'paused' | 'over' | 'garage' | 'levels' | 'account' | 'leaderboard';

/** Menus shown over the game's start line (the scene waits behind them, ready to go). */
const AT_START: readonly Screen[] = ['title', 'account', 'leaderboard'];

export function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const [result, setResult] = useState<RunResult | null>(null);
  const [save, setSave] = useState(loadSave);
  const [muted, setMuted] = useState(save.muted);
  // Where the account and leaderboard screens go back to.
  const [accountBack, setAccountBack] = useState<Screen>('title');
  const [boardBack, setBoardBack] = useState<Screen>('title');
  // Remounts the menus when progress changes from outside (sign in or out, another device).
  const [progressKey, setProgressKey] = useState(0);
  const screenRef = useRef(screen);
  screenRef.current = screen;

  useEffect(() => sound.setMuted(muted), [muted]);

  useEffect(
    () =>
      bus.on('game:over', (r) => {
        setResult(r);
        setSave(loadSave());
        setScreen('over');
      }),
    [],
  );

  useEffect(
    () =>
      onProgressReload(() => {
        setSave(loadSave());
        setProgressKey((k) => k + 1);
        // The car and level behind the menu may have changed: set the start line up again.
        if (AT_START.includes(screenRef.current)) bus.emit('ui:title');
      }),
    [],
  );

  const start = useCallback(() => {
    sound.unlock();
    bus.emit('ui:start');
    setScreen('playing');
  }, []);

  const pause = useCallback(() => {
    bus.emit('ui:pause');
    sound.pause();
    setScreen('paused');
  }, []);

  const resume = useCallback(() => {
    sound.resume();
    bus.emit('ui:resume');
    setScreen('playing');
  }, []);

  const restart = useCallback(() => {
    sound.unlock();
    sound.resume();
    bus.emit('ui:restart');
    setResult(null);
    setScreen('playing');
  }, []);

  const toTitle = useCallback(() => {
    sound.resume();
    bus.emit('ui:title'); // restarts the scene, so it shows the car picked in the garage
    setResult(null);
    setSave(loadSave());
    setScreen('title');
  }, []);

  const openGarage = useCallback(() => {
    sound.unlock();
    setScreen('garage');
  }, []);

  const openLevels = useCallback(() => {
    sound.unlock();
    setScreen('levels');
  }, []);

  const openAccount = useCallback((from: Screen) => {
    sound.unlock();
    setAccountBack(from);
    setScreen('account');
  }, []);

  const openLeaderboard = useCallback((from: Screen) => {
    sound.unlock();
    setBoardBack(from);
    setScreen('leaderboard');
  }, []);

  const back = useCallback(
    (to: Screen) => {
      if (to === 'title') return toTitle();
      setSave(loadSave());
      setScreen(to);
    },
    [toTitle],
  );

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      writeSave({ muted: !m });
      return !m;
    });
  }, []);

  // Keyboard shortcuts for the menus. Driving keys are read by the game itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (screen === 'playing') pause();
        else if (screen === 'paused') resume();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, pause, resume]);

  // Pause automatically when the tab or app goes to the background.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && screen === 'playing') pause();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [screen, pause]);

  return (
    <div className="app">
      <PhaserView />
      {(screen === 'playing' || screen === 'paused') && <Hud onPause={pause} showPause={screen === 'playing'} />}
      {screen === 'playing' && (
        <>
          <Pedals />
          <KeyHint />
        </>
      )}
      {screen === 'title' && (
        <TitleScreen
          key={progressKey}
          save={save}
          muted={muted}
          onStart={start}
          onGarage={openGarage}
          onLevels={openLevels}
          onLeaderboard={() => openLeaderboard('title')}
          onAccount={() => openAccount('title')}
          onMute={toggleMute}
        />
      )}
      {screen === 'paused' && (
        <PauseMenu muted={muted} onResume={resume} onRestart={restart} onTitle={toTitle} onMute={toggleMute} />
      )}
      {screen === 'over' && result && (
        <GameOver result={result} onRetry={restart} onGarage={openGarage} onTitle={toTitle} onAccount={() => openAccount('over')} />
      )}
      {screen === 'garage' && <Garage key={progressKey} onBack={toTitle} onDrive={restart} />}
      {screen === 'levels' && <Levels key={progressKey} onBack={toTitle} onDrive={restart} />}
      {screen === 'account' && <AccountScreen onBack={() => back(accountBack)} onLeaderboard={() => openLeaderboard('account')} />}
      {screen === 'leaderboard' && <Leaderboard onBack={() => back(boardBack)} onAccount={() => openAccount('leaderboard')} />}
      <RotateHint />
    </div>
  );
}
