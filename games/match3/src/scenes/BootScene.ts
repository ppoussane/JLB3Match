import Phaser from 'phaser';
import { buildCommonTextures, loadImages } from '../art/textures';
import { sfx } from '../audio/sfx';
import { GAME_W, textStyle } from '../config';
import type { LevelDef } from '../core/types';
import { t } from '../i18n';
import { content, homeStadium, loadContent, teamById } from '../state/content';
import { refreshAccount, save } from '../state/save';
import { syncWallet } from '../state/wallet';
import { layout } from '../ui/layout';

/** A level sent by the admin panel's "Play test" button: #playtest=<base64url of the level JSON>[&pitch=rrggbb]. */
function playtestLevel(): LevelDef | null {
  const m = /[#&]playtest=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
    const level = JSON.parse(new TextDecoder().decode(bytes)) as LevelDef;
    return level && Array.isArray(level.goals) && level.rows > 0 ? { ...level, id: level.id ?? 0 } : null;
  } catch {
    return null;
  }
}

/** Draws the placeholder art, fetches the content and the player's account, then opens the title screen. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    sfx.muted = save.muted;
    this.add.text(GAME_W / 2, layout.H / 2, t('Warming up…'), textStyle(56)).setOrigin(0.5);
    // Let the loading text render for a frame before the (synchronous) texture work.
    this.time.delayedCall(30, () => void this.boot());
  }

  private async boot(): Promise<void> {
    buildCommonTextures(this);
    await loadContent();
    await refreshAccount();
    syncWallet();
    const team = teamById(save.team);
    await loadImages(this, [...content.teams.map((t) => t.badge), ...team.players.map((p) => p.photo), homeStadium(team).image]);
    const test = playtestLevel();
    if (test) {
      const pitch = /[#&]pitch=([0-9a-fA-F]{6})\b/.exec(location.hash)?.[1];
      history.replaceState(null, '', location.pathname + location.search);
      this.scene.start('Game', { playtest: test, pitch: pitch ? `#${pitch}` : undefined });
    } else this.scene.start('Title');
  }
}
