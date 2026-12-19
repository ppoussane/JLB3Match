import Phaser from 'phaser';
import { crestKey, ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import type { LeaderboardKind, LeaderboardResponse, LeaderboardRow } from '../content/types';
import { num, t } from '../i18n';
import { api } from '../state/api';
import { content, homeStadium, teamById } from '../state/content';
import { save } from '../state/save';
import { syncLayout } from '../ui/layout';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

const ROWS = 12;
const ROW_H = 92;
const MEDALS = ['#ffcf3a', '#d6dde8', '#e09a5b'];

/** The season competition: the top players, or the clubs with their fans' points added up. */
export class LeaderboardScene extends Phaser.Scene {
  private seasonId = 0;
  private kind: LeaderboardKind = 'players';

  constructor() {
    super('Leaderboard');
  }

  init(data: { seasonId: number; kind?: LeaderboardKind }): void {
    this.seasonId = data.seasonId;
    this.kind = data.kind ?? 'players';
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    const team = teamById(save.team);
    this.add.image(0, 0, ensureStadiumTexture(this, homeStadium(team), team)).setOrigin(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.7);
    const season = content.seasons.find((s) => s.id === this.seasonId);

    new Button(this, 92, 84 + L.top, { texture: 'rbtn', icon: 'ic-home', iconScale: 0.8, onClick: () => goTo(this, 'Map') });
    this.add.image(GAME_W / 2, 120 + L.top, 'ic-trophy').setScale(0.75);
    this.add.text(GAME_W / 2, 250 + L.top, (season ? t(season.name) : t('Season')).toUpperCase(), textStyle(62, '#ffcf3a')).setOrigin(0.5);

    const tabs: { kind: LeaderboardKind; label: string; x: number }[] = [
      { kind: 'players', label: t('PLAYERS'), x: GAME_W / 2 - 200 },
      { kind: 'teams', label: t('CLUBS'), x: GAME_W / 2 + 200 },
    ];
    for (const tab of tabs) {
      const on = tab.kind === this.kind;
      new Button(this, tab.x, 370 + L.top, {
        texture: on ? 'btn-gold' : 'btn-navy',
        label: tab.label,
        fontSize: 46,
        width: 360,
        onClick: () => {
          if (!on) goTo(this, 'Leaderboard', { seasonId: this.seasonId, kind: tab.kind });
        },
      });
    }

    const top = 470 + L.mid;
    panel(this, 40, top, GAME_W - 80, ROWS * ROW_H + 40, { radius: 36 });
    const status = this.add.text(GAME_W / 2, top + 200, t('Loading the table…'), textStyle(42)).setOrigin(0.5);
    void api
      .leaderboard(this.seasonId, this.kind)
      .then((res) => {
        status.destroy();
        if (this.scene.isActive()) this.drawTable(res, top + 20, L.bottom);
      })
      .catch(() => {
        status.setText(t("Can't reach the server right now.\nThe tables need it: try again soon!")).setAlign('center');
      });
  }

  private drawTable(res: LeaderboardResponse, top: number, bottom: number): void {
    const teams = this.kind === 'teams';
    if (res.rows.length === 0) {
      this.add
        .text(GAME_W / 2, top + 200, teams ? t('No club has scored yet.\nWin a level to put yours on top!') : t('Nobody has scored yet.\nWin a level to be first!'), {
          ...textStyle(42, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false }),
          align: 'center',
        })
        .setOrigin(0.5);
    }
    const mine = (r: LeaderboardRow): boolean => (teams ? r.id === save.account?.user.teamId : r.id === save.account?.user.id);
    res.rows.slice(0, ROWS).forEach((r, i) => this.drawRow(r, top + i * ROW_H + ROW_H / 2, mine(r)));
    const me = res.me;
    const y = top + ROWS * ROW_H + 120;
    if (me && !res.rows.slice(0, ROWS).some(mine)) {
      panel(this, 40, y - ROW_H / 2 - 10, GAME_W - 80, ROW_H + 20, { radius: 30, color: 0x1c3d6e });
      this.drawRow(me, y, true);
    } else if (!save.account) {
      new Button(this, GAME_W / 2, Math.min(y + 40, 1760 + bottom), {
        texture: 'btn-green',
        label: t('SIGN UP TO PLAY'),
        fontSize: 50,
        width: 640,
        onClick: () => goTo(this, 'Account', { back: 'Map' }),
      });
    }
  }

  private drawRow(r: LeaderboardRow, y: number, highlight: boolean): void {
    const teams = this.kind === 'teams';
    if (highlight) {
      const g = this.add.graphics();
      g.fillStyle(0xffcf3a, 0.18);
      g.fillRoundedRect(56, y - ROW_H / 2 + 6, GAME_W - 112, ROW_H - 12, 22);
    }
    const medal = MEDALS[r.rank - 1];
    if (medal) this.add.circle(118, y, 32, Phaser.Display.Color.HexStringToColor(medal).color).setStrokeStyle(4, 0xffffff, 0.6);
    this.add.text(118, y, num(r.rank, { useGrouping: false }), textStyle(r.rank >= 100 ? 30 : 40, medal ? '#16264d' : '#ffffff', { strokeThickness: medal ? 0 : 5 })).setOrigin(0.5);
    const team = teamById(r.teamId);
    ensureTeamTextures(this, team);
    this.add.image(205, y, crestKey(team)).setScale(0.36);
    this.add.text(260, y - (teams ? 14 : 0), r.name, textStyle(40, highlight ? '#ffe066' : '#ffffff', { font: FONT_BODY, strokeThickness: 5 })).setOrigin(0, 0.5);
    if (teams) this.add.text(260, y + 24, t(r.fans === 1 ? '{n} fan' : '{n} fans', { n: r.fans ?? 0 }), textStyle(26, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0, 0.5);
    this.add.text(GAME_W - 80, y, num(r.points), textStyle(42, '#ffe066')).setOrigin(1, 0.5);
  }
}
