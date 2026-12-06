import Phaser from 'phaser';
import { hexNum } from '../art/canvas';
import { type Lineup, buildBoardTextures, ensureLineupTextures, ensureStadiumTexture } from '../art/textures';
import { sfx } from '../audio/sfx';
import { BASE_CELL, BOARD_PAD, FONT_BODY, GAME_W, textStyle } from '../config';
import type { RunFinishResponse, SeasonDef, StadiumDef, TeamDef } from '../content/types';
import { Match3, type SpeedReward, type SpeedTier, UNUSED_MOVE_POINTS, manhattan, samePos } from '../core/match3';
import { scoreRun } from '../core/replay';
import type { Hit, LevelDef, Pos, RemovedTile, SpeedTimes, Step } from '../core/types';
import { BoardView } from '../game/BoardView';
import { Effects, pieceColor } from '../game/Effects';
import { Hud, goalIcon } from '../game/Hud';
import { digits, num, t } from '../i18n';
import { api } from '../state/api';
import { content, contentOnline, findLevel, homeStadium, pitchFor, teamById, venueFor } from '../state/content';
import { type BoosterId, type LevelReward, lineupFor, persist, recordWin, save, signedIn, speedTimesFor } from '../state/save';
import { type BoardPlace, DESIGN_H, layout, placeBoard, syncLayout } from '../ui/layout';
import { Button, delayP, fadeIn, formatTime, goTo, tweenP } from '../ui/ui';

type State = 'intro' | 'play' | 'busy' | 'end';

const BOOSTERS: { id: BoosterId; icon: string; label: string; name: string; x: number }[] = [
  { id: 'card', icon: 'ic-card', label: t('Red Card'), name: t('Red Card'), x: 300 },
  { id: 'sub', icon: 'ic-sub', label: t('Substitution'), name: t('Substitution'), x: 540 },
  { id: 'moves', icon: 'ic-moves-plus', label: t('+5 moves'), name: t('Extra Moves'), x: 780 },
];

/** How each speed reward is announced when a level is won, and its row on the results. */
const SPEED_TEXT: Record<SpeedTier, { title: string; row: string; color: string; detail: (time: string, times: SpeedTimes) => string }> = {
  average: {
    title: t('FASTER THAN AVERAGE!'),
    row: t('Faster than average'),
    color: '#5be37f',
    detail: (time, x) => t('Your time {time}  ·  average {average}', { time, average: digits(formatTime(x.average)) }),
  },
  top10: { title: t('TOP 10%!'), row: t('Top 10% of players'), color: '#7fd0ff', detail: () => t('Faster than 90% of players') },
  record: {
    title: t('NEW RECORD!'),
    row: t('New record'),
    color: '#ffcf3a',
    detail: (time, x) => t('Your time {time}  ·  old record {record}', { time, record: digits(formatTime(x.record)) }),
  },
};

interface BoosterUi {
  btn: Button;
  badge: Phaser.GameObjects.Text;
  badgeBg: Phaser.GameObjects.Arc;
}

interface Result {
  win: boolean;
  total: number;
  /** Speed rewards earned, in order. A slower win earns none. */
  speed: SpeedReward[];
  /** The level's own moves left unused, and the points they earned. */
  movesLeft: number;
  movesBonus: number;
  stars: number;
  reward: LevelReward | null;
  /** The server's verdict for a signed-in player's run, if it answered. */
  verified: RunFinishResponse | null;
  /** Set when the run should have counted for the season but the server couldn't be reached. */
  unsent: boolean;
  /** No moves were possible on the board (rare): the level ended early. */
  stuck: boolean;
}

export interface GameData {
  levelId?: number;
  /** A level from the admin panel's "Play test" button: played as is, with nothing saved. */
  playtest?: LevelDef;
  /** The play test's pitch colour (its season's). */
  pitch?: string;
}

export class GameScene extends Phaser.Scene {
  private level!: LevelDef;
  private season?: SeasonDef;
  private index = 0;
  private playtest = false;
  private team!: TeamDef;
  private lineup!: Lineup;
  private stadium!: StadiumDef;
  private engine!: Match3;
  private view!: BoardView;
  private hud!: Hud;
  private fx!: Effects;
  private state: State = 'intro';
  /** The board and the panels have been made (that waits for the server's seed). */
  private ready = false;
  /** Seconds the player has spent on their turns; animations don't count. */
  private elapsed = 0;
  /** The times this attempt is measured against for speed rewards. */
  private times!: SpeedTimes;
  /** The server's run, when this attempt counts for the season tables. */
  private runId: number | null = null;
  private idleMs = 0;
  private nextHintAt = 5000;
  private selected: Pos | null = null;
  private drag: { p: Pos; x: number; y: number; wasSelected: boolean } | null = null;
  private booster: BoosterId | null = null;
  private boosterUi = new Map<BoosterId, BoosterUi>();
  private boosterHint?: Phaser.GameObjects.Text;
  private boosterRings = new Map<BoosterId, Phaser.GameObjects.Image>();
  /** Where the board, top bar and boosters go for this level on this screen. */
  private place!: BoardPlace;
  /** Collected pieces still on their way to their goals. */
  private inFlight = 0;
  /** Progress on each goal once everything in flight has arrived. */
  private goalsDue: number[] | null = null;
  private data_: GameData = {};

  constructor() {
    super('Game');
  }

