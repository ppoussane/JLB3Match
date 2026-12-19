import Phaser from 'phaser';
import { type Lineup, crestKey, ensureLineupTextures, ensureStadiumTexture, ensureTeamTextures, tileKey } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import { isFa, setLang, t } from '../i18n';
import { contentOnline, homeStadium, teamById } from '../state/content';
import { lineupFor, save } from '../state/save';
import { syncLayout } from '../ui/layout';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

export class TitleScene extends Phaser.Scene {
  constructor() {
    super('Title');
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    const team = teamById(save.team);
    ensureTeamTextures(this, team);
    const lineup: Lineup = { team, players: lineupFor(team, 6) };
    ensureLineupTextures(this, lineup);
    this.add.image(0, 0, ensureStadiumTexture(this, homeStadium(team), team)).setOrigin(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.35);

    // floating players
    const rnd = new Phaser.Math.RandomDataGenerator(['title']);
    for (let i = 0; i < 12; i++) {
      const key = i % 7 === 6 ? 'golden' : i % 7 === 5 ? 'ball' : tileKey(lineup, i % lineup.players.length);
      // two columns down the sides, clear of the button and team name in the middle
      const left = i % 2 === 0;
      const x = left ? rnd.between(80, 250) : rnd.between(830, 1000);
      const y = Phaser.Math.Linear(820 + L.top, 1670 + L.bottom, Math.floor(i / 2) / 5) + rnd.between(-30, 30);
      const img = this.add.image(x, y, key).setScale(rnd.realInRange(0.8, 1.35)).setAlpha(0.9).setAngle(rnd.between(-20, 20));
      this.tweens.add({ targets: img, y: y - rnd.between(30, 70), angle: img.angle + rnd.between(-15, 15), duration: rnd.between(1600, 2600), yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    }

    const logo = this.add.text(GAME_W / 2, 470 + L.top, t('TARKIB'), textStyle(172, '#ffcf3a', { strokeThickness: 20 })).setOrigin(0.5);
    const grad = logo.context.createLinearGradient(0, 0, 0, logo.height);
    grad.addColorStop(0, '#fff7c2');
    grad.addColorStop(0.5, '#ffcf3a');
    grad.addColorStop(1, '#f08a00');
    logo.setFill(grad);
    this.tweens.add({ targets: logo, scale: 1.035, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    this.add.text(GAME_W / 2, 610 + L.top, t('FOOTBALL  MATCH-3'), textStyle(56, '#ffffff', { font: FONT_BODY, strokeThickness: 8 })).setOrigin(0.5);
    const ball = this.add.image(GAME_W / 2 + 380, 380 + L.top, 'ball').setScale(1.1);
    this.tweens.add({ targets: ball, y: 330 + L.top, angle: 360, duration: 900, yoyo: true, repeat: -1, ease: 'Quad.Out' });

    const play = new Button(this, GAME_W / 2, 1250 + L.mid, {
      texture: 'btn-green',
      label: t('PLAY'),
      fontSize: 80,
      onClick: () => goTo(this, save.team === null ? 'Team' : 'Map', { back: 'Map' }),
    });
    this.tweens.add({ targets: play, scale: 1.06, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

    if (save.team !== null) {
      this.add.image(GAME_W / 2 - 190, 1450 + L.mid, crestKey(team)).setScale(0.62);
      this.add.text(GAME_W / 2 - 110, 1425 + L.mid, team.name, textStyle(50)).setOrigin(0, 0.5);
      const change = this.add
        .text(GAME_W / 2 - 110, 1485 + L.mid, t('Change team ›'), textStyle(36, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0 }))
        .setOrigin(0, 0.5)
        .setInteractive({ useHandCursor: true });
      change.on('pointerup', () => goTo(this, 'Team', { back: 'Title' }));
    } else {
      this.add.text(GAME_W / 2, 1440 + L.mid, t('Pick your team to kick off'), textStyle(42, '#ffffff', { font: FONT_BODY })).setOrigin(0.5);
    }

    // Account: compete in the season tables.
    const who = save.account?.user.username;
    const account = this.add
      .text(
        GAME_W / 2,
        1600 + L.mid,
        who ? t('Signed in as {name} ›', { name: who }) : contentOnline ? t('Sign up to compete in the season ›') : t('Playing offline'),
        textStyle(38, who ? '#ffffff' : '#ffe066', { font: FONT_BODY, strokeThickness: 6 }),
      )
      .setOrigin(0.5);
    if (who || contentOnline) {
      account.setInteractive({ useHandCursor: true });
      account.on('pointerup', () => goTo(this, 'Account', { back: 'Title' }));
    }
    this.languageButton(84 + L.top);
    // The shop, top left, once there is a team to play for.
    if (save.team !== null) {
      const shop = new Button(this, 92, 84 + L.top, { texture: 'rbtn', icon: 'ic-shop', iconScale: 0.72, onClick: () => goTo(this, 'Shop', { back: 'Title' }) });
      this.add.text(shop.x, shop.y + 86, t('SHOP'), textStyle(28, '#ffe066', { strokeThickness: 5 })).setOrigin(0.5);
    }
    this.add
      .text(GAME_W / 2, L.H - 60 - L.safeBottom, t('Prototype · fictional clubs and players'), textStyle(28, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
      .setOrigin(0.5)
      .setAlpha(0.7);
  }

  /** Top right: switches between English and Persian, each named in itself. */
  private languageButton(y: number): void {
    const label = this.add.text(0, y, isFa ? 'English' : 'فارسی', textStyle(40, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5);
    const w = Math.round(label.width + 64);
    const h = 84;
    const x = GAME_W - 40 - w / 2;
    panel(this, x - w / 2, y - h / 2, w, h, { radius: h / 2 });
    label.setX(x).setDepth(1);
    const hit = this.add.zone(x, y, w, h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => {
      sfx.unlock();
      sfx.click();
      setLang(isFa ? 'en' : 'fa');
    });
  }
}
