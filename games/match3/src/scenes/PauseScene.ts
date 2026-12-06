import Phaser from 'phaser';
import { sfx } from '../audio/sfx';
import { GAME_W, textStyle } from '../config';
import { t } from '../i18n';
import { persist, save } from '../state/save';
import { layout } from '../ui/layout';
import { Button, panel } from '../ui/ui';
import type { GameData } from './GameScene';

/** Overlay shown while the level is paused. */
export class PauseScene extends Phaser.Scene {
  constructor() {
    super('Pause');
  }

  create(data: GameData): void {
    this.add.rectangle(GAME_W / 2, layout.H / 2, GAME_W, layout.H, 0x020713, 0.72).setInteractive();
    const W = 760;
    const H = 860;
    const top = layout.H / 2 - H / 2;
    panel(this, GAME_W / 2 - W / 2, top, W, H, { radius: 48, alpha: 1 });
    this.add.text(GAME_W / 2, top + 100, t('PAUSED'), textStyle(96, '#ffcf3a')).setOrigin(0.5);
    this.add.text(GAME_W / 2, top + 180, t('Take a breather: the match waits for you'), textStyle(36, '#9fc3ff', { strokeThickness: 0, shadow: false })).setOrigin(0.5);

    new Button(this, GAME_W / 2, top + 320, {
      texture: 'btn-green',
      label: t('RESUME'),
      fontSize: 60,
      onClick: () => {
        this.scene.stop();
        this.scene.resume('Game');
      },
    });
    new Button(this, GAME_W / 2, top + 480, {
      texture: 'btn-blue',
      label: t('RESTART'),
      fontSize: 60,
      onClick: () => {
        this.scene.stop('Game');
        this.scene.start('Game', data);
      },
    });
    new Button(this, GAME_W / 2, top + 640, {
      texture: 'btn-navy',
      label: t('LEVEL MAP'),
      fontSize: 60,
      onClick: () => {
        this.scene.stop('Game');
        this.scene.start('Map');
      },
    });
    const sound = new Button(this, GAME_W / 2, top + H - 70, {
      texture: 'rbtn',
      icon: save.muted ? 'ic-mute' : 'ic-sound',
      iconScale: 0.8,
      onClick: () => {
        save.muted = !save.muted;
        sfx.muted = save.muted;
        persist();
        sound.icon?.setTexture(save.muted ? 'ic-mute' : 'ic-sound');
      },
    });
  }
}