  init(data: GameData): void {
    this.data_ = data;
    const ref = data.levelId !== undefined ? findLevel(data.levelId) : null;
    this.playtest = !!data.playtest;
    this.level = data.playtest ?? ref?.level ?? content.seasons[0]?.levels[0];
    this.season = ref?.season;
    this.index = ref?.index ?? 0;
    this.state = 'intro';
    this.ready = false;
    this.elapsed = 0;
    this.runId = null;
    this.idleMs = 0;
    this.nextHintAt = 5000;
    this.selected = null;
    this.drag = null;
    this.inFlight = 0;
    this.goalsDue = null;
    this.booster = null;
    this.boosterUi = new Map();
    this.boosterHint = undefined;
    this.boosterRings = new Map();
  }

  create(): void {
    if (!this.level) {
      this.scene.start('Map');
      return;
    }
    syncLayout(this);
    const net = this.level.goals.some((g) => g.type === 'balls');
    this.place = placeBoard(this.level.rows, this.level.cols, net);
    fadeIn(this);
    this.team = teamById(save.team);
    this.lineup = { team: this.team, players: lineupFor(this.team, this.level.colors) };
    this.stadium = this.playtest ? homeStadium(this.team) : venueFor(this.season, this.index, this.team);
    ensureLineupTextures(this, this.lineup);
    const bg = ensureStadiumTexture(this, this.stadium, this.team);
    this.add.image(0, 0, bg).setOrigin(0);
    const pitch = this.playtest ? (this.data_.pitch ?? pitchFor(undefined)) : pitchFor(this.season);
    const { x, y, cell } = this.place;
    buildBoardTextures(this, this.level, this.lineup, this.place, bg, pitch);
    this.add.image(x, y, 'board-base').setOrigin(0).setDepth(2);
    this.add.image(0, 0, 'board-over').setOrigin(0).setDepth(11);
    if (net) this.add.image(GAME_W / 2, y + this.level.rows * cell + BOARD_PAD - 4, 'goalnet').setOrigin(0.5, 0).setDepth(11.5);
    this.fx = new Effects(this, cell / BASE_CELL);
    this.buildTopBar();
    void this.begin();
  }

  /** Gets a board from the server when the run counts for the season, otherwise makes one here. */
  private async begin(): Promise<void> {
    let seed = (Date.now() ^ Math.imul(this.level.id, 2654435761)) >>> 0;
    this.times = speedTimesFor(this.level);
    if (!this.playtest && signedIn() && contentOnline) {
      const wait = this.add.text(GAME_W / 2, this.boardMidY(), t('Getting the pitch ready…'), textStyle(44)).setOrigin(0.5).setDepth(40);
      try {
        const run = await api.startRun(this.level.id);
        this.runId = run.runId;
        seed = run.seed;
        this.times = run.times;
      } catch {
        // Offline or the level was just unpublished: play anyway, it just won't count for the season.
        this.runId = null;
      }
      wait.destroy();
      if (!this.scene.isActive()) return;
    }
    // A new random board every attempt. The seed and the move history are all the server needs to replay it.
    this.engine = new Match3(this.level, seed);
    this.view = new BoardView(this, this.engine, this.lineup, this.fx, this.place);
    this.view.onPop = (r) => this.flyToGoal(r);
    this.view.onHit = (h) => this.flyHitToGoal(h);
    this.hud = new Hud(this, this.level, this.lineup, this.fx, this.place.topY);
    this.buildBoosters();
    this.ready = true;

    this.input.on('pointerdown', this.onDown, this);
    this.input.on('pointermove', this.onMove, this);
    this.input.on('pointerup', this.onUp, this);
    this.game.events.on('hidden', this.autoPause, this);
    this.events.once('shutdown', () => this.game.events.off('hidden', this.autoPause, this));

    // Debug hook for playtesting in the browser console (dev server only).
    if (import.meta.env.DEV) (window as unknown as { __game?: object }).__game = { scene: this, engine: this.engine };
    await this.intro();
  }

  update(_time: number, delta: number): void {
    // Pieces fall and wobble whoever's turn it is, once there is a board.
    if (this.ready) this.view.update(delta);
    if (this.state !== 'play') return;
    // The clock only runs while it's the player's turn, so long cascades don't cost them time.
    this.elapsed += delta / 1000;
    this.hud.setClock(this.elapsed, this.times);
    this.view.idle(delta);
    if (this.booster) return;
    this.idleMs += delta;
    if (this.idleMs > this.nextHintAt) {
      this.nextHintAt += 3500;
      const hint = this.engine.findHint();
      if (hint) this.view.showHint(hint[0], hint[1]);
    }
  }

  // ---------------------------------------------------------------- layout

  private boardMidY(): number {
    return this.place.y + (this.level.rows * this.place.cell) / 2;
  }

