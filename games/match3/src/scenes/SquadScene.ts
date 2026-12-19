import Phaser from 'phaser';
import { type Lineup, ensureLineupTextures, ensurePlayerCard, ensureStadiumTexture, loadImages, tileKey } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import type { PlayerDef, Position } from '../content/types';
import { goalIcon } from '../game/Hud';
import { num, t } from '../i18n';
import { findLevel, teamById, venueFor } from '../state/content';
import { lineupFor, save, saveLineup } from '../state/save';
import { syncLayout } from '../ui/layout';
import { Button, fadeIn, goTo, panel } from '../ui/ui';
import { PIECES } from '../data/pieces';

const PER_PAGE = 12;
/** Positions as the squad cards show them. */
const POSITION: Record<Position, string> = { GK: t('GK'), DF: t('DF'), MF: t('MF'), FW: t('FW') };
const label = (size: number, color = '#9fc3ff'): Phaser.Types.GameObjects.Text.TextStyle =>
  textStyle(size, color, { font: FONT_BODY, strokeThickness: 0, shadow: false });

/**
 * Before every level: pick which players from the squad are on the pitch. Each tile type (its frame colour
 * and shape) gets one player; the level's goals show the players picked for them.
 */
export class SquadScene extends Phaser.Scene {
  private levelId = 0;
  private lineup!: Lineup;
  private slot = 0;
  private page = 0;
  private slotsLayer!: Phaser.GameObjects.Container;
  private gridLayer!: Phaser.GameObjects.Container;
  private goalsLayer!: Phaser.GameObjects.Container;
  private top = 0;
  private mid = 0;

  constructor() {
    super('Squad');
  }

  init(data: { levelId: number }): void {
    this.levelId = data.levelId;
    this.slot = 0;
    this.page = 0;
  }

