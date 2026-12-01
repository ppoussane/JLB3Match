import Phaser from 'phaser';
import { hexNum } from '../art/canvas';
import { type Lineup, buildBoardTextures, ensureLineupTextures, ensureStadiumTexture } from '../art/textures';
import { sfx } from '../audio/sfx';
import { BOARD_PAD, CELL, FONT_BODY, GAME_W, textStyle } from '../config';
import type { RunFinishResponse, SeasonDef, StadiumDef, TeamDef } from '../content/types';
import { Match3, type SpeedReward, type SpeedTier, UNUSED_MOVE_POINTS, manhattan, samePos } from '../core/match3';
import { scoreRun } from '../core/replay';
import type { Hit, LevelDef, Pos, RemovedTile, SpeedTimes, Step } from '../core/types';
import { BoardView } from '../game/BoardView';
import { Effects, pieceColor } from '../game/Effects';
import { Hud, goalIcon } from '../game/Hud';
import { api } from '../state/api';
import { content, contentOnline, findLevel, homeStadium, pitchFor, teamById, venueFor } from '../state/content';
import { type BoosterId, type LevelReward, lineupFor, persist, recordWin, save, signedIn, speedTimesFor } from '../state/save';
import { DESIGN_H, layout, syncLayout } from '../ui/layout';
import { Button, delayP, fadeIn, formatTime, goTo, tweenP } from '../ui/ui';

// Design positions (1080x1920). create() moves them to fit the real screen: see ui/layout.ts.
const DESIGN_BOARD_Y = 470;
const DESIGN_BOOSTER_Y = 1690;

type State = 'intro' | 'play' | 'busy' | 'end';

const BOOSTERS: { id: BoosterId; icon: string; label: string; name: string; x: number }[] = [
  { id: 'card', icon: 'ic-card', label: 'Red Card', name: 'Red Card', x: 300 },
  { id: 'sub', icon: 'ic-sub', label: 'Substitution', name: 'Substitution', x: 540 },
  { id: 'moves', icon: 'ic-moves-plus', label: '+5 moves', name: 'Extra Moves', x: 780 },
];

