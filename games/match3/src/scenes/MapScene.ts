import Phaser from 'phaser';
import { crestKey, ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import type { SeasonDef } from '../content/types';
import { Effects } from '../game/Effects';
import { num, t } from '../i18n';
import { homeStadium, playableSeasons, seasonOpen, teamById, venueFor } from '../state/content';
import { persist, save, starsOn, unlockedIn } from '../state/save';
import { layout, syncLayout } from '../ui/layout';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

const SPACING = 235;
const DAY = 86_400_000;

/**
 * A season's levels as a path up the pitch, with stars earned and the next level highlighted. Long seasons
 * scroll. Arrows switch between seasons; the trophy opens the season's tables.
 */
export class MapScene extends Phaser.Scene {
  private dragged = false;
  private drag: { y: number; scroll: number } | null = null;
  private minScroll = 0;
  /** How fast the path is gliding after the player lets go, in units a ms. */
  private glide = 0;
  private lastMove = { y: 0, t: 0 };
  /** The level the player has just won, when they come from it: their crest moves on from there. */
  private won: number | null = null;

  constructor() {
    super('Map');
  }

  init(data?: { won?: number }): void {
    this.won = data?.won ?? null;
    // Phaser keeps a scene's data for the next start without any: the crest should only move on once.
    this.sys.settings.data = {};
  }

  update(_time: number, delta: number): void {
    if (this.drag || Math.abs(this.glide) < 0.02) return;
    const cam = this.cameras.main;
    const to = Phaser.Math.Clamp(cam.scrollY + this.glide * Math.min(50, delta), this.minScroll, 0);
    if (to === cam.scrollY) this.glide = 0;
    cam.setScroll(0, to);
    this.glide *= Math.pow(0.9955, delta);
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    this.dragged = false;
    this.drag = null;
    this.glide = 0;
    const team = teamById(save.team);
    ensureTeamTextures(this, team);
    const seasons = playableSeasons();
    // The season picked last time, or the first one not finished yet.
    const season = seasons.find((s) => s.id === save.season) ?? seasons.find((s) => !s.levels.every((l) => starsOn(l.id) > 0)) ?? seasons[0];
    if (!season) {
      this.add.text(GAME_W / 2, L.H / 2, t('No levels yet'), textStyle(56)).setOrigin(0.5);
      return;
    }
    const unlocked = unlockedIn(season.levels);
    const current = Math.min(unlocked, season.levels.length) - 1;
    const stadium = venueFor(season, current, team);

    this.add.image(0, 0, ensureStadiumTexture(this, stadium, team)).setOrigin(0).setScrollFactor(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.45).setScrollFactor(0);
    this.buildPath(season, unlocked, L.top, L.bottom);
    this.buildHeader(season, seasons, team.id, L.top);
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

    fixed(new Button(this, 92, 84 + top, { texture: 'rbtn', icon: 'ic-home', iconScale: 0.8, onClick: () => goTo(this, 'Title') }));
    fixed(this.add.image(GAME_W / 2 - 150, 92 + top, crestKey(team)).setScale(0.5));
    fixed(this.add.text(GAME_W / 2 - 92, 92 + top, team.name, textStyle(46)).setOrigin(0, 0.5));
    fixed(panel(this, GAME_W - 250, 50 + top, 210, 84, { radius: 42 }));
    fixed(this.add.image(GAME_W - 205, 92 + top, 'ic-coin').setScale(0.62));
    fixed(this.add.text(GAME_W - 165, 92 + top, num(save.coins), textStyle(44, '#ffe066')).setOrigin(0, 0.5));

    // Season switcher
    const i = seasons.indexOf(season);
    fixed(this.add.text(GAME_W / 2, 200 + top, t(season.name).toUpperCase(), textStyle(58, '#ffcf3a')).setOrigin(0.5));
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
        }).setScale(0.8),
      );
    };
    sw(-420, seasons[i - 1], '‹');
    sw(420, seasons[i + 1], '›');
    fixed(this.add.text(GAME_W / 2, 262 + top, this.seasonLine(season, team.id), textStyle(30, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));

    // Boosters, the season table and the account
    fixed(panel(this, 40, 320 + top, 640, 100, { radius: 50 }));
    const inv: [string, number][] = [
      ['ic-card', save.boosters.card],
      ['ic-sub', save.boosters.sub],
      ['ic-moves-plus', save.boosters.moves],
    ];
    inv.forEach(([icon, n], k) => {
      const x = 110 + k * 200;
      fixed(this.add.image(x, 370 + top, icon).setScale(0.6));
      fixed(this.add.text(x + 40, 370 + top, `×${num(n)}`, textStyle(40)).setOrigin(0, 0.5));
    });
    const trophy = fixed(new Button(this, 790, 370 + top, { texture: 'rbtn', onClick: () => goTo(this, 'Leaderboard', { seasonId: season.id }) }));
    trophy.add(this.add.image(0, -4, 'ic-trophy').setScale(0.5));
    const who = save.account?.user.username;
    const acct = fixed(
      new Button(this, 950, 370 + top, {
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

  private buildPath(season: SeasonDef, unlocked: number, top: number, bottom: number): void {
    const team = teamById(save.team);
    const levels = season.levels;
    const bottomY = 1700 + bottom;
    const firstVisible = 560 + top;
    const pts = levels.map((_, i) => new Phaser.Math.Vector2(540 + 230 * Math.sin(i * 1.15 + 0.3), bottomY - i * SPACING));
    const lastY = pts.at(-1)!.y;
    this.minScroll = Math.min(0, lastY - firstVisible);

    if (pts.length > 1) {
      const curve = new Phaser.Curves.Spline(pts);
      const dots = this.add.graphics();
      const n = levels.length * 12;
      curve.getSpacedPoints(n).forEach((p, i) => {
        const t = i / n;
        const done = t * (levels.length - 1) < unlocked - 1;
        dots.fillStyle(done ? 0xffe066 : 0xffffff, done ? 0.9 : 0.35);
        dots.fillCircle(p.x, p.y, done ? 8 : 6);
      });
    }

    const showVenue = season.venue === 'list' && season.stadiums.length > 1;
    const here = Math.min(unlocked, levels.length) - 1;
    levels.forEach((level, i) => {
      const { x, y } = pts[i];
      const locked = i + 1 > unlocked;
      const stars = starsOn(level.id);
      const current = i + 1 === unlocked && stars === 0;
      const key = locked ? 'node-gray' : stars > 0 ? 'node-gold' : 'node-green';
      const node = new Button(this, x, y, { texture: key, onClick: () => this.open(level.id, locked) });
      // Nodes pop up from where the player is, outwards.
      const movingOn = current && i > 0 && levels[i - 1].id === this.won;
      const pop = movingOn ? 950 : 120 + Math.abs(i - here) * 70;
      node.setScale(0);
      this.tweens.add({ targets: node, scale: 1, duration: 360, delay: pop, ease: 'Back.Out' });
      if (locked) node.add(this.add.image(0, -8, 'ic-lock').setScale(0.75));
      else node.add(this.add.text(0, -10, num(i + 1), textStyle(70)).setOrigin(0.5));
      if (!locked) {
        for (let s = 0; s < 3; s++) {
          this.add.image(x - 52 + s * 52, y + 86 - (s === 1 ? 8 : 0), s < stars ? 'ic-star' : 'ic-star-off').setScale(0.45);
        }
      }
      const right = x <= 540;
      const name = this.add.text(x + (right ? 110 : -110), y - (showVenue ? 26 : 10), t(level.name), textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 6 }));
      name.setOrigin(right ? 0 : 1, 0.5).setAlpha(locked ? 0.5 : 1);
      if (showVenue) {
        const venue = venueFor(season, i, team).name;
        this.add
          .text(x + (right ? 110 : -110), y + 16, t('at {stadium}', { stadium: venue }), textStyle(26, '#ffe066', { font: FONT_BODY, strokeThickness: 5 }))
          .setOrigin(right ? 0 : 1, 0.5)
          .setAlpha(locked ? 0.5 : 0.9);
      }
      if (current) {
        this.tweens.add({ targets: node, scale: 1.1, duration: 600, delay: pop + 400, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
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

    if (levels.every((l) => starsOn(l.id) > 0)) {
      this.add.image(GAME_W / 2, lastY - 230, 'ic-trophy').setScale(0.9);
      this.add.text(GAME_W / 2, lastY - 130, t('Season complete!'), textStyle(48, '#ffe066')).setOrigin(0.5);
      this.minScroll = Math.min(this.minScroll, lastY - 330 - firstVisible);
    }

    // Start with the current level in view, and let long seasons scroll.
    const cur = pts[Math.min(unlocked, levels.length) - 1];
    this.cameras.main.setScroll(0, Phaser.Math.Clamp(cur.y - layout.H * 0.6, this.minScroll, 0));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.drag = { y: p.y, scroll: this.cameras.main.scrollY };
      this.dragged = false;
      this.glide = 0;
      this.lastMove = { y: p.y, t: this.time.now };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.drag || !p.isDown || this.minScroll === 0) return;
      const dy = p.y - this.drag.y;
      if (Math.abs(dy) > 18) this.dragged = true;
      if (this.dragged) this.cameras.main.setScroll(0, Phaser.Math.Clamp(this.drag.scroll - dy, this.minScroll, 0));
      const dt = this.time.now - this.lastMove.t;
      if (dt > 0) {
        this.glide = Phaser.Math.Linear(this.glide, (this.lastMove.y - p.y) / dt, 0.6);
        this.lastMove = { y: p.y, t: this.time.now };
      }
    });
    this.input.on('pointerup', () => {
      this.drag = null;
      // The path keeps gliding only when it was still moving as the player let go.
      if (!this.dragged || this.time.now - this.lastMove.t > 80) this.glide = 0;
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.cameras.main.setScroll(0, Phaser.Math.Clamp(this.cameras.main.scrollY + dy, this.minScroll, 0));
    });
  }

  private open(levelId: number, locked: boolean): void {
    if (this.dragged) return;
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
    goTo(this, 'Squad', { levelId });
  }
}