  create(): void {
    const L = syncLayout(this);
    this.top = L.top;
    this.mid = L.mid;
    fadeIn(this);
    const ref = findLevel(this.levelId);
    if (!ref) {
      this.scene.start('Map');
      return;
    }
    const team = teamById(save.team);
    const stadium = venueFor(ref.season, ref.index, team);
    const wait = this.add.text(GAME_W / 2, L.H / 2, t('Warming up…'), textStyle(56)).setOrigin(0.5);
    // Photos (players, crest, stadium) load first, so the tiles and background use them.
    void loadImages(this, [...team.players.map((p) => p.photo), team.badge, stadium.image]).then(() => {
      wait.destroy();
      if (!this.scene.isActive()) return;
      this.lineup = { team, players: lineupFor(team, ref.level.colors) };
      this.add.image(0, 0, ensureStadiumTexture(this, stadium, team)).setOrigin(0);
      this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.62);

      new Button(this, 92, 84 + L.top, { texture: 'rbtn', icon: 'ic-home', iconScale: 0.8, onClick: () => goTo(this, 'Map') });
      this.add.text(GAME_W / 2, 66 + L.top, t('PICK YOUR PLAYERS'), textStyle(60, '#ffcf3a')).setOrigin(0.5);
      this.add.text(GAME_W / 2, 132 + L.top, t('Level {n}  ·  {name}', { n: ref.index + 1, name: t(ref.level.name) }), textStyle(38, '#ffffff', { font: FONT_BODY, strokeThickness: 6 })).setOrigin(0.5);

      panel(this, 40, 190 + L.top, GAME_W - 80, 190, { radius: 34 });
      this.add.text(80, 232 + L.top, t('GOALS'), label(28)).setOrigin(0, 0.5);
      this.goalsLayer = this.add.container(0, 0);
      this.add.text(GAME_W - 80, 232 + L.top, t('MOVES'), label(28)).setOrigin(1, 0.5);
      this.add.text(GAME_W - 80, 290 + L.top, num(ref.level.moves), textStyle(58)).setOrigin(1, 0.5);
      this.add.text(GAME_W - 80, 346 + L.top, t('at {stadium}', { stadium: stadium.name }), label(28, '#ffe066')).setOrigin(1, 0.5);

      panel(this, 40, 400 + L.mid, GAME_W - 80, 300, { radius: 34 });
      this.add.text(GAME_W / 2, 440 + L.mid, t('ON THE PITCH  ·  tap a spot, then a player'), label(32)).setOrigin(0.5);
      this.slotsLayer = this.add.container(0, 0);
      this.add.text(GAME_W / 2, 760 + L.mid, t('SQUAD'), label(32)).setOrigin(0.5);
      this.gridLayer = this.add.container(0, 0);

      new Button(this, GAME_W / 2, 1790 + L.bottom, {
        texture: 'btn-green',
        label: t('KICK OFF'),
        fontSize: 68,
        onClick: () => {
          saveLineup(team, this.lineup.players);
          sfx.whistle(1);
          goTo(this, 'Game', { levelId: this.levelId });
        },
      });
      this.refresh();
    });
  }

  private refresh(): void {
    ensureLineupTextures(this, this.lineup);
    this.drawGoals();
    this.drawSlots();
    this.drawGrid();
  }

  private drawGoals(): void {
    const ref = findLevel(this.levelId)!;
    this.goalsLayer.removeAll(true);
    const goals = ref.level.goals;
    goals.forEach((g, i) => {
      const x = 120 + i * 170;
      const [key, scale] = goalIcon(g, this.lineup, 2);
      this.goalsLayer.add(this.add.image(x, 300 + this.top, key).setScale(scale * 0.72));
      const n = g.type === 'score' ? t('{n}k', { n: Math.round(g.target / 100) / 10 }) : `×${num(g.count)}`;
      this.goalsLayer.add(this.add.text(x + 40, 318 + this.top, n, textStyle(34)).setOrigin(0, 0.5));
    });
  }

  private drawSlots(): void {
    this.slotsLayer.removeAll(true);
    const n = this.lineup.players.length;
    const gap = Math.min(170, 1000 / n);
    const x0 = GAME_W / 2 - ((n - 1) * gap) / 2;
    const y = 560 + this.mid;
    this.lineup.players.forEach((p, i) => {
      const x = x0 + i * gap;
      const on = i === this.slot;
      if (on) {
        const ring = this.add.image(x, y, 'sel').setScale(1.05);
        this.slotsLayer.add(ring);
        this.tweens.add({ targets: ring, alpha: 0.4, duration: 420, yoyo: true, repeat: -1 });
      }
      const tile = this.add.image(x, y, tileKey(this.lineup, i)).setScale(on ? 1.12 : 1);
      tile.setInteractive({ useHandCursor: true });
      tile.on('pointerup', () => this.pickSlot(i));
      this.slotsLayer.add(tile);
      const name = p.name.split(' ').at(-1) ?? p.name;
      this.slotsLayer.add(this.add.text(x, y + 96, name, label(26, on ? '#ffe066' : '#ffffff')).setOrigin(0.5));
    });
  }

  private drawGrid(): void {
    this.gridLayer.removeAll(true);
    const players = this.lineup.team.players;
    const pages = Math.ceil(players.length / PER_PAGE);
    this.page = Math.min(this.page, pages - 1);
    const shown = players.slice(this.page * PER_PAGE, (this.page + 1) * PER_PAGE);
    const top = 830 + this.mid;
    shown.forEach((p, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = GAME_W / 2 + (col - 1.5) * 250;
      const y = top + row * 285 + 120;
      const slot = this.lineup.players.findIndex((q) => q.id === p.id);
      const card = this.add.container(x, y);
      const bg = this.add.graphics();
      bg.fillStyle(0x000000, 0.3);
      bg.fillRoundedRect(-112, -122, 224, 262, 26);
      bg.fillStyle(slot >= 0 ? 0x1c3d6e : 0x0d1b3d, 0.95);
      bg.fillRoundedRect(-112, -130, 224, 262, 26);
      if (slot >= 0) {
        bg.lineStyle(6, Phaser.Display.Color.HexStringToColor(PIECES[slot].color).color, 1);
        bg.strokeRoundedRect(-109, -127, 218, 256, 24);
      }
      card.add(bg);
      card.add(this.add.image(0, -40, ensurePlayerCard(this, this.lineup.team, p)).setScale(0.95));
      card.add(this.add.text(0, 54, p.name, label(26, '#ffffff')).setOrigin(0.5).setWordWrapWidth(210));
      card.add(this.add.text(0, 96, `#${num(p.number)}  ·  ${POSITION[p.position] ?? p.position}`, label(24)).setOrigin(0.5));
      if (slot >= 0) card.add(this.add.image(82, -100, tileKey(this.lineup, slot)).setScale(0.42));
      card.setSize(224, 262).setInteractive({ useHandCursor: true });
      card.on('pointerup', () => this.pickPlayer(p));
      this.gridLayer.add(card);
    });
    if (pages > 1) {
      const y = top + 3 * 285 + 40;
      const arrow = (dx: number, text: string): void => {
        const b = new Button(this, GAME_W / 2 + dx, y, {
          texture: 'rbtn',
          label: text,
          fontSize: 56,
          onClick: () => {
            this.page = (this.page + (dx > 0 ? 1 : -1) + pages) % pages;
            this.drawGrid();
          },
        });
        this.gridLayer.add(b);
      };
      arrow(-150, '‹');
      arrow(150, '›');
      this.gridLayer.add(this.add.text(GAME_W / 2, y, `${num(this.page + 1)} / ${num(pages)}`, label(32, '#ffffff')).setOrigin(0.5));
    }
  }

  private pickSlot(i: number): void {
    sfx.select();
    this.slot = i;
    this.refresh();
  }

  /** A player already on the pitch swaps places with the chosen spot; anyone else takes it. */
  private pickPlayer(p: PlayerDef): void {
    sfx.select();
    const players = [...this.lineup.players];
    const at = players.findIndex((q) => q.id === p.id);
    if (at === this.slot) return;
    if (at >= 0) [players[at], players[this.slot]] = [players[this.slot], players[at]];
    else {
      players[this.slot] = p;
      this.slot = (this.slot + 1) % players.length;
    }
    this.lineup = { team: this.lineup.team, players };
    this.refresh();
  }
}
