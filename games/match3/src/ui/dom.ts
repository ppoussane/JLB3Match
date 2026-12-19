/**
 * HTML forms floating over the game (ui/signin.ts, ui/settings.ts): real inputs give phones their own keyboard,
 * autofill and texted codes. Styled to match the game.
 */
import { FONT_BODY, FONT_DISPLAY } from '../art/fonts';

export interface FormHandle {
  close(): void;
}

let styled = false;

/** The forms' look (ui/signin.ts and ui/settings.ts). */
export function addFormStyles(): void {
  if (styled) return;
  styled = true;
  const css = document.createElement('style');
  css.textContent = `
.md-form{position:fixed;left:50%;transform:translate(-50%,-50%);width:min(86vw,440px);box-sizing:border-box;overflow-y:auto;
  padding:20px 20px 16px;border-radius:22px;background:rgba(13,27,61,.97);border:2px solid rgba(255,255,255,.14);
  box-shadow:0 10px 30px rgba(0,0,0,.5);font-family:${FONT_BODY};color:#fff;z-index:10;
  -webkit-user-select:text;user-select:text;touch-action:auto}
.md-form label{display:block;font-size:15px;font-weight:600;color:#9fc3ff;margin:10px 2px 6px}
.md-form input{display:block;width:100%;box-sizing:border-box;font:600 18px ${FONT_BODY};color:#0b1630;
  padding:12px 14px;border-radius:14px;border:3px solid #33497f;background:#f4f7ff;outline:none}
.md-form input:focus{border-color:#ffcf3a}
.md-form input::placeholder{font-weight:400;color:#9aa6bf;opacity:1}
.md-form small{display:block;font-size:13px;color:#8ea3c9;margin:5px 2px 0}
.md-form button{display:block;width:100%;margin-top:18px;padding:13px;border:0;border-radius:999px;cursor:pointer;
  font:24px ${FONT_DISPLAY};letter-spacing:.5px;color:#fff;background:linear-gradient(#7cf27c,#1ea83c);
  box-shadow:0 5px 0 #146b2a;text-shadow:0 2px 0 rgba(0,0,0,.35)}
.md-form button:disabled{opacity:.6;cursor:default}
.md-form .md-error{min-height:20px;margin-top:10px;font-size:15px;font-weight:600;color:#ff9b9b;text-align:center}
.md-form input.md-code{font-size:26px;letter-spacing:.35em;text-align:center}
.md-form[dir=rtl] input.md-ltr:not(.md-code){text-align:right}
.md-form input:disabled{opacity:.6}
.md-form .md-msg{margin:2px 2px 4px;font-size:15px;font-weight:600;color:#cfe0ff;text-align:center;line-height:1.5}
.md-form .md-msg b{color:#fff;unicode-bidi:isolate;overflow-wrap:anywhere}
.md-form .md-center{text-align:center;margin-top:10px}
.md-form .md-links{display:flex;flex-direction:column;align-items:center;margin-top:6px}
.md-form .md-or{display:flex;align-items:center;gap:10px;margin:10px 2px 0;font-size:13px;font-weight:600;color:#8ea3c9}
.md-form .md-or::before,.md-form .md-or::after{content:"";flex:1;height:1px;background:rgba(255,255,255,.18)}
.md-form button.md-google{display:flex;align-items:center;justify-content:center;gap:10px;margin:10px 0 8px;padding:9px 12px;
  border:1px solid #747775;font:20px ${FONT_DISPLAY};color:#1f1f1f;background:#fff;box-shadow:0 4px 0 #aab6cc;text-shadow:none}
.md-form button.md-google svg{flex:none;width:20px;height:20px}
.md-form button.md-link{display:inline-block;width:auto;margin:4px auto 0;padding:4px 6px;border:0;border-radius:6px;
  font:600 15px ${FONT_BODY};letter-spacing:0;color:#9fc3ff;background:none;box-shadow:none;text-shadow:none;text-decoration:underline}
.md-form > button.md-link{display:block;margin:10px auto 0}
.md-form .md-msg button.md-link{display:inline;margin:0;padding:0 4px;font-size:14px}
.md-form button.md-link:disabled{color:#6f84ab;text-decoration:none;opacity:1}
.md-form .md-ok{min-height:20px;margin-top:10px;font-size:15px;font-weight:600;color:#8ff0a4;text-align:center}
.md-backdrop{position:fixed;inset:0;background:rgba(2,7,19,.6);z-index:9;touch-action:none}
.md-form.md-settings{top:50%;max-height:calc(100% - 16px)}
.md-form .md-title{margin:0 2px 4px;font:30px ${FONT_DISPLAY};letter-spacing:.5px;color:#ffcf3a;text-align:center;
  text-shadow:0 2px 0 rgba(0,0,0,.35)}
.md-form .md-sub{margin:4px 2px 0;font:22px ${FONT_DISPLAY};letter-spacing:.5px;color:#fff}
.md-form .md-part > button.md-link{display:block;margin:10px auto 0}
.md-form .md-part + .md-part{margin-top:10px;padding-top:12px;border-top:1px solid rgba(255,255,255,.14)}
.md-form .md-note{margin:6px 0 10px;padding:10px 12px;border-radius:14px;background:rgba(255,207,58,.14);
  border:1px solid rgba(255,207,58,.45);font-size:15px;font-weight:600;color:#ffe9a8;line-height:1.5;text-align:center}
.md-form input.md-hidden{position:absolute;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none}
`;
  document.head.appendChild(css);
}
