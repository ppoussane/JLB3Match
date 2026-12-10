import Phaser from 'phaser';
import { crestKey, ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import { t } from '../i18n';
import { api } from '../state/api';
import { contentOnline, homeStadium, teamById } from '../state/content';
import { refreshAccount, save, setAccount } from '../state/save';
import type { FormHandle } from '../ui/dom';
import { syncLayout } from '../ui/layout';
import { showAccountSettings } from '../ui/settings';
import { showSignInForm } from '../ui/signin';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

/**
 * Sign in or up, so a player's wins count in the season tables. Signed in: who you are, the account's settings
 * (mobile number, password) and sign out.
 */
export class AccountScene extends Phaser.Scene {
  private form?: FormHandle;
  private back = 'Map';
  /** Open the settings at once: signed in with a password an admin set, which the player should change. */
  private settings = false;

  constructor() {
    super('Account');
  }

  init(data: { back?: string; settings?: boolean }): void {
    this.back = data.back ?? 'Map';
    this.settings = data.settings === true;
  }

  create(): void {
    const L = syncLayout(this);
    fadeIn(this);
    const team = teamById(save.team);
    ensureTeamTextures(this, team);
    this.add.image(0, 0, ensureStadiumTexture(this, homeStadium(team), team)).setOrigin(0);
    this.add.rectangle(GAME_W / 2, L.H / 2, GAME_W, L.H, 0x020713, 0.72);
    this.events.once('shutdown', () => this.form?.close());

    new Button(this, 92, 84 + L.top, { texture: 'rbtn', icon: 'ic-home', iconScale: 0.8, onClick: () => goTo(this, this.back) });

    if (save.account) {
      const user = save.account.user;
      this.add.text(GAME_W / 2, 330 + L.top, t('YOUR ACCOUNT'), textStyle(78, '#ffcf3a')).setOrigin(0.5);
      panel(this, 140, 470 + L.mid, GAME_W - 280, 520, { radius: 40 });
      const club = teamById(user.teamId ?? save.team);
      this.add.image(GAME_W / 2, 610 + L.mid, crestKey(club)).setScale(0.8);
      this.add.text(GAME_W / 2, 770 + L.mid, user.username, textStyle(70)).setOrigin(0.5);
      this.add
        .text(GAME_W / 2, 850 + L.mid, t('Fan of {club}', { club: club.name }), textStyle(38, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
        .setOrigin(0.5);
      this.add
        .text(GAME_W / 2, 920 + L.mid, t('Your wins count in the season tables'), textStyle(32, '#ffe066', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
        .setOrigin(0.5);
      new Button(this, GAME_W / 2, 1150 + L.mid, { texture: 'btn-green', label: t('PLAY'), fontSize: 64, onClick: () => goTo(this, 'Map') });
      new Button(this, GAME_W / 2, 1310 + L.mid, { texture: 'btn-blue', label: t('SETTINGS'), fontSize: 52, onClick: () => this.openSettings() });
      new Button(this, GAME_W / 2, 1470 + L.mid, {
        texture: 'btn-navy',
        label: t('SIGN OUT'),
        fontSize: 52,
        onClick: () => {
          void api.logout().catch(() => undefined);
          setAccount(null);
          goTo(this, 'Account', { back: this.back });
        },
      });
      if (this.settings) this.openSettings();
      return;
    }

    this.add.text(GAME_W / 2, 250 + L.top, t('JOIN THE SEASON'), textStyle(80, '#ffcf3a')).setOrigin(0.5);
    this.add
      .text(GAME_W / 2, 335 + L.top, t('Sign in to get your name and your club on the tables'), textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
      .setOrigin(0.5);
    if (!contentOnline) {
      panel(this, 120, 700 + L.mid, GAME_W - 240, 360, { radius: 40 });
      this.add
        .text(
          GAME_W / 2,
          880 + L.mid,
          t("Accounts need the game server,\nand it can't be reached right now.\n\nYou can keep playing: your progress\nis saved on this device."),
          {
            ...textStyle(40, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false }),
            align: 'center',
          },
        )
        .setOrigin(0.5);
      new Button(this, GAME_W / 2, 1350 + L.mid, { texture: 'btn-green', label: t('PLAY'), fontSize: 64, onClick: () => goTo(this, 'Map') });
      return;
    }

    // The club a new account plays for (an existing account keeps its own).
    const crest = this.add.image(GAME_W / 2, 470 + L.top, crestKey(team)).setScale(0.45);
    this.add
      .text(GAME_W / 2, crest.y + 74, t('New accounts play for {club}', { club: team.name }), textStyle(36, '#ffffff', { font: FONT_BODY, strokeThickness: 5 }))
      .setOrigin(0.5);
    // Up here with the club, so a tall form (making an account) doesn't cover it.
    const change = this.add
      .text(GAME_W / 2, crest.y + 132, t('Pick a different club ›'), textStyle(34, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0 }))
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    change.on('pointerup', () => goTo(this, 'Team', { back: 'Account' }));

    this.form = showSignInForm({
      at: (1060 + L.mid) / L.H,
      minTop: (change.y + 50) / L.H,
      onSignedIn: async (res) => {
        setAccount({ token: res.token, user: res.user });
        // A new account (or one made in Road Atlas) gets the club picked on this device.
        await refreshAccount();
        sfx.whistle(1);
        // A password an admin set (the player had forgotten theirs): first, one of their own.
        if (res.passwordReset) goTo(this, 'Account', { back: this.back, settings: true });
        else goTo(this, 'Map');
      },
    });
  }

  /** The account's settings over this screen. A sign-in the server no longer takes comes back here signed out. */
  private openSettings(): void {
    if (!save.account) return;
    this.form?.close();
    this.form = showAccountSettings({
      username: save.account.user.username,
      onClose: () => (this.form = undefined),
      onExpired: () => {
        this.form = undefined;
        setAccount(null);
        goTo(this, 'Account', { back: this.back });
      },
    });
  }
}
