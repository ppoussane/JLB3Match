import '@fontsource/lilita-one';
import '@fontsource/fredoka/400.css';
import '@fontsource/fredoka/600.css';
import Phaser from 'phaser';
import { lang, t } from './i18n';
import { loadPersianFonts } from './i18n/fonts';
import { setUpPersianText } from './i18n/phaser';
import { AccountScene } from './scenes/AccountScene';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { LeaderboardScene } from './scenes/LeaderboardScene';
import { MapScene } from './scenes/MapScene';
import { PauseScene } from './scenes/PauseScene';
import { SeasonsScene } from './scenes/SeasonsScene';
import { ShopScene } from './scenes/ShopScene';
import { SquadScene } from './scenes/SquadScene';
import { TeamScene } from './scenes/TeamScene';
import { TitleScene } from './scenes/TitleScene';
import { layout, measureLayout } from './ui/layout';

async function start(): Promise<void> {
  // Text and canvas-drawn art use these fonts, so wait for them before drawing anything.
  document.documentElement.lang = lang;
  document.title = t('Tarkib');
  setUpPersianText();
  try {
    await Promise.all([
      document.fonts.load('64px "Lilita One"'),
      document.fonts.load('600 32px "Fredoka"'),
      document.fonts.load('400 32px "Fredoka"'),
      loadPersianFonts(),
    ]);
  } catch {
    // fall back to system fonts
  }
  measureLayout();
  const game = new Phaser.Game({
    // WebGL where available; Canvas fallback for devices (or embedded browsers) without it.
    type: Phaser.AUTO,
    parent: 'game',
    width: layout.W,
    height: layout.H,
    backgroundColor: '#07142b',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    input: { activePointers: 2 },
    scene: [BootScene, TitleScene, TeamScene, AccountScene, MapScene, SeasonsScene, ShopScene, SquadScene, GameScene, PauseScene, LeaderboardScene],
  });
  // Debug hook for testing in the browser console (dev server only).
  if (import.meta.env.DEV) (window as unknown as { __phaser?: Phaser.Game }).__phaser = game;
}

void start();

// The installed game (Android "Install app", or the Play Store wrapper) can start offline. Production only:
// a service worker would get in the way of the dev server's live reload.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined));
}