/** How each speed reward is announced when a level is won, and its row on the results. */
const SPEED_TEXT: Record<SpeedTier, { title: string; row: string; color: string; detail: (time: string, times: SpeedTimes) => string }> = {
  average: { title: 'FASTER THAN AVERAGE!', row: 'Faster than average', color: '#5be37f', detail: (t, x) => `Your time ${t}  ·  average ${formatTime(x.average)}` },
  top10: { title: 'TOP 10%!', row: 'Top 10% of players', color: '#7fd0ff', detail: () => 'Faster than 90% of players' },
  record: { title: 'NEW RECORD!', row: 'New record', color: '#ffcf3a', detail: (t, x) => `Your time ${t}  ·  old record ${formatTime(x.record)}` },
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
  /** Top bar offset, board position and booster row for this screen's shape. */
  private topY = 0;
  private boardX = 0;
  private boardY = DESIGN_BOARD_Y;
  private boosterY = DESIGN_BOOSTER_Y;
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
    this.elapsed = 0;
    this.runId = null;
    this.idleMs = 0;
    this.nextHintAt = 5000;
    this.selected = null;
    this.drag = null;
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
    const L = syncLayout(this);
    this.topY = L.top;
    this.boardX = (GAME_W - this.level.cols * CELL) / 2;
    this.boardY = DESIGN_BOARD_Y + L.mid;
    this.boosterY = DESIGN_BOOSTER_Y + L.bottom;
    fadeIn(this);
    this.team = teamById(save.team);
    this.lineup = { team: this.team, players: lineupFor(this.team, this.level.colors) };
    this.stadium = this.playtest ? homeStadium(this.team) : venueFor(this.season, this.index, this.team);
    ensureLineupTextures(this, this.lineup);
    const bg = ensureStadiumTexture(this, this.stadium, this.team);
    this.add.image(0, 0, bg).setOrigin(0);
    const pitch = this.playtest ? (this.data_.pitch ?? pitchFor(undefined)) : pitchFor(this.season);
    buildBoardTextures(this, this.level, this.boardX, this.boardY, bg, pitch);
    this.add.image(this.boardX, this.boardY, 'board-base').setOrigin(0).setDepth(2);
    this.add.image(0, 0, 'board-over').setOrigin(0).setDepth(11);
    if (this.level.goals.some((g) => g.type === 'balls')) {
      this.add.image(GAME_W / 2, this.boardY + this.level.rows * CELL + BOARD_PAD - 4, 'goalnet').setOrigin(0.5, 0).setDepth(11.5);
    }
    this.fx = new Effects(this);
    this.buildTopBar();
    void this.begin();
  }

  /** Gets a board from the server when the run counts for the season, otherwise makes one here. */
  private async begin(): Promise<void> {
    let seed = (Date.now() ^ Math.imul(this.level.id, 2654435761)) >>> 0;
    this.times = speedTimesFor(this.level);
    if (!this.playtest && signedIn() && contentOnline) {
      const wait = this.add.text(GAME_W / 2, this.boardY + 4.5 * CELL, 'Getting the pitch ready…', textStyle(44)).setOrigin(0.5).setDepth(40);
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
    this.view = new BoardView(this, this.engine, this.lineup, this.fx, this.boardX, this.boardY);
    this.hud = new Hud(this, this.level, this.lineup, this.topY);
    this.buildBoosters();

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
    if (this.state !== 'play') return;
    // The clock only runs while it's the player's turn, so long cascades don't cost them time.
    this.elapsed += delta / 1000;
    this.hud.setClock(this.elapsed, this.times);
    if (this.booster) return;
    this.idleMs += delta;
    if (this.idleMs > this.nextHintAt) {
      this.nextHintAt += 3500;
      const hint = this.engine.findHint();
      if (hint) this.view.showHint(hint[0], hint[1]);
    }
  }

  // ---------------------------------------------------------------- layout

  private buildTopBar(): void {
    new Button(this, 92, 84 + this.topY, { texture: 'rbtn', icon: 'ic-pause', iconScale: 0.85, onClick: () => this.openPause() }).setDepth(30);
    const sound = new Button(this, GAME_W - 92, 84 + this.topY, {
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
    const title = this.playtest ? 'PLAY TEST' : `LEVEL ${this.index + 1}`;
    this.add.text(GAME_W / 2, 56 + this.topY, title, textStyle(46, '#ffcf3a')).setOrigin(0.5).setDepth(30);
    this.add
      .text(GAME_W / 2, 104 + this.topY, this.level.name, textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 6 }))
      .setOrigin(0.5)
      .setDepth(30);
  }

  private buildBoosters(): void {
    for (const b of BOOSTERS) {
      const ring = this.add.image(b.x, this.boosterY, 'sel').setScale(1.35).setDepth(29).setVisible(false);
      this.tweens.add({ targets: ring, alpha: 0.35, scale: 1.45, duration: 450, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      this.boosterRings.set(b.id, ring);
      const btn = new Button(this, b.x, this.boosterY, { texture: 'rbtn-big', icon: b.icon, onClick: () => this.onBooster(b.id) }).setDepth(30);
      const badgeBg = this.add.circle(b.x + 58, this.boosterY - 58, 28, 0xff4d5a).setStrokeStyle(5, 0xffffff).setDepth(31);
      const badge = this.add.text(b.x + 58, this.boosterY - 60, '', textStyle(34, '#ffffff', { strokeThickness: 4 })).setOrigin(0.5).setDepth(32);
      this.add
        .text(b.x, this.boosterY + 104, b.label, textStyle(32, '#ffffff', { font: FONT_BODY, strokeThickness: 6 }))
        .setOrigin(0.5)
        .setDepth(30);
      this.boosterUi.set(b.id, { btn, badge, badgeBg });
    }
    this.refreshBoosters();
  }

  private refreshBoosters(): void {
    for (const [id, ui] of this.boosterUi) {
      const n = save.boosters[id];
      ui.badge.setText(n > 0 ? String(n) : '0');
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
    void this.fx.banner('KICK OFF!', '#ffffff', 130, 280);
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
    const where = this.playtest ? 'Play test' : `${this.season?.name ?? ''}  ·  Level ${this.index + 1}`;
    c.add(this.add.text(0, -158, where.toUpperCase(), textStyle(44, '#ffcf3a')).setOrigin(0.5));
    c.add(this.add.text(0, -90, this.level.name, textStyle(84)).setOrigin(0.5));
    const sub = [this.level.intro, `at ${this.stadium.name}`].filter(Boolean).join('  ·  ');
    c.add(this.add.text(0, -22, sub, textStyle(34, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
    const items = this.level.goals.length;
    const spacing = items >= 4 ? 230 : 260;
    const x0 = -((items - 1) * spacing) / 2;
    this.level.goals.forEach((goal, i) => {
      const x = x0 + i * spacing;
      const [key, scale] = goalIcon(goal, this.lineup, 2);
      c.add(this.add.image(x - 50, 85, key).setScale(scale * 0.9));
      const n = goal.type === 'score' ? goal.target.toLocaleString('en-US') : `×${goal.count}`;
      c.add(this.add.text(x + 10, 85, n, textStyle(goal.type === 'score' ? 40 : 50)).setOrigin(0, 0.5));
    });
    const rules = `${this.level.moves} moves  ·  beat ${formatTime(this.times.average)} for a speed bonus`;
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
    await delayP(this, 450); // let the last combo word clear first
    sfx.whistle(3);
    await this.fx.banner('MATCH WON!', '#3ddc6a', 140, 520);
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
    await this.fx.banner(stuck ? 'NO MOVES LEFT!' : 'OUT OF MOVES!', '#ff6b6b', 112, 620);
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

  /** Each of the level's unused moves turns into points: a spark flies from the moves dial onto the board. */
  private async cashInMoves(count: number): Promise<void> {
    if (count <= 0) return;
    void this.fx.banner(`${count} MOVES LEFT!`, '#ffe066', 104, 420);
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
      const spark = this.add.image(d.x, d.y, 'p-star').setTint(0xffe066).setBlendMode(Phaser.BlendModes.ADD).setScale(0.8).setDepth(60);
      this.tweens.add({
        targets: spark,
        x,
        y,
        scale: 0.45,
        angle: 240,
        duration: 320,
        ease: 'Cubic.In',
        onComplete: () => {
          spark.destroy();
          this.fx.burst(x, y, color, 0.9);
          this.fx.glow(x, y, color, 1.3, 320);
          this.fx.floatText(x, y - 10, `+${UNUSED_MOVE_POINTS.toLocaleString('en-US')}`, 40);
          sfx.pop(Math.min(i + 1, 11));
        },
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
    const c = this.add.container(GAME_W / 2, this.boardY + 4 * CELL).setDepth(66).setScale(0);
    const back = this.add.graphics();
    back.fillStyle(0x000000, 0.4);
    back.fillRoundedRect(-450, -182, 900, 340, 44);
    back.fillStyle(0x0d1b3d, 0.94);
    back.fillRoundedRect(-450, -190, 900, 340, 44);
    back.lineStyle(5, 0xffffff, 0.15);
    back.strokeRoundedRect(-447, -187, 894, 334, 42);
    const title = this.add.text(0, -122, '', textStyle(66)).setOrigin(0.5);
    const detail = this.add.text(0, -52, '', textStyle(40, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5);
    const value = this.add.text(0, 55, '+0', textStyle(120, '#ffe066')).setOrigin(0.5);
    c.add([back, title, detail, value]);
    const time = formatTime(this.elapsed);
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
            value.setText(`+${v.toLocaleString('en-US')}`);
            this.hud.setScore(base + v, 0);
            if (this.time.now - lastTick > 70) {
              lastTick = this.time.now;
              sfx.tick();
            }
          },
          onComplete: () => resolve(),
        });
      });
      value.setText(`+${shown.toLocaleString('en-US')}`);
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
    const heading = r.win ? 'MATCH WON!' : r.stuck ? 'NO MOVES LEFT!' : 'OUT OF MOVES!';
    c.add(this.add.text(0, -H / 2 + 86, heading, textStyle(92, r.win ? '#ffcf3a' : '#ffb3b3')).setOrigin(0.5));

    let y = -H / 2 + 300;
    if (r.win) {
      [-200, 0, 200].forEach((x, i) => {
        const sy = y - (i === 1 ? 30 : 0);
        const scale = i === 1 ? 1.7 : 1.35;
        c.add(this.add.image(x, sy, 'ic-star-off').setScale(scale));
        if (i < r.stars) {
          const star = this.add.image(x, sy, 'ic-star').setScale(0);
          c.add(star);
          this.time.delayedCall(450 + i * 380, () => {
            this.tweens.add({ targets: star, scale, duration: 380, ease: 'Back.Out' });
            this.fx.sparkle(c.x + x, c.y + sy, 10, 0xffe066);
            sfx.star(i);
          });
        }
      });
      y += 190;
    } else {
      c.add(this.add.text(0, y - 60, 'So close! Goals left:', textStyle(44, '#ffffff', { font: FONT_BODY, strokeThickness: 0 })).setOrigin(0.5));
      const left = this.engine.goals.filter((gs) => gs.progress < gs.target);
      const spacing = 230;
      left.forEach((gs, i) => {
        const x = -((left.length - 1) * spacing) / 2 + i * spacing;
        const [key, scale] = goalIcon(gs.goal, this.lineup, 2);
        c.add(this.add.image(x - 45, y + 50, key).setScale(scale * 0.9));
        const remaining = gs.target - gs.progress;
        c.add(this.add.text(x + 15, y + 50, remaining.toLocaleString('en-US'), textStyle(48)).setOrigin(0, 0.5));
      });
      y += 170;
    }

    const row = (labelText: string, value: string, size = 46, color = '#ffffff', labelColor = '#9fc3ff'): void => {
      c.add(this.add.text(-W / 2 + 90, y, labelText, textStyle(size, labelColor, { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0, 0.5));
      c.add(this.add.text(W / 2 - 90, y, value, textStyle(size, color)).setOrigin(1, 0.5));
      y += size + 34;
    };
    row('Match points', this.engine.score.toLocaleString('en-US'));
    if (r.movesBonus > 0) row(`Moves left ×${r.movesLeft}`, `+${r.movesBonus.toLocaleString('en-US')}`, 46, '#9be7ff');
    if (r.win) row('Your time', formatTime(this.elapsed));
    for (const s of r.speed) {
      const text = SPEED_TEXT[s.tier];
      row(text.row, `+${s.bonus.toLocaleString('en-US')}`, 46, text.color, s.tier === 'record' ? text.color : undefined);
    }
    const line = this.add.graphics();
    line.fillStyle(0xffffff, 0.15);
    line.fillRect(-W / 2 + 80, y - 30, W - 160, 4);
    c.add(line);
    y += 10;
    row('Total', r.total.toLocaleString('en-US'), 60, '#ffe066');
    if (r.reward?.newBest || r.verified?.newBest) {
      const best = this.add.text(W / 2 - 90, y - 50, 'NEW BEST!', textStyle(32, '#3ddc6a')).setOrigin(1, 0.5);
      c.add(best);
      this.tweens.add({ targets: best, scale: 1.12, duration: 450, yoyo: true, repeat: -1 });
    }
    if (season) {
      const text = `${this.season?.name ?? 'Season'}: ${season.points.toLocaleString('en-US')} points  ·  #${season.rank}`;
      c.add(this.add.text(0, y, text, textStyle(38, '#ffcf3a', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
      y += 60;
    }
    if (r.unsent) {
      c.add(this.add.text(0, y, "Couldn't reach the server: this one isn't in the season table.", textStyle(30, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
      y += 60;
    }

    if (r.reward) {
      y += 30;
      const items: { icon: string; text: string; x: number }[] = [{ icon: 'ic-coin', text: `+${r.reward.coins}`, x: r.reward.gift ? -220 : 0 }];
      const gift = BOOSTERS.find((b) => b.id === r.reward!.gift);
      if (gift) items.push({ icon: gift.icon, text: `+1 ${gift.name}`, x: 40 });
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
      if (next && !this.playtest) buttons.push({ label: 'NEXT', texture: 'btn-green', onClick: () => goTo(this, 'Squad', { levelId: next.id }) });
      buttons.push({ label: 'REPLAY', texture: 'btn-blue', onClick: again });
    } else {
      buttons.push({ label: 'RETRY', texture: 'btn-green', onClick: again });
      if (save.boosters.moves > 0 && !r.stuck) {
        buttons.push({
          label: '+5 MOVES',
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
      label: 'MAP',
      texture: 'btn-navy',
      onClick: () => {
        void this.sendRun();
        goTo(this, 'Map');
      },
    });
    const by = H / 2 - 120;
    const bw = buttons.length === 3 ? 270 : 360;
    buttons.forEach((b, i) => {
      const x = -((buttons.length - 1) * (bw + 20)) / 2 + i * (bw + 20);
      c.add(new Button(this, x, by, { texture: b.texture, label: b.label, fontSize: 48, width: bw, onClick: b.onClick }));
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
    void this.fx.banner('+5 MOVES', '#3ddc6a', 130, 300);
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
    if (Math.max(Math.abs(dx), Math.abs(dy)) < CELL * 0.32) return;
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
      this.toast('None left. Win levels to earn more!');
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
      const msg = id === 'card' ? 'Tap a player, a stone or the bus' : 'Tap two neighbours to swap them';
      this.boosterHint = this.add.text(GAME_W / 2, this.boardY - 42, msg, textStyle(40, '#ffe066')).setOrigin(0.5).setDepth(40);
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
    const t = this.engine.at(p);
    if (!this.engine.blockAt(p) && (!t || t.kind === 'ball')) {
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
    const t = this.add.text(780, this.boosterY, '+5', textStyle(72, '#3ddc6a')).setOrigin(0.5).setDepth(60);
    await tweenP(this, { targets: t, x: d.x, y: d.y, scale: 0.7, duration: 600, ease: 'Cubic.InOut' });
    t.destroy();
    this.showMoves();
    this.fx.ring(d.x, d.y, 0x3ddc6a, 1.5);
    this.fx.sparkle(d.x, d.y, 8, 0x3ddc6a);
  }

  private toast(msg: string): void {
    const t = this.add.text(GAME_W / 2, this.boosterY - 150, msg, textStyle(40, '#ffffff')).setOrigin(0.5).setDepth(60).setAlpha(0);
    this.tweens.chain({
      targets: t,
      tweens: [
        { alpha: 1, y: this.boosterY - 170, duration: 200 },
        { alpha: 0, duration: 300, delay: 1300 },
      ],
      onComplete: () => t.destroy(),
    });
  }

  // ---------------------------------------------------------------- step playback

  private async playSteps(steps: Step[]): Promise<void> {
    for (const step of steps) {
      if (step.kind === 'clear' || step.kind === 'goal') this.scoreStep(step);
      await this.view.play(step);
    }
  }

  private scoreStep(step: Extract<Step, { kind: 'clear' | 'goal' }>): void {
    this.hud.setScore(step.score);
    const perGoal = new Map<number, number>();
    let flown = 0;
    for (const r of step.removed) {
      const gi = this.hud.goalIndexFor(r);
      if (gi < 0) continue;
      const count = perGoal.get(gi) ?? 0;
      if (count >= 8) continue;
      perGoal.set(gi, count + 1);
      const delay = step.kind === 'goal' ? 450 : r.wave * 140 + 120 + flown * 30;
      this.flyToGoal(r, gi, delay, step.kind === 'goal');
      flown++;
    }
    if (step.kind === 'clear') {
      for (const h of step.hits ?? []) {
        const gi = this.hud.goalIndexForHit(h);
        if (gi < 0) continue;
        this.flyHitToGoal(h, gi, h.wave * 140 + 260 + flown * 30);
        flown++;
      }
    }
    const goals = step.goals;
    this.time.delayedCall((step.kind === 'goal' ? 1000 : 680) + flown * 30, () => this.hud.setGoals(goals));
  }

  private flyToGoal(r: RemovedTile, gi: number, delay: number, fromNet: boolean): void {
    const fx = this.view.cellX(r.pos.c);
    const fy = fromNet ? this.view.y + this.view.height + 64 : this.view.cellY(r.pos.r);
    const [key] = r.kind === 'ball' ? ['ic-ball'] : goalIcon({ type: 'collect', color: r.color, count: 0 }, this.lineup);
    this.fly(key, fx, fy, r.kind === 'ball' ? 0.9 : 0.62, gi, delay);
  }

  /** A cleared obstacle's icon flies up to its goal. A bus starts from the middle of its three cells. */
  private flyHitToGoal(h: Hit, gi: number, delay: number): void {
    const fx = this.view.cellX(h.pos.c) + (h.type === 'bus' ? CELL : 0);
    this.fly(`ic-${h.type}`, fx, this.view.cellY(h.pos.r), 0.8, gi, delay);
  }

  private fly(key: string, fx: number, fy: number, scale: number, gi: number, delay: number): void {
    const to = this.hud.goalPos(gi);
    this.time.delayedCall(delay, () => {
      const img = this.add.image(fx, fy, key).setScale(scale).setDepth(55);
      this.tweens.add({ targets: img, x: to.x, duration: 540, ease: 'Sine.InOut' });
      this.tweens.add({
        targets: img,
        y: to.y,
        scale: 0.45,
        duration: 540,
        ease: 'Back.In',
        onComplete: () => {
          img.destroy();
          this.hud.bump(gi);
          this.fx.sparkle(to.x, to.y, 3);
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
