import Phaser from 'phaser';
import { ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import { Effects } from '../game/Effects';
import { isFa, num, t } from '../i18n';
import { homeStadium, teamById } from '../state/content';
import { type BoosterId, save } from '../state/save';
import { onCoinsChanged } from '../state/wallet';
import { BOOSTERS, BUNDLE, type BoosterInfo, MATCHDAY_PACK, type ShopOffer, bundleOffer, buy, canAfford, singleOffer } from '../state/shop';
import { layout, syncLayout } from '../ui/layout';
import { Scroller } from '../ui/scroll';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

const CARD_W = 1000;
const CARD_H = 300;
const GAP = 30;

interface BuyButton {
  btn: Button;
  offer: ShopOffer;
}

/**
 * The shop: boosters for the coins won on the pitch, one at a time or five for the price of four, and a pack with
 * two of each. Each card shows how many the player has. Opened from the level map (coins or boosters) and the title.
 */
export class ShopScene extends Phaser.Scene {
  private back = 'Map';
  private scroller!: Scroller;
  private fx!: Effects;
  private coinText!: Phaser.GameObjects.Text;
  private coinIcon!: Phaser.GameObjects.Image;
  private owned = new Map<BoosterId, Phaser.GameObjects.Text>();
  private buttons: BuyButton[] = [];

  constructor() {
    super('Shop');
  }

  init(data?: { back?: string }): void {
    this.back = data?.back ?? 'Map';
    this.owned = new Map();
    this.buttons = [];
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    const team = teamById(save.team);
    ensureTeamTextures(this, team);
    this.add.image(0, 0, ensureStadiumTexture(this, homeStadium(team), team)).setOrigin(0).setScrollFactor(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.66).setScrollFactor(0);
    this.fx = new Effects(this);
    this.scroller = new Scroller(this, 0, 0);

    let y = 290 + L.top;
    y = this.packCard(y);
    for (const b of BOOSTERS) y = this.boosterCard(b, y);
    this.add
      .text(GAME_W / 2, y + 30, t('Win levels to earn coins: 10 for each star, and 25 more the first time.'), textStyle(30, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false, align: 'center' }))
      .setOrigin(0.5, 0)
      .setWordWrapWidth(CARD_W - 60);
    this.scroller.max = Math.max(0, y + 160 + L.safeBottom - layout.H);
    this.header(L.top);
    this.refresh();
  }

  private header(top: number): void {
    const fixed = <T extends Phaser.GameObjects.GameObject & { setScrollFactor(x: number): T; setDepth(d: number): T }>(o: T): T => o.setScrollFactor(0).setDepth(20);
    const shade = this.add.graphics();
    shade.fillStyle(0x050d20, 0.95);
    shade.fillRect(0, 0, GAME_W, 230 + top);
    shade.fillGradientStyle(0x050d20, 0x050d20, 0x050d20, 0x050d20, 0.95, 0.95, 0, 0);
    shade.fillRect(0, 230 + top, GAME_W, 40);
    fixed(shade).setDepth(19);
    fixed(new Button(this, 92, 84 + top, { texture: 'rbtn', label: '‹', fontSize: 70, onClick: () => goTo(this, this.back) }));
    fixed(this.add.image(GAME_W / 2 - 130, 84 + top, 'ic-shop').setScale(0.7));
    fixed(this.add.text(GAME_W / 2 + 30, 84 + top, t('SHOP'), textStyle(76, '#ffcf3a')).setOrigin(0.5));
    fixed(this.add.text(GAME_W / 2, 168 + top, t('Boosters for your coins'), textStyle(34, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0.5));
    fixed(panel(this, GAME_W - 250, 50 + top, 210, 84, { radius: 42 }));
    this.coinIcon = fixed(this.add.image(GAME_W - 206, 92 + top, 'ic-coin').setScale(0.62));
    this.coinText = fixed(this.add.text(GAME_W - 168, 92 + top, num(save.coins), textStyle(42, '#ffe066')).setOrigin(0, 0.5));
    const stop = onCoinsChanged(() => this.refresh());
    this.events.once('shutdown', stop);
  }

  /** Two of every booster, at the top in gold. */
  private packCard(y: number): number {
    const x = (GAME_W - CARD_W) / 2;
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(x, y + 10, CARD_W, CARD_H, 40);
    g.fillGradientStyle(0x4a3200, 0x4a3200, 0x1a1030, 0x1a1030, 1);
    g.fillRoundedRect(x, y, CARD_W, CARD_H, 40);
    g.lineStyle(6, 0xffcf3a, 0.9);
    g.strokeRoundedRect(x + 3, y + 3, CARD_W - 6, CARD_H - 6, 38);
    this.add.text(x + 50, y + 56, t('MATCHDAY PACK'), textStyle(52, '#ffcf3a')).setOrigin(0, 0.5);
    this.add.text(x + 50, y + 112, t('2 of every booster'), textStyle(32, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false })).setOrigin(0, 0.5);
    BOOSTERS.forEach((b, i) => {
      const ix = x + 90 + i * 120;
      this.add.image(ix, y + 205, b.icon).setScale(0.75);
      this.add.text(ix + 34, y + 240, `×${num(2)}`, textStyle(30)).setOrigin(0.5);
    });
    const full = BOOSTERS.reduce((sum, b) => sum + 2 * b.price, 0);
    const saving = Math.round((1 - MATCHDAY_PACK.price / full) * 100);
    this.ribbon(x + CARD_W - 150, y + 52, t('SAVE {n}%', { n: saving }));
    this.buyButton(MATCHDAY_PACK, x + CARD_W - 190, y + 190, 300, '');
    return y + CARD_H + GAP;
  }

  private boosterCard(b: BoosterInfo, y: number): number {
    const x = (GAME_W - CARD_W) / 2;
    panel(this, x, y, CARD_W, CARD_H, { radius: 40, alpha: 0.95 });
    const plate = this.add.circle(x + 130, y + 120, 92, 0x16264d).setStrokeStyle(5, 0xffffff, 0.2);
    this.add.image(plate.x, plate.y, b.icon).setScale(1.25);
    this.owned.set(b.id, this.add.text(plate.x, y + 250, '', textStyle(32, '#ffffff', { font: FONT_BODY, strokeThickness: 5 })).setOrigin(0.5));
    this.add.text(x + 260, y + 70, b.name.toUpperCase(), textStyle(48, '#ffcf3a')).setOrigin(0, 0.5);
    this.add
      .text(x + 260, y + 120, b.about, textStyle(30, '#d6e4ff', { font: FONT_BODY, strokeThickness: 0, shadow: false, align: isFa ? 'right' : 'left' }))
      .setOrigin(0, 0)
      .setWordWrapWidth(400);
    this.buyButton(singleOffer(b), x + CARD_W - 165, y + 82, 280, `×${num(1)}`);
    this.buyButton(bundleOffer(b), x + CARD_W - 165, y + 212, 280, `×${num(BUNDLE)}`);
    this.ribbon(x + CARD_W - 165, y + 152, t('5 FOR THE PRICE OF 4'), 22);
    return y + CARD_H + GAP;
  }

  private ribbon(x: number, y: number, text: string, size = 28): void {
    const label = this.add.text(x, y, text, textStyle(size, '#ffffff', { strokeThickness: 4 })).setOrigin(0.5).setDepth(2);
    const w = label.width + 36;
    const g = this.add.graphics().setDepth(1);
    g.fillStyle(0xd92a3a, 1);
    g.fillRoundedRect(x - w / 2, y - size * 0.8, w, size * 1.6, size * 0.8);
  }

  private buyButton(offer: ShopOffer, x: number, y: number, width: number, count: string): void {
    const btn = new Button(this, x, y, {
      texture: 'btn-gold',
      label: `${count ? `${count}   ` : ''}${num(offer.price)}`,
      icon: 'ic-coin',
      iconScale: 0.55,
      fontSize: 44,
      width,
      onClick: () => this.purchase(offer, btn),
    });
    this.buttons.push({ btn, offer });
  }

  private purchase(offer: ShopOffer, btn: Button): void {
    if (this.scroller.dragged) return;
    if (!buy(offer)) {
      sfx.invalid();
      this.toast(t('Not enough coins yet. Win levels to earn more!'));
      return;
    }
    sfx.coin();
    // Coins fly from the button to the purse, and the boosters land on their cards.
    const cam = this.cameras.main;
    for (let i = 0; i < 6; i++) {
      const coin = this.add.image(btn.x, btn.y - cam.scrollY, 'ic-coin').setScale(0.5).setScrollFactor(0).setDepth(40);
      this.tweens.add({
        targets: coin,
        x: this.coinIcon.x,
        y: this.coinIcon.y,
        scale: 0.3,
        duration: 420,
        delay: i * 50,
        ease: 'Cubic.In',
        onComplete: () => coin.destroy(),
      });
    }
    this.fx.sparkle(btn.x, btn.y, 14, 0xffe066);
    this.fx.ring(btn.x, btn.y, 0xffcf3a, 1, 300);
    this.time.delayedCall(450, () => {
      this.tweens.add({ targets: this.coinText, scale: { from: 1.3, to: 1 }, duration: 260, ease: 'Back.Out' });
      sfx.booster();
    });
    this.refresh();
    for (const id of Object.keys(offer.items) as BoosterId[]) {
      const text = this.owned.get(id);
      if (text) this.tweens.add({ targets: text, scale: { from: 1.5, to: 1 }, duration: 380, ease: 'Back.Out' });
    }
  }

  /** Coins, boosters owned, and which offers the player can afford now. */
  private refresh(): void {
    this.coinText.setText(num(save.coins));
    for (const [id, text] of this.owned) text.setText(t('You have {n}', { n: save.boosters[id] }));
    for (const { btn, offer } of this.buttons) btn.setAlpha(canAfford(offer) ? 1 : 0.55);
  }

  private toast(msg: string): void {
    const text = this.add
      .text(GAME_W / 2, layout.H - 140 - layout.safeBottom, msg, textStyle(38, '#ffffff', { align: 'center' }))
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(50)
      .setWordWrapWidth(GAME_W - 120);
    this.tweens.add({ targets: text, alpha: 0, delay: 1600, duration: 300, onComplete: () => text.destroy() });
  }
}
