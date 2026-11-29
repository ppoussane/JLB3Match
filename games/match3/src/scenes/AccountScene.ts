import Phaser from 'phaser';
import { crestKey, ensureStadiumTexture, ensureTeamTextures } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, GAME_W, textStyle } from '../config';
import { api } from '../state/api';
import { contentOnline, homeStadium, teamById } from '../state/content';
import { refreshAccount, save, setAccount } from '../state/save';
import { type FormHandle, showForm } from '../ui/dom';
import { syncLayout } from '../ui/layout';
import { Button, fadeIn, goTo, panel } from '../ui/ui';

type Mode = 'register' | 'login';

/** Sign up or sign in, so a player's wins count in the season tables. Signed in: who you are and sign out. */
export class AccountScene extends Phaser.Scene {
  private form?: FormHandle;
  private mode: Mode = 'register';
  private back = 'Map';

  constructor() {
    super('Account');
  }

  init(data: { mode?: Mode; back?: string }): void {
    this.mode = data.mode ?? 'register';
    this.back = data.back ?? 'Map';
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
      this.add.text(GAME_W / 2, 330 + L.top, 'YOUR ACCOUNT', textStyle(78, '#ffcf3a')).setOrigin(0.5);
      panel(this, 140, 470 + L.mid, GAME_W - 280, 520, { radius: 40 });
      const club = teamById(user.teamId ?? save.team);
      this.add.image(GAME_W / 2, 610 + L.mid, crestKey(club)).setScale(0.8);
      this.add.text(GAME_W / 2, 770 + L.mid, user.username, textStyle(70)).setOrigin(0.5);
      this.add
        .text(GAME_W / 2, 850 + L.mid, `Fan of ${club.name}`, textStyle(38, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
        .setOrigin(0.5);
      this.add
        .text(GAME_W / 2, 920 + L.mid, 'Your wins count in the season tables', textStyle(32, '#ffe066', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
        .setOrigin(0.5);
      new Button(this, GAME_W / 2, 1180 + L.mid, { texture: 'btn-green', label: 'PLAY', fontSize: 64, onClick: () => goTo(this, 'Map') });
      new Button(this, GAME_W / 2, 1360 + L.mid, {
        texture: 'btn-navy',
        label: 'SIGN OUT',
        fontSize: 52,
        onClick: () => {
          void api.logout().catch(() => undefined);
          setAccount(null);
          goTo(this, 'Account', { back: this.back });
        },
      });
      return;
    }

    this.add.text(GAME_W / 2, 250 + L.top, 'JOIN THE SEASON', textStyle(80, '#ffcf3a')).setOrigin(0.5);
    this.add
      .text(GAME_W / 2, 335 + L.top, 'Sign up to get your name and your club on the tables', textStyle(34, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false }))
      .setOrigin(0.5);
    if (!contentOnline) {
      panel(this, 120, 700 + L.mid, GAME_W - 240, 360, { radius: 40 });
      this.add
        .text(GAME_W / 2, 880 + L.mid, "Accounts need the game server,\nand it can't be reached right now.\n\nYou can keep playing: your progress\nis saved on this device.", {
          ...textStyle(40, '#ffffff', { font: FONT_BODY, strokeThickness: 0, shadow: false }),
          align: 'center',
        })
        .setOrigin(0.5);
      new Button(this, GAME_W / 2, 1350 + L.mid, { texture: 'btn-green', label: 'PLAY', fontSize: 64, onClick: () => goTo(this, 'Map') });
      return;
    }

    // Two tabs: new players sign up, returning ones sign in.
    const tabs: { mode: Mode; label: string; x: number }[] = [
      { mode: 'register', label: 'SIGN UP', x: GAME_W / 2 - 200 },
      { mode: 'login', label: 'SIGN IN', x: GAME_W / 2 + 200 },
    ];
    for (const t of tabs) {
      const on = t.mode === this.mode;
      new Button(this, t.x, 470 + L.top, {
        texture: on ? 'btn-gold' : 'btn-navy',
        label: t.label,
        fontSize: 46,
        width: 360,
        onClick: () => {
          if (!on) goTo(this, 'Account', { mode: t.mode, back: this.back });
        },
      });
    }
    const crest = this.add.image(GAME_W / 2 - 250, 600 + L.top, crestKey(team)).setScale(0.45);
    this.add
      .text(crest.x + 60, 600 + L.top, this.mode === 'register' ? `You'll play for ${team.name}` : 'Welcome back!', textStyle(38, '#ffffff', { font: FONT_BODY, strokeThickness: 5 }))
      .setOrigin(0, 0.5);
    const change = this.add
      .text(GAME_W / 2, 1640 + L.bottom, this.mode === 'register' ? 'Pick a different club ›' : '', textStyle(36, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0 }))
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    change.on('pointerup', () => goTo(this, 'Team', { back: 'Account' }));

    const register = this.mode === 'register';
    this.form = showForm({
      at: (1050 + L.mid) / L.H,
      submit: register ? 'SIGN UP' : 'SIGN IN',
      fields: [
        {
          name: 'username',
          label: 'Username',
          type: 'text',
          autocomplete: 'username',
          maxLength: 20,
          hint: register ? '3 to 20 letters, numbers or _ (shown on the tables)' : undefined,
        },
        { name: 'password', label: 'Password', type: 'password', autocomplete: register ? 'new-password' : 'current-password', hint: register ? 'At least 6 characters' : undefined },
      ],
      onSubmit: async ({ username, password }) => {
        if (register) {
          if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return 'Use 3 to 20 letters, numbers or _';
          if (password.length < 6) return 'The password needs at least 6 characters';
        } else if (!username || !password) return 'Enter your username and password';
        try {
          const res = register ? await api.register(username, password, team.id) : await api.login(username, password);
          setAccount(res);
          await refreshAccount();
          sfx.whistle(1);
          goTo(this, 'Map');
          return null;
        } catch (e) {
          const err = e as { code?: string; message?: string };
          if (err.code === 'username_taken') return 'That username is taken. Try another!';
          if (err.code === 'bad_credentials') return "Username or password doesn't match";
          return err.message ?? 'Something went wrong. Try again.';
        }
      },
    });
  }
}
