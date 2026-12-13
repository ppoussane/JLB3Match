import Phaser from 'phaser';
import { type Lineup, crestKey, ensureLineupTextures, ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import type { SeasonDef } from '../content/types';
import type { Difficulty, LevelDef } from '../core/types';
import { Effects } from '../game/Effects';
import { goalIcon } from '../game/Hud';
import { num, t } from '../i18n';
import { homeStadium, playableSeasons, seasonOpen, teamById, venueFor } from '../state/content';
import { BOOSTER_IDS, bestOn, coins, isUnlocked, lineupFor, nextIn, onCoinsChanged, persist, save, starsOn } from '../state/save';
import { syncWallet } from '../state/wallet';
import { boosterInfo } from '../state/shop';
import { layout, syncLayout } from '../ui/layout';
import { Scroller } from '../ui/scroll';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

const SPACING = 235;
const DAY = 86_400_000;

/** How each difficulty is labelled on the map and in the level card. */
export const DIFFICULTY_LOOK: Record<Difficulty, { label: string; color: string; fill: number; flames: number }> = {
  easy: { label: t('Easy'), color: '#8af58a', fill: 0x1d6b3a, flames: 0 },
  medium: { label: t('Medium'), color: '#7fd0ff', fill: 0x1f4f8f, flames: 0 },
  hard: { label: t('Hard'), color: '#ffb347', fill: 0x8f4a12, flames: 1 },
  'very hard': { label: t('Very hard'), color: '#ff6b6b', fill: 0x8f1d2a, flames: 2 },
};

/**
 * A season's levels as a path up the pitch, with stars earned and the next level highlighted. Each level shows what
 * it is about (its first goal) and, when it has one, how hard it is; the season's last level carries the trophy.
 * Tapping a level opens its card (goals, moves, best score) with the button to kick off. Long seasons scroll. The
 * season's name opens the page of all seasons; the trophy opens the season's tables, the coins and boosters the shop.
 */
export class MapScene extends Phaser.Scene {
  private scroller!: Scroller;
  /** The level the player has just won, when they come from it: their crest moves on from there. */
  private won: number | null = null;
  private lineup!: Lineup;
  /** The open level card, if any. */
  private card: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('Map');
  }

  init(data?: { won?: number }): void {
    this.won = data?.won ?? null;
    this.card = null;
    // Phaser keeps a scene's data for the next start without any: the crest should only move on once.
    this.sys.settings.data = {};
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    const team = teamById(save.team);
    ensureTeamTextures(this, team);
    this.lineup = { team, players: lineupFor(team, 6) };
    ensureLineupTextures(this, this.lineup);
    const seasons = playableSeasons();
    // The season picked last time, or the first one not finished yet.
    const season = seasons.find((s) => s.id === save.season) ?? seasons.find((s) => !s.levels.every((l) => starsOn(l.id) > 0)) ?? seasons[0];
    if (!season) {
      this.add.text(GAME_W / 2, L.H / 2, t('No levels yet'), textStyle(56)).setOrigin(0.5);
      return;
    }
    const current = nextIn(season.levels);
    const stadium = venueFor(season, current, team);

    this.add.image(0, 0, ensureStadiumTexture(this, stadium, team)).setOrigin(0).setScrollFactor(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.45).setScrollFactor(0);
    this.flashes(L.top);
    this.scroller = new Scroller(this, 0, 0);
    this.buildPath(season, L.top, L.bottom);
    this.buildHeader(season, seasons, team.id, L.top);
  }

  /** Camera flashes going off round the ground now and then. */
  private flashes(top: number): void {
    const flash = (): void => {
      const x = Phaser.Math.Between(30, GAME_W - 30);
      const y = Phaser.Math.Between(460 + top, layout.H - 80);
      const dot = this.add.circle(x, y, Phaser.Math.Between(3, 6), 0xffffff, 0).setScrollFactor(0).setDepth(1);
      const glow = this.add.circle(x, y, 18, 0xffffff, 0).setScrollFactor(0).setDepth(1);
      this.tweens.add({ targets: dot, fillAlpha: { from: 0, to: 0.95 }, duration: 70, yoyo: true, onComplete: () => dot.destroy() });
      this.tweens.add({ targets: glow, fillAlpha: { from: 0, to: 0.22 }, scale: { from: 0.4, to: 1.4 }, duration: 110, yoyo: true, onComplete: () => glow.destroy() });
    };
    this.time.addEvent({ delay: 260, loop: true, callback: () => Math.random() < 0.7 && flash() });
  }

  private buildHeader(season: SeasonDef, seasons: SeasonDef[], teamId: number, top: number): void {
    const fixed = <T extends Phaser.GameObjects.GameObject & { setScrollFactor(x: number): T; setDepth(d: number): T }>(o: T): T => o.setScrollFactor(0).setDepth(20);
    // A solid header so the path scrolls away underneath it, fading out at its bottom edge.
    const shade = this.add.graphics();
    shade.fillStyle(0x050d20, 0.94);
    shade.fillRect(0, 0, GAME_W, 440 + top);
    shade.fillGradientStyle(0x050d20, 0x050d20, 0x050d20, 0x050d20, 0.94, 0.94, 0, 0);
    shade.fillRect(0, 440 + top, GAME_W, 50);
    fixed(shade).setDepth(19);
    const team = teamById(teamId);
    const shop = (): void => {
      if (!this.scroller.dragged) goTo(this, 'Shop', { back: 'Map' });
    };

    fixed(new Button(this, 92, 84 + top, { texture: 'rbtn', icon: 'ic-home', iconScale: 0.8, onClick: () => goTo(this, 'Title') }));
    fixed(this.add.image(GAME_W / 2 - 150, 92 + top, crestKey(team)).setScale(0.5));
    fixed(this.add.text(GAME_W / 2 - 92, 92 + top, team.name, textStyle(46)).setOrigin(0, 0.5));
    // Coins, with a + for the shop.
    fixed(panel(this, GAME_W - 270, 50 + top, 230, 84, { radius: 42 }));
    fixed(this.add.image(GAME_W - 225, 92 + top, 'ic-coin').setScale(0.62));
    const coinText = fixed(this.add.text(GAME_W - 188, 92 + top, num(coins()), textStyle(42, '#ffe066')).setOrigin(0, 0.5));
    // A signed-in player's coins are their account's: changes made here go to the server, and its balance comes back.
    const stop = onCoinsChanged(() => coinText.setText(num(coins())));
    this.events.once('shutdown', stop);
    syncWallet();
    fixed(this.add.circle(GAME_W - 66, 92 + top, 30, 0x3ddc6a).setStrokeStyle(4, 0xffffff, 0.8));
    fixed(this.add.text(GAME_W - 66, 89 + top, '+', textStyle(48, '#ffffff', { strokeThickness: 4 })).setOrigin(0.5));
    fixed(this.add.zone(GAME_W - 155, 92 + top, 240, 90).setInteractive({ useHandCursor: true })).on('pointerup', shop);

    // The season: its name opens every season as tiles; the arrows step to the one before or after.
    const i = seasons.indexOf(season);
    const name = t(season.name).toUpperCase();
    const title = this.add.text(GAME_W / 2 + 34, 200 + top, name, textStyle(54, '#ffcf3a')).setOrigin(0.5);
    const w = Math.min(640, title.width + 150);
    const pick = this.add.container(GAME_W / 2, 200 + top);
    const pill = this.add.graphics();
    pill.fillStyle(0x16264d, 0.95);
    pill.fillRoundedRect(-w / 2, -50, w, 100, 50);
    pill.lineStyle(4, 0xffcf3a, 0.6);
    pill.strokeRoundedRect(-w / 2 + 2, -48, w - 4, 96, 48);
    pick.add([pill, this.add.image(-w / 2 + 58, 0, 'ic-seasons').setScale(0.55)]);
    title.setPosition(34, 0);
    pick.add(title);
    pick.setSize(w, 100).setInteractive({ useHandCursor: true });
    pick.on('pointerup', () => {
      sfx.click();
      goTo(this, 'Seasons');
    });
    fixed(pick);
    this.tweens.add({ targets: pill, alpha: 0.75, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    const sw = (dx: number, to: SeasonDef | undefined, text: string): void => {
      if (!to) return;
      fixed(
        new Button(this, GAME_W / 2 + dx, 200 + top, {
          texture: 'rbtn',
          label: text,
          fontSize: 60,
          onClick: () => {
            save.season = to.id;
            persist();
            goTo(this, 'Map');
          },
        }).setScale(0.75),
      );
    };
    sw(-w / 2 - 70, seasons[i - 1], '‹');
    sw(w / 2 + 70, seasons[i + 1], '›');
    fixed(this.add.text(GAME_W / 2, 280 + top, this.seasonLine(season, team.id), textStyle(30, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));

    // Boosters (they open the shop), the season table and the account.
    fixed(panel(this, 40, 330 + top, 640, 92, { radius: 46 }));
    BOOSTER_IDS.forEach((id, k) => {
      const x = 96 + k * 132;
      fixed(this.add.image(x, 376 + top, boosterInfo(id).icon).setScale(0.5));
      fixed(this.add.text(x + 34, 376 + top, `×${num(save.boosters[id])}`, textStyle(34)).setOrigin(0, 0.5));
    });
    fixed(this.add.circle(640, 376 + top, 30, 0x3ddc6a).setStrokeStyle(4, 0xffffff, 0.8));
    fixed(this.add.text(640, 373 + top, '+', textStyle(48, '#ffffff', { strokeThickness: 4 })).setOrigin(0.5));
    fixed(this.add.zone(360, 376 + top, 640, 92).setInteractive({ useHandCursor: true })).on('pointerup', shop);
    const trophy = fixed(new Button(this, 790, 376 + top, { texture: 'rbtn', onClick: () => goTo(this, 'Leaderboard', { seasonId: season.id }) }));
    trophy.add(this.add.image(0, -4, 'ic-trophy').setScale(0.5));
    const who = save.account?.user.username;
    const acct = fixed(
      new Button(this, 950, 376 + top, {
        texture: who ? 'btn-navy' : 'btn-gold',
        label: who ? (who.length > 8 ? `${who.slice(0, 7)}…` : who) : t('SIGN UP'),
        fontSize: 34,
        width: 210,
        onClick: () => goTo(this, 'Account', { back: 'Map' }),
      }),
    );
    if (!who) this.tweens.add({ targets: acct, scale: 1.06, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  /** Where the season is played, and how long its competition runs. */
  private seasonLine(season: SeasonDef, teamId: number): string {
    const team = teamById(teamId);
    const where =
      season.venue === 'home' || season.stadiums.length === 0
        ? t('At {stadium}', { stadium: homeStadium(team).name })
        : season.stadiums.length === 1
          ? t('At {stadium}', { stadium: venueFor(season, 0, team).name })
          : t('Away days at {n} stadiums', { n: season.stadiums.length });
    if (!season.endsAt) return where;
    const left = Date.parse(season.endsAt) - Date.now();
    if (!seasonOpen(season)) return t('{where}  ·  competition finished', { where });
    const days = Math.ceil(left / DAY);
    return days <= 1 ? t('{where}  ·  last day to compete', { where }) : t('{where}  ·  {n} days left to compete', { where, n: days });
  }

  private buildPath(season: SeasonDef, top: number, bottom: number): void {
    const team = teamById(save.team);
    const levels = season.levels;
    const bottomY = 1700 + bottom;
    const firstVisible = 560 + top;
    const pts = levels.map((_, i) => new Phaser.Math.Vector2(540 + 230 * Math.sin(i * 1.15 + 0.3), bottomY - i * SPACING));
    const lastY = pts.at(-1)!.y;
    let minScroll = Math.min(0, lastY - firstVisible - 120);
    const here = nextIn(levels);
    const allWon = levels.every((l) => starsOn(l.id) > 0);
    // How far along the path the player has got: up to the level they play next.
    const reached = allWon ? levels.length - 1 : here;

    if (pts.length > 1) {
      const curve = new Phaser.Curves.Spline(pts);
      const n = levels.length * 14;
      const points = curve.getSpacedPoints(n);
      // A soft glow under the part already played, then the dotted touchline.
      const glow = this.add.graphics();
      glow.lineStyle(34, 0xffe066, 0.12);
      glow.beginPath();
      points.forEach((p, i) => {
        if (i / n > reached / (levels.length - 1)) return;
        if (i === 0) glow.moveTo(p.x, p.y);
        else glow.lineTo(p.x, p.y);
      });
      glow.strokePath();
      const dots = this.add.graphics();
      points.forEach((p, i) => {
        const done = (i / n) * (levels.length - 1) < reached;
        dots.fillStyle(done ? 0xffe066 : 0xffffff, done ? 0.95 : 0.35);
        dots.fillCircle(p.x, p.y, done ? 9 : 6);
      });
      // A ball rolls along the part already played, over and over.
      if (reached > 0) {
        const ball = this.add.image(pts[0].x, pts[0].y, 'ic-ball').setScale(0.42).setDepth(1);
        const upTo = reached / (levels.length - 1);
        this.tweens.addCounter({
          from: 0,
          to: 1,
          duration: 1400 + reached * 260,
          repeat: -1,
          repeatDelay: 1200,
          onUpdate: (tw) => {
            const k = tw.getValue() ?? 0;
            const p = curve.getPoint(k * upTo);
            ball.setPosition(p.x, p.y).setAngle(k * 720 * (reached + 1)).setAlpha(k > 0.92 ? (1 - k) / 0.08 : Math.min(1, k * 12));
          },
        });
      }
    }

    const showVenue = season.venue === 'list' && season.stadiums.length > 1;
    levels.forEach((level, i) => {
      const { x, y } = pts[i];
      const locked = !isUnlocked(levels, i);
      const stars = starsOn(level.id);
      const current = i === here && stars === 0;
      const last = i === levels.length - 1;
      const key = locked ? 'node-gray' : stars > 0 ? 'node-gold' : 'node-green';
      const node = new Button(this, x, y, { texture: key, onClick: () => this.open(season, i, locked) });
      const size = last ? 1.18 : 1;
      // Nodes pop up from where the player is, outwards.
      const movingOn = current && i > 0 && levels[i - 1].id === this.won;
      const pop = movingOn ? 950 : 120 + Math.abs(i - here) * 70;
      node.setScale(0);
      this.tweens.add({ targets: node, scale: size, duration: 360, delay: pop, ease: 'Back.Out' });
      if (locked) node.add(this.add.image(0, -8, 'ic-lock').setScale(0.75));
      else node.add(this.add.text(0, -10, num(i + 1), textStyle(70)).setOrigin(0.5));
      this.badges(node, level, locked);
      if (last) {
        // The season's last level is for the trophy.
        const cup = this.add.image(x, y - 128, 'ic-trophy').setScale(0.55).setAlpha(locked ? 0.6 : 1);
        this.tweens.add({ targets: cup, y: y - 140, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
      if (!locked) {
        for (let s = 0; s < 3; s++) {
          this.add.image(x - 52 + s * 52, y + 86 - (s === 1 ? 8 : 0), s < stars ? 'ic-star' : 'ic-star-off').setScale(0.45);
        }
      }
      const right = x <= 540;
      const side = right ? 110 : -110;
      const look = level.difficulty ? DIFFICULTY_LOOK[level.difficulty] : null;
      const lines = 1 + (showVenue ? 1 : 0) + (look && look.flames > 0 ? 1 : 0);
      let ty = y - ((lines - 1) * 40) / 2 - 10;
      const name = this.add.text(x + side, ty, t(level.name), textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 6 }));
      name.setOrigin(right ? 0 : 1, 0.5).setAlpha(locked ? 0.5 : 1);
      if (look && look.flames > 0) {
        ty += 40;
        this.add
          .text(x + side, ty, look.label.toUpperCase(), textStyle(26, look.color, { strokeThickness: 5 }))
          .setOrigin(right ? 0 : 1, 0.5)
          .setAlpha(locked ? 0.6 : 1);
      }
      if (showVenue) {
        ty += 40;
        const venue = venueFor(season, i, team).name;
        this.add
          .text(x + side, ty, t('at {stadium}', { stadium: venue }), textStyle(26, '#ffe066', { font: FONT_BODY, strokeThickness: 5 }))
          .setOrigin(right ? 0 : 1, 0.5)
          .setAlpha(locked ? 0.5 : 0.9);
      }
      if (current) {
        this.tweens.add({ targets: node, scale: size * 1.1, duration: 600, delay: pop + 400, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
        // A ring of light round the level to play next.
        const halo = this.add.circle(x, y, 92, 0x8af58a, 0).setStrokeStyle(6, 0x8af58a, 0.8);
        this.tweens.add({ targets: halo, scale: { from: 1, to: 1.6 }, alpha: { from: 0.9, to: 0 }, duration: 1300, repeat: -1, delay: pop });
        // Your club's crest marks where you are, on the side away from the level name.
        const crest = this.add.image(x + (right ? -150 : 150), y - 10, crestKey(team)).setScale(0.5).setDepth(5);
        const bob = (): void => void this.tweens.add({ targets: crest, y: y - 30, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
        if (movingOn) {
          // It comes from the level just won, in one big jump, and opens this one.
          const fx = new Effects(this);
          const from = pts[i - 1];
          crest.setPosition(from.x, from.y - 40).setScale(0.62);
          this.tweens.add({ targets: crest, x: x + (right ? -150 : 150), duration: 620, delay: 420, ease: 'Sine.InOut' });
          this.tweens.chain({
            targets: crest,
            tweens: [
              { y: y - 190, scale: 0.78, duration: 360, delay: 420, ease: 'Quad.Out' },
              { y: y - 10, scale: 0.5, duration: 260, ease: 'Quad.In' },
            ],
            onComplete: bob,
          });
          this.time.delayedCall(960, () => {
            fx.rays(x, y, 0x8af58a, 1.5, 700, 4);
            fx.ring(x, y, 0x3ddc6a, 1.5, 480);
            fx.sparkle(x, y, 16, 0xffe066);
            sfx.star(1);
          });
        } else bob();
      }
    });

    if (allWon) {
      this.add.image(GAME_W / 2, lastY - 300, 'ic-trophy').setScale(0.9);
      this.add.text(GAME_W / 2, lastY - 200, t('Season complete!'), textStyle(48, '#ffe066')).setOrigin(0.5);
      minScroll = Math.min(minScroll, lastY - 400 - firstVisible);
    }

    // Start with the current level in view, and let long seasons scroll.
    this.scroller.min = minScroll;
    this.scroller.scrollTo(pts[here].y - layout.H * 0.6);
  }

  /** What a level is about (its first goal) on the node's shoulder, and flames on the hard ones. */
  private badges(node: Button, level: LevelDef, locked: boolean): void {
    const goal = level.goals[0];
    if (goal) {
      const [key, scale] = goalIcon(goal, this.lineup, 1);
      const badge = this.add.container(58, -56).setAlpha(locked ? 0.55 : 1);
      badge.add(this.add.circle(0, 0, 34, 0x0d1b3d).setStrokeStyle(4, 0xffffff, 0.7));
      badge.add(this.add.image(0, 0, key).setScale(scale * 0.42));
      node.add(badge);
    }
    const look = level.difficulty ? DIFFICULTY_LOOK[level.difficulty] : null;
    if (look && look.flames > 0) {
      for (let f = 0; f < look.flames; f++) {
        const flame = this.add.image(-60 + f * 30, -58 - f * 10, 'ic-flame').setScale(0.5).setAlpha(locked ? 0.6 : 1);
        node.add(flame);
        this.tweens.add({ targets: flame, scaleY: 0.56, duration: 280 + f * 60, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
    }
  }

  private open(season: SeasonDef, index: number, locked: boolean): void {
    if (this.scroller.dragged || this.card) return;
    if (locked) {
      sfx.invalid();
      const note = this.add
        .text(GAME_W / 2, layout.H - 90 - layout.safeBottom, t('Win the previous level first'), textStyle(40))
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(30);
      this.tweens.add({ targets: note, alpha: 0, delay: 1200, duration: 300, onComplete: () => note.destroy() });
      return;
    }
    this.levelCard(season, index);
  }

  /** The level's card: what it asks for, how many moves, how hard, the player's best, and the button to play it. */
  private levelCard(season: SeasonDef, index: number): void {
    const level = season.levels[index];
    const team = teamById(save.team);
    const depth = 40;
    const shade = this.add.rectangle(GAME_W / 2, layout.H / 2, GAME_W, layout.H, 0x020713, 0.7).setScrollFactor(0).setDepth(depth).setAlpha(0).setInteractive();
    this.tweens.add({ targets: shade, alpha: 1, duration: 200 });
    const W = 920;
    const look = level.difficulty ? DIFFICULTY_LOOK[level.difficulty] : null;
    const stars = starsOn(level.id);
    const H = 1010;
    const c = this.add.container(GAME_W / 2, layout.H / 2 + 30).setScrollFactor(0).setDepth(depth + 1).setScale(0.85).setAlpha(0);
    this.card = c;
    const close = (): void => {
      this.card = null;
      this.tweens.add({ targets: c, scale: 0.9, alpha: 0, duration: 160, onComplete: () => c.destroy() });
      this.tweens.add({ targets: shade, alpha: 0, duration: 160, onComplete: () => shade.destroy() });
    };
    shade.on('pointerup', close);

    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(-W / 2, -H / 2 + 12, W, H, 48);
    g.fillStyle(0x0d1b3d, 1);
    g.fillRoundedRect(-W / 2, -H / 2, W, H, 48);
    g.fillStyle(look?.fill ?? 0x1d3d7a, 1);
    g.fillRoundedRect(-W / 2, -H / 2, W, 210, { tl: 48, tr: 48, bl: 0, br: 0 });
    g.lineStyle(6, 0xffffff, 0.15);
    g.strokeRoundedRect(-W / 2 + 3, -H / 2 + 3, W - 6, H - 6, 46);
    c.add(g);
    // Taps on the card itself don't close it.
    c.add(this.add.zone(0, 0, W, H).setInteractive());
    c.add(this.add.text(0, -H / 2 + 60, t('LEVEL {n}', { n: index + 1 }), textStyle(40, '#ffcf3a')).setOrigin(0.5));
    c.add(this.add.text(0, -H / 2 + 128, t(level.name), textStyle(72)).setOrigin(0.5));
    const closeBtn = new Button(this, W / 2 - 64, -H / 2 + 64, { texture: 'rbtn', label: '✕', fontSize: 50, onClick: close }).setScale(0.7);
    c.add(closeBtn);

    let y = -H / 2 + 262;
    const intro = [level.intro && t(level.intro), t('at {stadium}', { stadium: venueFor(season, index, team).name })].filter(Boolean).join('  ·  ');
    c.add(this.add.text(0, y, intro, textStyle(32, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false, align: 'center' })).setOrigin(0.5).setWordWrapWidth(W - 80));
    y += 80;
    if (look) {
      const chip = this.add.container(0, y);
      const text = this.add.text(look.flames ? 22 : 0, 0, look.label.toUpperCase(), textStyle(34, look.color, { strokeThickness: 5 })).setOrigin(0.5);
      const cw = text.width + 70 + look.flames * 40;
      const bg = this.add.graphics();
      bg.fillStyle(look.fill, 1);
      bg.fillRoundedRect(-cw / 2, -32, cw, 64, 32);
      chip.add([bg, text]);
      for (let f = 0; f < look.flames; f++) chip.add(this.add.image(-cw / 2 + 36 + f * 32, -2, 'ic-flame').setScale(0.42));
      c.add(chip);
      y += 90;
    } else y += 20;

    // The goals, as at kick-off.
    c.add(this.add.text(0, y, t('GOALS'), textStyle(32, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
    y += 100;
    const goals = level.goals;
    const spacing = goals.length >= 4 ? 210 : 250;
    goals.forEach((goal, i) => {
      const x = -((goals.length - 1) * spacing) / 2 + i * spacing;
      const [key, scale] = goalIcon(goal, this.lineup, 2);
      c.add(this.add.image(x - 46, y, key).setScale(scale * 0.95));
      const n = goal.type === 'score' ? num(goal.target) : `×${num(goal.count)}`;
      c.add(this.add.text(x + 12, y, n, textStyle(goal.type === 'score' ? 38 : 48)).setOrigin(0, 0.5));
    });
    y += 100;
    c.add(this.add.text(0, y, t(level.moves === 1 ? '{n} move to do it in' : '{n} moves to do it in', { n: level.moves }), textStyle(40, '#ffe066', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
    y += 90;
    for (let s = 0; s < 3; s++) c.add(this.add.image(-90 + s * 90, y - (s === 1 ? 10 : 0), s < stars ? 'ic-star' : 'ic-star-off').setScale(0.8));
    y += 70;
    const best = bestOn(level.id);
    if (best > 0) c.add(this.add.text(0, y, t('Your best: {n}', { n: best }), textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));

    const play = new Button(this, 0, H / 2 - 110, {
      texture: 'btnw-green',
      label: stars > 0 ? t('PLAY AGAIN') : t('PLAY'),
      fontSize: 76,
      width: 700,
      onClick: () => goTo(this, 'Squad', { levelId: level.id }),
    });
    c.add(play);
    this.tweens.add({ targets: play, scale: 1.05, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.InOut', delay: 400 });
    // The card stays put while the map behind it is scrolled; its buttons are hit where they are drawn.
    c.setScrollFactor(0, 0, true);
    this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 280, ease: 'Back.Out' });
    sfx.select();
  }
}
