import Phaser from 'phaser';
import { darken, hexNum } from '../art/canvas';
import { crestKey, ensureTeamTextures, faceKey, loadImages } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import { num, t } from '../i18n';
import { api } from '../state/api';
import { content, homeStadium } from '../state/content';
import { persist, save, updateAccountUser } from '../state/save';
import { syncLayout } from '../ui/layout';
import { Button, fadeIn, goTo } from '../ui/ui';

const CARD_W = 470;
const CARD_H = 300;
const PER_PAGE = 8;

/** Pick the club whose players appear on the tiles and whose home stadium hosts the first season. */
export class TeamScene extends Phaser.Scene {
  private chosen: number | null = null;
  private page = 0;
  private back = 'Map';
  private cards: { id: number; c: Phaser.GameObjects.Container; ring: Phaser.GameObjects.Graphics; check: Phaser.GameObjects.Image }[] = [];
  private confirm!: Button;

  constructor() {
    super('Team');
  }

  init(data: { back?: string; page?: number; chosen?: number }): void {
    this.back = data.back ?? 'Map';
    this.page = data.page ?? 0;
    this.chosen = data.chosen ?? (typeof save.team === 'number' ? save.team : (content.teams.find((t) => t.slug === save.team)?.id ?? null));
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    this.cards = [];
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x0c2045, 0x0c2045, 0x040915, 0x040915, 1);
    bg.fillRect(0, 0, GAME_W, L.H);

    this.add.text(GAME_W / 2, 130 + L.top, t('CHOOSE YOUR TEAM'), textStyle(80, '#ffcf3a')).setOrigin(0.5);
    this.add
      .text(GAME_W / 2, 215 + L.top, t('Your players wear their kit and play at their ground'), textStyle(36, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
      .setOrigin(0.5);

    const pages = Math.ceil(content.teams.length / PER_PAGE);
    const shown = content.teams.slice(this.page * PER_PAGE, (this.page + 1) * PER_PAGE);
    const loading = this.add.text(GAME_W / 2, L.H / 2, t('Warming up…'), textStyle(52)).setOrigin(0.5);
    void loadImages(this, shown.flatMap((t) => [t.badge, t.players[0]?.photo])).then(() => {
      loading.destroy();
      if (!this.scene.isActive()) return;
      // Four rows of cards, a little further apart on taller screens.
      const rowGap = 330 + (L.bottom - L.top) * 0.1;
      const rowsY = 915 + (L.top + L.bottom) / 2;
      shown.forEach((team, i) => {
        ensureTeamTextures(this, team);
        const x = i % 2 === 0 ? 290 : 790;
        const y = rowsY + (Math.floor(i / 2) - 1.5) * rowGap;
        const c = this.add.container(x, y);
        const g = this.add.graphics();
        g.fillStyle(0x000000, 0.35);
        g.fillRoundedRect(-CARD_W / 2, -CARD_H / 2 + 10, CARD_W, CARD_H, 36);
        g.fillStyle(hexNum(darken(team.primary, 0.55)), 1);
        g.fillRoundedRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 36);
        g.fillStyle(hexNum(team.primary), 1);
        g.fillRoundedRect(-CARD_W / 2, CARD_H / 2 - 100, CARD_W, 100, { tl: 0, tr: 0, bl: 36, br: 36 });
        const ring = this.add.graphics();
        ring.lineStyle(10, 0xffcf3a, 1);
        ring.strokeRoundedRect(-CARD_W / 2 - 4, -CARD_H / 2 - 4, CARD_W + 8, CARD_H + 8, 40);
        ring.setVisible(false);
        const crest = this.add.image(-115, -56, crestKey(team)).setScale(0.74);
        const face = this.add.image(110, -60, faceKey(team)).setScale(1.08);
        const light = parseInt(team.primary.slice(1), 16) > 0xd0d0d0;
        const ink = light ? '#111111' : '#ffffff';
        const name = this.add.text(0, CARD_H / 2 - 66, team.name, textStyle(40, ink, { stroke: light ? '#ffffff' : '#0a1530' })).setOrigin(0.5);
        const ground = this.add.text(0, CARD_H / 2 - 26, homeStadium(team).name, textStyle(26, ink, { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5).setAlpha(0.85);
        const check = this.add.image(CARD_W / 2 - 34, -CARD_H / 2 + 34, 'ic-check').setScale(0.7).setVisible(false);
        c.add([g, ring, crest, face, name, ground, check]);
        c.setSize(CARD_W, CARD_H).setInteractive({ useHandCursor: true });
        c.on('pointerup', () => this.pick(team.id));
        this.cards.push({ id: team.id, c, ring, check });
        c.setScale(0.8).setAlpha(0);
        this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 320, delay: 60 * i, ease: 'Back.Out' });
      });
      this.refresh();
    });

    if (pages > 1) {
      const y = 1630 + L.bottom;
      for (const [dx, text, step] of [[-360, '‹', -1], [360, '›', 1]] as const) {
        new Button(this, GAME_W / 2 + dx, y, {
          texture: 'rbtn',
          label: text,
          fontSize: 60,
          onClick: () => goTo(this, 'Team', { back: this.back, page: (this.page + step + pages) % pages, chosen: this.chosen ?? undefined }),
        }).setScale(0.8);
      }
      this.add.text(GAME_W / 2, y, `${num(this.page + 1)} / ${num(pages)}`, textStyle(40)).setOrigin(0.5);
    }
    this.confirm = new Button(this, GAME_W / 2, 1790 + L.bottom, { texture: 'btn-green', label: t("LET'S GO"), fontSize: 68, onClick: () => this.done() });
    this.confirm.setEnabled(this.chosen !== null);
  }

  private pick(id: number): void {
    sfx.unlock();
    sfx.select();
    this.chosen = id;
    this.refresh();
    const card = this.cards.find((k) => k.id === id);
    if (card) this.tweens.add({ targets: card.c, scale: { from: 1.1, to: 1.04 }, duration: 260, ease: 'Back.Out' });
  }

  private refresh(): void {
    for (const k of this.cards) {
      const on = k.id === this.chosen;
      k.ring.setVisible(on);
      k.check.setVisible(on);
      if (!on) k.c.setScale(1);
    }
    this.confirm.setEnabled(this.chosen !== null);
  }

  private done(): void {
    if (this.chosen === null) return;
    save.team = this.chosen;
    persist();
    // A signed-in player's club is on the server too (their season points go to it).
    if (save.account && save.account.user.teamId !== this.chosen) {
      const teamId = this.chosen;
      void api
        .setTeam(teamId)
        .then(({ user }) => updateAccountUser(user))
        .catch(() => undefined);
    }
    sfx.whistle(1);
    goTo(this, this.back);
  }
}