  private buildTopBar(): void {
    const { topY } = this.place;
    new Button(this, 92, 84 + topY, { texture: 'rbtn', icon: 'ic-pause', iconScale: 0.85, onClick: () => this.openPause() }).setDepth(30);
    const sound = new Button(this, GAME_W - 92, 84 + topY, {
      texture: 'rbtn',
      icon: save.muted ? 'ic-mute' : 'ic-sound',
      iconScale: 0.85,
      onClick: () => {
        save.muted = !save.muted;
        sfx.muted = save.muted;
        persist();
        sound.icon?.setTexture(save.muted ? 'ic-mute' : 'ic-sound');
      },
    }).setDepth(30);
    const title = this.playtest ? t('PLAY TEST') : t('LEVEL {n}', { n: this.index + 1 });
    this.add.text(GAME_W / 2, 56 + topY, title, textStyle(46, '#ffcf3a')).setOrigin(0.5).setDepth(30);
    this.add
      .text(GAME_W / 2, 104 + topY, t(this.level.name), textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 6 }))
      .setOrigin(0.5)
      .setDepth(30);
  }

  private buildBoosters(): void {
    const { boosterY } = this.place;
    for (const b of BOOSTERS) {
      const ring = this.add.image(b.x, boosterY, 'sel').setScale(1.35).setDepth(29).setVisible(false);
      this.tweens.add({ targets: ring, alpha: 0.35, scale: 1.45, duration: 450, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      this.boosterRings.set(b.id, ring);
      const btn = new Button(this, b.x, boosterY, { texture: 'rbtn-big', icon: b.icon, onClick: () => this.onBooster(b.id) }).setDepth(30);
      const badgeBg = this.add.circle(b.x + 58, boosterY - 58, 28, 0xff4d5a).setStrokeStyle(5, 0xffffff).setDepth(31);
      const badge = this.add.text(b.x + 58, boosterY - 60, '', textStyle(34, '#ffffff', { strokeThickness: 4 })).setOrigin(0.5).setDepth(32);
      this.add
        .text(b.x, boosterY + 104, b.label, textStyle(32, '#ffffff', { font: FONT_BODY, strokeThickness: 6 }))
        .setOrigin(0.5)
        .setDepth(30);
      this.boosterUi.set(b.id, { btn, badge, badgeBg });
    }
    this.refreshBoosters();
  }

  private refreshBoosters(): void {
    for (const [id, ui] of this.boosterUi) {
      const n = save.boosters[id];
      ui.badge.setText(num(n));
      ui.badgeBg.setFillStyle(n > 0 ? 0xff4d5a : 0x55607f);
      ui.btn.bg.setTint(this.booster === id ? 0xfff0a0 : 0xffffff);
      ui.btn.setScale(this.booster === id ? 1.08 : 1);
      this.boosterRings.get(id)?.setVisible(this.booster === id);
    }
  }

  // ---------------------------------------------------------------- level flow

  private async intro(): Promise<void> {
    const drop = this.view.dropIn();
    await this.introBanner();
    await drop;
    sfx.whistle(1);
    void this.fx.banner(t('KICK OFF!'), '#ffffff', 130, 280);
    this.state = 'play';
  }

  private async introBanner(): Promise<void> {
    const c = this.add.container(-GAME_W, DESIGN_H * 0.44 + layout.mid).setDepth(70);
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.35);
    g.fillRect(-GAME_W / 2, -205, GAME_W, 450);
    g.fillStyle(0x0d1b3d, 0.97);
    g.fillRect(-GAME_W / 2, -215, GAME_W, 440);
    g.fillStyle(hexNum(this.team.primary), 1);
    g.fillRect(-GAME_W / 2, -215, GAME_W, 10);
    g.fillRect(-GAME_W / 2, 215, GAME_W, 10);
    c.add(g);
    const where = this.playtest ? t('Play test') : t('{season}  ·  Level {n}', { season: this.season ? t(this.season.name) : '', n: this.index + 1 });
    c.add(this.add.text(0, -158, where.toUpperCase(), textStyle(44, '#ffcf3a')).setOrigin(0.5));
    c.add(this.add.text(0, -90, t(this.level.name), textStyle(84)).setOrigin(0.5));
    const sub = [this.level.intro && t(this.level.intro), t('at {stadium}', { stadium: this.stadium.name })].filter(Boolean).join('  ·  ');
    c.add(this.add.text(0, -22, sub, textStyle(34, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
    const items = this.level.goals.length;
    const spacing = items >= 4 ? 230 : 260;
    const x0 = -((items - 1) * spacing) / 2;
    this.level.goals.forEach((goal, i) => {
      const x = x0 + i * spacing;
      const [key, scale] = goalIcon(goal, this.lineup, 2);
      c.add(this.add.image(x - 50, 85, key).setScale(scale * 0.9));
      const n = goal.type === 'score' ? num(goal.target) : `×${num(goal.count)}`;
      c.add(this.add.text(x + 10, 85, n, textStyle(goal.type === 'score' ? 40 : 50)).setOrigin(0, 0.5));
    });
    const rules = t(this.level.moves === 1 ? '{n} move  ·  beat {time} for a speed bonus' : '{n} moves  ·  beat {time} for a speed bonus', {
      n: this.level.moves,
      time: digits(formatTime(this.times.average)),
    });
    c.add(this.add.text(0, 172, rules, textStyle(34, '#ffe066', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));

    await tweenP(this, { targets: c, x: GAME_W / 2, duration: 420, ease: 'Back.Out' });
    await delayP(this, 1700);
    await tweenP(this, { targets: c, x: GAME_W * 1.6, duration: 320, ease: 'Back.In' });
    c.destroy();
  }

  private afterMove(): void {
    if (this.engine.isComplete()) void this.win();
    else if (this.engine.isOutOfMoves()) void this.lose(false);
    else if (this.engine.isStuck()) void this.lose(true);
    else this.state = 'play';
  }

  private async win(): Promise<void> {
    this.state = 'end';
    this.endInteraction();
    const sending = this.sendRun();
    // Let the last pieces reach their goals and the last combo word clear first.
    await delayP(this, 450);
    for (let i = 0; i < 10 && this.inFlight > 0; i++) await delayP(this, 60);
    sfx.whistle(3);
    this.view.celebrate();
    await this.fx.banner(t('MATCH WON!'), '#3ddc6a', 140, 620);
    const local = scoreRun(this.engine, this.elapsed, this.times);
    await this.cashInMoves(local.movesLeft);
    await this.showSpeedRewards(local.speed, local.points + local.movesBonus);
    const { verified, unsent } = await sending;
    // The server's numbers are the ones that count; they match the game's unless something went wrong.
    const total = verified?.won ? verified.total : local.total;
    const stars = verified?.won ? verified.stars : local.stars;
    const reward = this.playtest ? null : recordWin(this.level.id, total, stars, this.elapsed, Math.random());
    sfx.win();
    this.fx.confettiRain([hexNum(this.team.primary), hexNum(this.team.secondary), 0xffcf3a, 0xffffff]);
    const { speed, movesLeft, movesBonus } = local;
    this.showResults({ win: true, total, speed, movesLeft, movesBonus, stars, reward, verified, unsent, stuck: false });
  }

  private async lose(stuck: boolean): Promise<void> {
    this.state = 'end';
    this.endInteraction();
    // The run is sent when the player leaves the results: they may still play on with Extra Moves and win.
    sfx.whistle(1, true);
    await this.fx.banner(stuck ? t('NO MOVES LEFT!') : t('OUT OF MOVES!'), '#ff6b6b', 112, 620);
    sfx.lose();
    this.showResults({ win: false, total: this.engine.score, speed: [], movesLeft: 0, movesBonus: 0, stars: 0, reward: null, verified: null, unsent: false, stuck });
  }

  /** Sends a finished run to the server, which replays it and sends back the score that counts. */
  private async sendRun(): Promise<{ verified: RunFinishResponse | null; unsent: boolean }> {
    if (this.runId === null) return { verified: null, unsent: false };
    const runId = this.runId;
    this.runId = null;
    try {
      return { verified: await api.finishRun(runId, this.engine.history, Math.round(this.elapsed * 100) / 100), unsent: false };
    } catch {
      return { verified: null, unsent: true };
    }
  }

  private endInteraction(): void {
    this.select(null);
    this.setBooster(null);
    this.view.clearHint();
    this.drag = null;
  }

  /** Each of the level's unused moves turns into points: a football is kicked from the moves dial onto the pitch. */
  private async cashInMoves(count: number): Promise<void> {
    if (count <= 0) return;
    void this.fx.banner(t(count === 1 ? '{n} MOVE LEFT!' : '{n} MOVES LEFT!', { n: count }), '#ffd43b', 104, 420);
    const d = this.hud.dial;
    const gap = Phaser.Math.Clamp(1800 / count, 70, 170);
    const cells: Pos[] = [];
    for (let r = 0; r < this.engine.rows; r++) for (let c = 0; c < this.engine.cols; c++) if (this.engine.at({ r, c })) cells.push({ r, c });
    for (let i = 0; i < count; i++) {
      const p = cells[Phaser.Math.Between(0, cells.length - 1)] ?? { r: 4, c: 4 };
      const x = this.view.cellX(p.c);
      const y = this.view.cellY(p.r);
      const color = pieceColor(this.engine.at(p)?.color ?? -1);
      this.hud.setMoves(this.engine.movesLeft - i - 1, this.level.moves);
      this.hud.setScore(this.engine.score + (i + 1) * UNUSED_MOVE_POINTS, 0);
      void this.arc('ball', { x: d.x, y: d.y }, { x, y }, { from: 0.35, peak: 0.95, to: 0.6, duration: 380, bend: (Math.random() - 0.5) * 420, spin: 400, color: 0xffe066 }).then(() => {
        this.view.knock(p);
        this.fx.burst(x, y, color, 0.9);
        this.fx.glow(x, y, color, 1.3, 320);
        this.fx.floatText(x, y - 10, `+${num(UNUSED_MOVE_POINTS)}`, 40);
        sfx.pop(Math.min(i + 1, 11));
      });
      await delayP(this, gap);
    }
    await delayP(this, 650);
  }

  /**
   * Announces each speed reward the win earned, one after another, and counts it into the score. A slower
   * win has none, and nothing is shown.
   */
  private async showSpeedRewards(rewards: SpeedReward[], base: number): Promise<void> {
    if (rewards.length === 0) return;
    const c = this.add.container(GAME_W / 2, this.boardMidY() - 54).setDepth(66).setScale(0);
    const back = this.add.graphics();
    back.fillStyle(0x000000, 0.4);
    back.fillRoundedRect(-450, -182, 900, 340, 44);
    back.fillStyle(0x0d1b3d, 0.94);
    back.fillRoundedRect(-450, -190, 900, 340, 44);
    back.lineStyle(5, 0xffffff, 0.15);
    back.strokeRoundedRect(-447, -187, 894, 334, 42);
    const title = this.add.text(0, -122, '', textStyle(66)).setOrigin(0.5);
    const detail = this.add.text(0, -52, '', textStyle(40, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5);
    const value = this.add.text(0, 55, digits('+0'), textStyle(120, '#ffe066')).setOrigin(0.5);
    c.add([back, title, detail, value]);
    const time = digits(formatTime(this.elapsed));
    let shown = 0;
    for (const [i, r] of rewards.entries()) {
      const text = SPEED_TEXT[r.tier];
      title.setText(text.title).setColor(text.color);
      detail.setText(text.detail(time, this.times));
      sfx.star(i);
      if (i === 0) await tweenP(this, { targets: c, scale: 1, duration: 300, ease: 'Back.Out' });
      else await tweenP(this, { targets: [title, detail], scale: { from: 1.3, to: 1 }, duration: 260, ease: 'Back.Out' });
      if (r.tier === 'record') {
        sfx.crowd(1.3, 2.4);
        this.fx.ring(GAME_W / 2, c.y - 122, 0xffcf3a, 2.2);
        this.fx.sparkle(GAME_W / 2, c.y - 122, 22, 0xffcf3a);
      }
      await delayP(this, 250);
      const from = shown;
      shown += r.bonus;
      let lastTick = 0;
      await new Promise<void>((resolve) => {
        this.tweens.addCounter({
          from,
          to: shown,
          duration: Math.min(1200, 400 + r.bonus / 4),
          onUpdate: (tw) => {
            const v = Math.round(tw.getValue() ?? shown);
            value.setText(`+${num(v)}`);
            this.hud.setScore(base + v, 0);
            if (this.time.now - lastTick > 70) {
              lastTick = this.time.now;
              sfx.tick();
            }
          },
          onComplete: () => resolve(),
        });
      });
      value.setText(`+${num(shown)}`);
      this.hud.setScore(base + shown, 0);
      this.fx.sparkle(GAME_W / 2, c.y + 55, 14, 0xffe066);
      sfx.coin();
      await delayP(this, i === rewards.length - 1 ? 1000 : 650);
    }
    await tweenP(this, { targets: c, alpha: 0, scale: 1.15, duration: 250 });
    c.destroy();
  }

  private showResults(r: Result): void {
    const depth = 90;
    const shade = this.add.rectangle(GAME_W / 2, layout.H / 2, GAME_W, layout.H, 0x020713, 0.72).setDepth(depth).setAlpha(0).setInteractive();
    this.tweens.add({ targets: shade, alpha: 1, duration: 300 });
    const W = 900;
    const season = r.verified?.season ?? null;
    const notes = (season ? 1 : 0) + (r.unsent ? 1 : 0);
    // A win lists match points, moves left (if any), the time and each speed reward, 80 units a row.
    const H = (r.win ? 960 + 80 * (2 + (r.movesBonus > 0 ? 1 : 0) + r.speed.length) : 820) + notes * 60;
    const c = this.add.container(GAME_W / 2, layout.H / 2 + 20).setDepth(depth + 1).setScale(0.85).setAlpha(0);
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(-W / 2, -H / 2 + 12, W, H, 48);
    g.fillStyle(0x0d1b3d, 1);
    g.fillRoundedRect(-W / 2, -H / 2, W, H, 48);
    g.fillStyle(r.win ? 0x1d6b3a : 0x6b1d2a, 1);
    g.fillRoundedRect(-W / 2, -H / 2, W, 170, { tl: 48, tr: 48, bl: 0, br: 0 });
    g.lineStyle(6, 0xffffff, 0.15);
    g.strokeRoundedRect(-W / 2 + 3, -H / 2 + 3, W - 6, H - 6, 46);
    c.add(g);
    const heading = r.win ? t('MATCH WON!') : r.stuck ? t('NO MOVES LEFT!') : t('OUT OF MOVES!');
    c.add(this.add.text(0, -H / 2 + 86, heading, textStyle(92, r.win ? '#ffcf3a' : '#ffb3b3')).setOrigin(0.5));

    let y = -H / 2 + 300;
    if (r.win) {
      [-200, 0, 200].forEach((x, i) => {
        const sy = y - (i === 1 ? 30 : 0);
        const scale = i === 1 ? 1.7 : 1.35;
        c.add(this.add.image(x, sy, 'ic-star-off').setScale(scale));
        if (i < r.stars) {
          const star = this.add.image(x, sy, 'ic-star').setScale(scale * 3.2).setAlpha(0).setAngle(-50);
          c.add(star);
          // Each star is slammed into place.
          this.time.delayedCall(450 + i * 380, () => {
            this.tweens.add({ targets: star, scale, angle: 0, duration: 240, ease: 'Cubic.In' });
            this.tweens.add({ targets: star, alpha: 1, duration: 120 });
            this.time.delayedCall(240, () => {
              this.fx.stamp(c.x + x, c.y + sy, 0xffe066, 1 + i * 0.25);
              this.tweens.add({ targets: star, scale: { from: scale * 0.82, to: scale }, duration: 320, ease: 'Back.Out', easeParams: [4] });
              this.tweens.add({ targets: c, y: { from: c.y + 8 + i * 4, to: c.y }, duration: 260, ease: 'Back.Out' });
              sfx.star(i);
            });
          });
        }
      });
      y += 190;
    } else {
      c.add(this.add.text(0, y - 60, t('So close! Goals left:'), textStyle(44, '#ffffff', { font: FONT_BODY, strokeThickness: 0 })).setOrigin(0.5));
      const left = this.engine.goals.filter((gs) => gs.progress < gs.target);
      const spacing = 230;
      left.forEach((gs, i) => {
        const x = -((left.length - 1) * spacing) / 2 + i * spacing;
        const [key, scale] = goalIcon(gs.goal, this.lineup, 2);
        c.add(this.add.image(x - 45, y + 50, key).setScale(scale * 0.9));
        const remaining = gs.target - gs.progress;
        c.add(this.add.text(x + 15, y + 50, num(remaining), textStyle(48)).setOrigin(0, 0.5));
      });
      y += 170;
    }

    // The rows slide in one after another.
    let rows = 0;
    const row = (labelText: string, value: string, size = 46, color = '#ffffff', labelColor = '#9fc3ff'): Phaser.GameObjects.Text => {
      const left = this.add.text(-W / 2 + 90, y, labelText, textStyle(size, labelColor, { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0, 0.5);
      const right = this.add.text(W / 2 - 90, y, value, textStyle(size, color)).setOrigin(1, 0.5);
      const delay = 300 + rows++ * 90;
      for (const [t, from] of [
        [left, -60],
        [right, 60],
      ] as const) {
        t.setAlpha(0);
        this.tweens.add({ targets: t, x: { from: t.x + from, to: t.x }, alpha: 1, duration: 260, delay, ease: 'Cubic.Out' });
      }
      c.add([left, right]);
      y += size + 34;
      return right;
    };
    row(t('Match points'), num(this.engine.score));
    if (r.movesBonus > 0) row(t('Moves left ×{n}', { n: r.movesLeft }), `+${num(r.movesBonus)}`, 46, '#9be7ff');
    if (r.win) row(t('Your time'), digits(formatTime(this.elapsed)));
    for (const s of r.speed) {
      const text = SPEED_TEXT[s.tier];
      row(text.row, `+${num(s.bonus)}`, 46, text.color, s.tier === 'record' ? text.color : undefined);
    }
    const line = this.add.graphics();
    line.fillStyle(0xffffff, 0.15);
    line.fillRect(-W / 2 + 80, y - 30, W - 160, 4);
    c.add(line);
    y += 10;
    const total = row(t('Total'), num(r.total), 60, '#ffe066');
    if (r.win && r.total > 0)
      this.tweens.addCounter({
        from: 0,
        to: r.total,
        delay: 300 + rows * 90,
        duration: 700,
        ease: 'Cubic.Out',
        onUpdate: (tw) => total.setText(num(Math.round(tw.getValue() ?? r.total))),
        onComplete: () => {
          total.setText(num(r.total));
          this.tweens.add({ targets: total, scale: { from: 1.25, to: 1 }, duration: 300, ease: 'Back.Out' });
        },
      });
    if (r.reward?.newBest || r.verified?.newBest) {
      const best = this.add.text(W / 2 - 90, y - 50, t('NEW BEST!'), textStyle(32, '#3ddc6a')).setOrigin(1, 0.5);
      c.add(best);
      this.tweens.add({ targets: best, scale: 1.12, duration: 450, yoyo: true, repeat: -1 });
    }
    if (season) {
      const text = t('{season}: {points} points  ·  #{rank}', {
        season: this.season ? t(this.season.name) : t('Season'),
        points: season.points,
        rank: num(season.rank, { useGrouping: false }),
      });
      c.add(this.add.text(0, y, text, textStyle(38, '#ffcf3a', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
      y += 60;
    }
    if (r.unsent) {
      c.add(this.add.text(0, y, t("Couldn't reach the server: this one isn't in the season table."), textStyle(30, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
      y += 60;
    }

    if (r.reward) {
      y += 30;
      const items: { icon: string; text: string; x: number }[] = [{ icon: 'ic-coin', text: `+${num(r.reward.coins)}`, x: r.reward.gift ? -220 : 0 }];
      const gift = BOOSTERS.find((b) => b.id === r.reward!.gift);
      if (gift) items.push({ icon: gift.icon, text: t('+1 {booster}', { booster: gift.name }), x: 40 });
      items.forEach((it, i) => {
        const x = it.x;
        const icon = this.add.image(x - 60, y, it.icon).setScale(it.icon === 'ic-coin' ? 0.9 : 0.8);
        const txt = this.add.text(x - 5, y, it.text, textStyle(44, '#ffe066')).setOrigin(0, 0.5);
        c.add([icon, txt]);
        this.time.delayedCall(1500 + i * 250, () => {
          this.tweens.add({ targets: icon, scale: { from: icon.scale * 1.5, to: icon.scale }, duration: 300, ease: 'Back.Out' });
          sfx.coin();
        });
      });
      y += 110;
    }

    const buttons: { label: string; texture: string; onClick: () => void }[] = [];
    const next = this.season?.levels[this.index + 1];
    const again = (): void => {
      void this.sendRun();
      goTo(this, 'Game', this.data_);
    };
    if (r.win) {
      if (next && !this.playtest) buttons.push({ label: t('NEXT'), texture: 'btn-green', onClick: () => goTo(this, 'Squad', { levelId: next.id }) });
      buttons.push({ label: t('REPLAY'), texture: 'btn-blue', onClick: again });
    } else {
      buttons.push({ label: t('RETRY'), texture: 'btn-green', onClick: again });
      if (save.boosters.moves > 0 && !r.stuck) {
        buttons.push({
          label: t('+5 MOVES'),
          texture: 'btn-gold',
          onClick: () => {
            shade.destroy();
            c.destroy();
            this.continueWithExtraMoves();
          },
        });
      }
    }
    buttons.push({
      label: t('MAP'),
      texture: 'btn-navy',
      onClick: () => {
        void this.sendRun();
        goTo(this, 'Map', r.win ? { won: this.level.id } : {});
      },
    });
    const by = H / 2 - 120;
    const bw = buttons.length === 3 ? 270 : 360;
    buttons.forEach((b, i) => {
      const x = -((buttons.length - 1) * (bw + 20)) / 2 + i * (bw + 20);
      const btn = new Button(this, x, by, { texture: b.texture, label: b.label, fontSize: 48, width: bw, onClick: b.onClick });
      c.add(btn);
      btn.setScale(0);
      this.tweens.add({ targets: btn, scale: 1, duration: 320, delay: 420 + i * 90, ease: 'Back.Out' });
    });

    this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 380, ease: 'Back.Out' });
  }

  /** Out of moves, the player spends an Extra Moves booster and plays on (a win still counts for the season). */
  private continueWithExtraMoves(): void {
    save.boosters.moves = Math.max(0, save.boosters.moves - 1);
    persist();
    this.engine.addMoves(5);
    this.showMoves();
    this.refreshBoosters();
    sfx.booster();
    sfx.whistle(1);
    void this.fx.banner(t('+5 MOVES'), '#3ddc6a', 130, 300);
    this.state = 'play';
  }

  // ---------------------------------------------------------------- input

  private onDown(p: Phaser.Input.Pointer): void {
    sfx.unlock();
    if (this.state !== 'play') return;
    const cell = this.view.cellAt(p.x, p.y);
    if (!cell) return;
    this.noteActivity();
    if (this.booster === 'card') {
      void this.useCard(cell);
      return;
    }
    if (this.selected && manhattan(this.selected, cell) === 1) {
      const a = this.selected;
      this.select(null);
      if (this.booster === 'sub') void this.useSub(a, cell);
      else void this.trySwap(a, cell);
      return;
    }
    if (this.engine.at(cell)?.frozen) {
      this.view.nudge(cell);
      return;
    }
    const wasSelected = !!this.selected && samePos(this.selected, cell);
    if (!wasSelected) {
      this.select(cell);
      sfx.select();
    }
    this.drag = { p: cell, x: p.x, y: p.y, wasSelected };
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (!this.drag || this.state !== 'play' || !p.isDown) return;
    const dx = p.x - this.drag.x;
    const dy = p.y - this.drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < this.place.cell * 0.32) {
      this.view.lean(dx, dy);
      return;
    }
    const a = this.drag.p;
    const b = Math.abs(dx) > Math.abs(dy) ? { r: a.r, c: a.c + Math.sign(dx) } : { r: a.r + Math.sign(dy), c: a.c };
    this.drag = null;
    this.select(null);
    if (!this.engine.isCell(b)) return;
    if (this.booster === 'sub') void this.useSub(a, b);
    else void this.trySwap(a, b);
  }

  private onUp(): void {
    if (this.drag?.wasSelected) this.select(null);
    this.view.release();
    this.drag = null;
  }

  private select(p: Pos | null): void {
    this.selected = p;
    this.view.select(p);
  }

  private noteActivity(): void {
    this.idleMs = 0;
    this.nextHintAt = 5000;
    this.view.clearHint();
  }

  // ---------------------------------------------------------------- moves and boosters

  private async trySwap(a: Pos, b: Pos): Promise<void> {
    this.state = 'busy';
    const res = this.engine.trySwap(a, b);
    if (res.valid) {
      this.showMoves();
      await this.playSteps(res.steps);
    } else await this.view.invalid(a, b);
    this.afterMove();
  }

  private showMoves(): void {
    if (this.hud.setMoves(this.engine.movesLeft, this.level.moves)) sfx.tick();
  }

  private onBooster(id: BoosterId): void {
    if (this.state !== 'play') return;
    if (save.boosters[id] <= 0) {
      sfx.invalid();
      this.toast(t('None left. Win levels to earn more!'));
      return;
    }
    this.noteActivity();
    if (id === 'moves') {
      void this.useExtraMoves();
      return;
    }
    this.setBooster(this.booster === id ? null : id);
  }

  private setBooster(id: BoosterId | null): void {
    this.booster = id;
    this.select(null);
    this.boosterHint?.destroy();
    this.boosterHint = undefined;
    if (id) {
      sfx.booster();
      const msg = id === 'card' ? t('Tap a player, a stone or the bus') : t('Tap two neighbours to swap them');
      this.boosterHint = this.add.text(GAME_W / 2, this.place.y - 42, msg, textStyle(40, '#ffe066')).setOrigin(0.5).setDepth(40);
      this.tweens.add({ targets: this.boosterHint, alpha: 0.5, duration: 500, yoyo: true, repeat: -1 });
    }
    this.refreshBoosters();
  }

  private consume(id: BoosterId): void {
    save.boosters[id] = Math.max(0, save.boosters[id] - 1);
    persist();
    this.refreshBoosters();
  }

  private async useCard(p: Pos): Promise<void> {
    const tile = this.engine.at(p);
    if (!this.engine.blockAt(p) && (!tile || tile.kind === 'ball')) {
      sfx.invalid();
      return;
    }
    this.state = 'busy';
    this.consume('card');
    this.setBooster(null);
    await this.view.redCard(p);
    await this.playSteps(this.engine.smash(p).steps);
    this.afterMove();
  }

  private async useSub(a: Pos, b: Pos): Promise<void> {
    const res = this.engine.forceSwap(a, b);
    if (!res.valid) {
      this.view.nudge(this.engine.at(a)?.frozen ? a : b);
      return;
    }
    this.state = 'busy';
    this.consume('sub');
    this.setBooster(null);
    await this.playSteps(res.steps);
    this.afterMove();
  }

  private async useExtraMoves(): Promise<void> {
    this.consume('moves');
    this.engine.addMoves(5);
    sfx.booster();
    const d = this.hud.dial;
    const plus = this.add.text(780, this.place.boosterY, digits('+5'), textStyle(72, '#3ddc6a')).setOrigin(0.5).setDepth(60);
    await tweenP(this, { targets: plus, x: d.x, y: d.y, scale: 0.7, duration: 600, ease: 'Cubic.InOut' });
    plus.destroy();
    this.showMoves();
    this.fx.ring(d.x, d.y, 0x3ddc6a, 1.5);
    this.fx.sparkle(d.x, d.y, 8, 0x3ddc6a);
  }

  private toast(msg: string): void {
    const t = this.add.text(GAME_W / 2, this.place.boosterY - 150, msg, textStyle(40, '#ffffff')).setOrigin(0.5).setDepth(60).setAlpha(0);
    this.tweens.chain({
      targets: t,
      tweens: [
        { alpha: 1, y: this.place.boosterY - 170, duration: 200 },
        { alpha: 0, duration: 300, delay: 1300 },
      ],
      onComplete: () => t.destroy(),
    });
  }

  // ---------------------------------------------------------------- step playback

  private async playSteps(steps: Step[]): Promise<void> {
    for (const step of steps) {
      if (step.kind === 'clear' || step.kind === 'goal') {
        this.hud.setScore(step.score);
        this.goalsDue = step.goals;
        this.hud.expect(step.goals);
      }
      await this.view.play(step);
      this.settleGoals();
    }
  }

  /** Brings the goal counters up to date once nothing is on its way to them. */
  private settleGoals(): void {
    if (this.inFlight > 0 || !this.goalsDue) return;
    this.hud.setGoals(this.goalsDue);
    this.goalsDue = null;
  }

  /** A collected piece flies up to its goal from where it burst, or a football from the net. */
  private flyToGoal(r: RemovedTile): void {
    const gi = this.hud.goalIndexFor(r);
    if (gi < 0) return;
    const x = this.view.cellX(r.pos.c);
    if (r.kind === 'ball') this.fly('ic-ball', x, this.view.y + this.view.height + 64, 0.9, gi, 0xffffff);
    else this.fly(goalIcon({ type: 'collect', color: r.color, count: 0 }, this.lineup)[0], x, this.view.cellY(r.pos.r), 0.7, gi, pieceColor(r.color));
  }

  /** A cleared obstacle's icon flies up to its goal. A bus starts from the middle of its three cells. */
  private flyHitToGoal(h: Hit): void {
    const gi = this.hud.goalIndexForHit(h);
    if (gi < 0) return;
    const x = this.view.cellX(h.pos.c) + (h.type === 'bus' ? this.place.cell : 0);
    this.fly(`ic-${h.type}`, x, this.view.cellY(h.pos.r), 0.8, gi, h.type === 'bus' ? 0xffc21a : 0xbfeaff);
  }

  private fly(key: string, x: number, y: number, scale: number, gi: number, color: number): void {
    const to = this.hud.goalPos(gi);
    // Pieces that burst together leave one after another and spread out on the way.
    const wait = 90 + Math.min(this.inFlight, 14) * 28;
    const side = x < GAME_W / 2 ? -1 : 1;
    this.inFlight++;
    this.time.delayedCall(wait, () => {
      void this.arc(key, { x, y }, to, { from: scale * 0.6, peak: scale * 1.12, to: 0.45, duration: 560, bend: side * (120 + Math.random() * 130), spin: 0, color }).then(() => {
        this.inFlight--;
        this.hud.arrive(gi);
        this.fx.sparkle(to.x, to.y, 4, color);
        sfx.collect();
        this.settleGoals();
      });
    });
  }

  /** Something flies in a curve from one place to another, off slowly and in fast, leaving sparks behind. */
  private arc(
    key: string,
    from: { x: number; y: number },
    to: { x: number; y: number },
    o: { from: number; peak: number; to: number; duration: number; bend: number; spin: number; color: number },
  ): Promise<void> {
    const img = this.add.image(from.x, from.y, key).setScale(o.from).setDepth(55);
    const mx = Phaser.Math.Clamp((from.x + to.x) / 2 + o.bend, 60, GAME_W - 60);
    // Dips away from where it is going first, like a piece being picked up.
    const my = from.y + (to.y - from.y) * 0.2 - Math.sign(to.y - from.y) * 60;
    let since = 0;
    return new Promise((resolve) => {
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: o.duration,
        onUpdate: (tw) => {
          const k = tw.getValue() ?? 0;
          const t = k * k * (1.9 - 0.9 * k);
          const u = 1 - t;
          img.setPosition(u * u * from.x + 2 * u * t * mx + t * t * to.x, u * u * from.y + 2 * u * t * my + t * t * to.y);
          img.setScale(k < 0.35 ? Phaser.Math.Linear(o.from, o.peak, Phaser.Math.Easing.Back.Out(k / 0.35)) : Phaser.Math.Linear(o.peak, o.to, (k - 0.35) / 0.65));
          img.setAngle(o.spin * k);
          if (this.time.now - since > 26) {
            since = this.time.now;
            this.fx.trail(img.x, img.y, o.color);
          }
        },
        onComplete: () => {
          img.destroy();
          resolve();
        },
      });
    });
  }

  // ---------------------------------------------------------------- pause

  private openPause(): void {
    if (this.state === 'end' || this.state === 'intro') return;
    this.scene.launch('Pause', this.data_);
    this.scene.pause();
  }

  private autoPause(): void {
    if (this.scene.isActive() && (this.state === 'play' || this.state === 'busy')) this.openPause();
  }
}
