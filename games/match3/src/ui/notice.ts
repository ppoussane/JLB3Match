/** A short message over the game, whatever screen is showing (coins arriving as a gift, say). */
import { FONT_DISPLAY } from '../art/fonts';
import { isFa } from '../i18n';

let styled = false;

function addStyles(): void {
  if (styled) return;
  styled = true;
  const css = document.createElement('style');
  css.textContent = `
.md-notice{position:fixed;left:50%;top:calc(env(safe-area-inset-top, 0px) + 14%);transform:translate(-50%,-16px);opacity:0;
  width:max-content;max-width:86vw;box-sizing:border-box;padding:12px 24px;border-radius:999px;background:rgba(13,27,61,.97);border:2px solid #ffcf3a;
  box-shadow:0 8px 24px rgba(0,0,0,.5);font:24px ${FONT_DISPLAY};letter-spacing:.5px;color:#ffe066;text-align:center;
  text-shadow:0 2px 0 rgba(0,0,0,.35);z-index:20;pointer-events:none;transition:opacity .3s,transform .3s}
.md-notice.md-in{opacity:1;transform:translate(-50%,0)}`;
  document.head.append(css);
}

export function showNotice(text: string, ms = 3500): void {
  addStyles();
  const el = document.createElement('div');
  el.className = 'md-notice';
  el.dir = isFa ? 'rtl' : 'ltr';
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('md-in')));
  setTimeout(() => {
    el.classList.remove('md-in');
    setTimeout(() => el.remove(), 400);
  }, ms);
}
