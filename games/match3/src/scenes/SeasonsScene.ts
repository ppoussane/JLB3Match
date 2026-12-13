import Phaser from 'phaser';
import { hexNum } from '../art/canvas';
import { ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import type { SeasonDef } from '../content/types';
import { num, t } from '../i18n';
import { content, homeStadium, playableSeasons, seasonOpen, teamById, venueFor } from '../state/content';
import { nextIn, persist, save, starsOn } from '../state/save';
import { onCoinsChanged } from '../state/wallet';
import { layout, syncLayout } from '../ui/layout';
import { Scroller } from '../ui/scroll';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

const DAY = 86_400_000;
const TILE_W = 480;
const TILE_H = 600;
const GAP = 40;
/** The picture of the stadium at the top of a tile. */
const PIC_H = 300;

/**
 * Every season as a tile, two to a row: its stadium, name, how many levels and stars the player has, and whether
 * it is finished, being played or new. Seasons whose competition hasn't started yet show locked, with the days to
 * go. Tapping a tile opens that season's map. Many seasons scroll.
 */
export class SeasonsScene extends Phaser.Scene {
  private scroller!: Scroller;

  constructor() {
    super('Seasons');
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    const team = teamById(save.team);
    ensureTeamTextures(this, team);
    this.add.image(0, 0, ensureStadiumTexture(this, homeStadium(team), team)).setOrigin(0).setScrollFactor(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.62).setScrollFactor(0);
    this.scroller = new Scroller(this, 0, 0);

    const now = Date.now();
    const playable = playableSeasons();
    const upcoming = content.seasons.filter((s) => s.levels.length > 0 && !playable.includes(s) && s.startsAt && Date.parse(s.startsAt) > now);
    const current = playable.find((s) => s.id === save.season) ?? playable.find((s) => !s.levels.every((l) => starsOn(l.id) > 0)) ?? playable[0];
    const all = [...playable, ...upcoming];
    const top = 300 + L.top;
    all.forEach((season, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = GAME_W / 2 + (col === 0 ? -1 : 1) * (TILE_W / 2 + GAP / 2);
      const y = top + row * (TILE_H + GAP) + TILE_H / 2;
      const locked = upcoming.includes(season);
      this.tile(season, playable.indexOf(season), x, y, locked, season === current, i);
    });
    const rows = Math.ceil(all.length / 2);
    const bottom = top + rows * (TILE_H + GAP) + 60 + L.safeBottom;
    this.scroller.max = Math.max(0, bottom - layout.H);
    // Start with the season being played in view.
    const at = all.indexOf(current);
    if (at >= 0) this.scroller.scrollTo(top + Math.floor(at / 2) * (TILE_H + GAP) - layout.H * 0.35);
    this.header(L.top);
  }

  private header(top: number): void {
    const fixed = <T extends Phaser.GameObjects.GameObject & { setScrollFactor(x: number): T; setDepth(d: number): T }>(o: T): T => o.setScrollFactor(0).setDepth(20);
    const shade = this.add.graphics();
    shade.fillStyle(0x050d20, 0.95);
    shade.fillRect(0, 0, GAME_W, 240 + top);
    shade.fillGradientStyle(0x050d20, 0x050d20, 0x050d20, 0x050d20, 0.95, 0.95, 0, 0);
    shade.fillRect(0, 240 + top, GAME_W, 40);
    fixed(shade).setDepth(19);
    fixed(new Button(this, 92, 84 + top, { texture: 'rbtn', label: '‹', fontSize: 70, onClick: () => goTo(this, 'Map') }));
    fixed(this.add.text(GAME_W / 2, 84 + top, t('SEASONS'), textStyle(72, '#ffcf3a')).setOrigin(0.5));
    fixed(this.add.text(GAME_W / 2, 170 + top, t('Pick a season to play'), textStyle(34, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
    fixed(panel(this, GAME_W - 230, 50 + top, 190, 84, { radius: 42 }));
    fixed(this.add.image(GAME_W - 188, 92 + top, 'ic-coin').setScale(0.6));
    const coins = fixed(this.add.text(GAME_W - 152, 92 + top, num(save.coins), textStyle(40, '#ffe066')).setOrigin(0, 0.5));
    const stop = onCoinsChanged(() => coins.setText(num(save.coins)));
    this.events.once('shutdown', stop);
  }

  private tile(season: SeasonDef, index: number, x: number, y: number, locked: boolean, current: boolean, order: number): void {
    const team = teamById(save.team);
    const levels = season.levels;
    const won = levels.filter((l) => starsOn(l.id) > 0).length;
    const stars = levels.reduce((sum, l) => sum + starsOn(l.id), 0);
    const done = won === levels.length;
    const c = this.add.container(x, y);
    const left = -TILE_W / 2;
    const topY = -TILE_H / 2;

    // Frame: gold round the season being played.
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(left, topY + 12, TILE_W, TILE_H, 36);
    g.fillStyle(0x0d1b3d, 1);
    g.fillRoundedRect(left, topY, TILE_W, TILE_H, 36);
    c.add(g);

    // The stadium where it starts, as a picture.
    const stadium = venueFor(season, Math.max(0, nextIn(levels)), team);
    const key = ensureStadiumTexture(this, stadium, team);
    const scale = (TILE_W - 24) / 1000;
    const cropY = 140;
    const pic = this.add.image(left + 12 - 40 * scale, topY + 12 - cropY * scale, key).setOrigin(0).setScale(scale);
    pic.setCrop(40, cropY, 1000, PIC_H / scale);
    if (locked) pic.setTint(0x556080);
    c.add(pic);

    // The season's own pitch green under the picture, with its name and progress.
    const band = this.add.graphics();
    const pitch = hexNum(season.pitch || '#2f9f4d');
    band.fillStyle(pitch, 1);
    band.fillRoundedRect(left + 12, topY + 12 + PIC_H, TILE_W - 24, TILE_H - PIC_H - 24, { tl: 0, tr: 0, bl: 26, br: 26 });
    // Mown stripes.
    band.fillStyle(0x000000, 0.08);
    for (let s = 0; s < 6; s += 2) band.fillRect(left + 12 + s * ((TILE_W - 24) / 6), topY + 12 + PIC_H, (TILE_W - 24) / 6, TILE_H - PIC_H - 50);
    band.fillStyle(0x000000, 0.35);
    band.fillRect(left + 12, topY + 12 + PIC_H, TILE_W - 24, 6);
    c.add(band);

    const number = index >= 0 ? t('SEASON {n}', { n: index + 1 }) : t('COMING SOON');
    c.add(this.add.text(0, topY + PIC_H + 50, number, textStyle(28, '#e8ffe8', { font: FONT_BODY, strokeThickness: 5 })).setOrigin(0.5));
    const name = this.add.text(0, topY + PIC_H + 104, t(season.name).toUpperCase(), textStyle(48, '#ffffff', { strokeThickness: 7 })).setOrigin(0.5);
    if (name.width > TILE_W - 50) name.setScale((TILE_W - 50) / name.width);
    c.add(name);

    if (locked) {
      c.add(this.add.image(0, topY + PIC_H / 2 + 12, 'ic-lock').setScale(1.3));
      const days = Math.max(1, Math.ceil((Date.parse(season.startsAt ?? '') - Date.now()) / DAY));
      c.add(this.add.text(0, topY + PIC_H + 180, t(days === 1 ? 'Starts tomorrow' : 'Starts in {n} days', { n: days }), textStyle(34, '#ffe066', { font: FONT_BODY, strokeThickness: 5 })).setOrigin(0.5));
    } else {
      // Levels won, as a bar, and stars.
      const barW = TILE_W - 100;
      const barY = topY + PIC_H + 168;
      const bar = this.add.graphics();
      bar.fillStyle(0x062010, 0.7);
      bar.fillRoundedRect(-barW / 2, barY - 14, barW, 28, 14);
      if (won > 0) {
        bar.fillStyle(done ? 0xffcf3a : 0x8af58a, 1);
        bar.fillRoundedRect(-barW / 2 + 3, barY - 11, Math.max(22, (barW - 6) * (won / levels.length)), 22, 11);
      }
      c.add(bar);
      c.add(this.add.text(0, barY + 50, t('{won} of {n} levels', { won, n: levels.length }), textStyle(30, '#ffffff', { font: FONT_BODY, strokeThickness: 5 })).setOrigin(0.5));
      c.add(this.add.image(-40, barY + 106, 'ic-star').setScale(0.5));
      c.add(this.add.text(-8, barY + 106, `${num(stars)} / ${num(levels.length * 3)}`, textStyle(34, '#ffe066', { strokeThickness: 5 })).setOrigin(0, 0.5));
    }

    // A ribbon on the picture: finished, being played, new, or how long its competition has left.
    const chip = done ? { text: t('COMPLETE'), fill: 0xe0a800 } : current ? { text: t('PLAYING'), fill: 0x1ea83c } : !locked && won === 0 ? { text: t('NEW'), fill: 0xd92a3a } : null;
    if (chip && !locked) {
      const label = this.add.text(0, 0, chip.text, textStyle(28, '#ffffff', { strokeThickness: 4 })).setOrigin(0.5);
      const w = label.width + 40;
      const r = this.add.graphics();
      r.fillStyle(chip.fill, 1);
      r.fillRoundedRect(-w / 2, -24, w, 48, 24);
      const ribbon = this.add.container(left + 24 + w / 2, topY + 44, [r, label]);
      c.add(ribbon);
      if (done) c.add(this.add.image(TILE_W / 2 - 60, topY + 62, 'ic-trophy').setScale(0.45));
    }
    if (!locked && season.endsAt && seasonOpen(season)) {
      const days = Math.ceil((Date.parse(season.endsAt) - Date.now()) / DAY);
      const text = days <= 1 ? t('Last day to compete') : t('{n} days left', { n: days });
      c.add(this.add.text(0, topY + PIC_H - 18, text, textStyle(26, '#ffe066', { font: FONT_BODY, strokeThickness: 5 })).setOrigin(0.5));
    }

    const frame = this.add.graphics();
    frame.lineStyle(current ? 8 : 4, current ? 0xffcf3a : 0xffffff, current ? 0.95 : 0.15);
    frame.strokeRoundedRect(left + 2, topY + 2, TILE_W - 4, TILE_H - 4, 34);
    c.add(frame);
    if (current) this.tweens.add({ targets: frame, alpha: 0.5, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

    c.setSize(TILE_W, TILE_H).setInteractive({ useHandCursor: !locked });
    c.on('pointerdown', () => !locked && this.tweens.add({ targets: c, scale: 0.96, duration: 80, yoyo: true }));
    c.on('pointerup', () => {
      if (this.scroller.dragged) return;
      if (locked) {
        sfx.invalid();
        return;
      }
      sfx.click();
      save.season = season.id;
      persist();
      goTo(this, 'Map');
    });
    c.setScale(0.6).setAlpha(0);
    this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 320, delay: 80 + order * 70, ease: 'Back.Out' });
  }
}
