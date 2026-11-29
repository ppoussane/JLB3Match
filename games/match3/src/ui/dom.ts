/**
 * A small HTML form floating over the game, for typing a username and password: real inputs give
 * phones their own keyboard, autofill and password managers. Styled to match the game.
 */
import { FONT_BODY, FONT_DISPLAY } from '../art/fonts';

export interface FormField {
  name: string;
  label: string;
  type: 'text' | 'password';
  autocomplete: string;
  maxLength?: number;
  hint?: string;
}

export interface FormOpts {
  fields: FormField[];
  submit: string;
  /** Vertical centre of the form, as a share of the screen height. */
  at?: number;
  /** Returns an error message to show, or null when done. */
  onSubmit: (values: Record<string, string>) => Promise<string | null>;
}

export interface FormHandle {
  close(): void;
}

let styled = false;

function addStyles(): void {
  if (styled) return;
  styled = true;
  const css = document.createElement('style');
  css.textContent = `
.md-form{position:fixed;left:50%;transform:translate(-50%,-50%);width:min(86vw,440px);box-sizing:border-box;
  padding:20px 20px 16px;border-radius:22px;background:rgba(13,27,61,.97);border:2px solid rgba(255,255,255,.14);
  box-shadow:0 10px 30px rgba(0,0,0,.5);font-family:${FONT_BODY};color:#fff;z-index:10;
  -webkit-user-select:text;user-select:text;touch-action:auto}
.md-form label{display:block;font-size:15px;font-weight:600;color:#9fc3ff;margin:10px 2px 6px}
.md-form input{display:block;width:100%;box-sizing:border-box;font:600 18px ${FONT_BODY};color:#0b1630;
  padding:12px 14px;border-radius:14px;border:3px solid #33497f;background:#f4f7ff;outline:none}
.md-form input:focus{border-color:#ffcf3a}
.md-form small{display:block;font-size:13px;color:#8ea3c9;margin:5px 2px 0}
.md-form button{display:block;width:100%;margin-top:18px;padding:13px;border:0;border-radius:999px;cursor:pointer;
  font:24px ${FONT_DISPLAY};letter-spacing:.5px;color:#fff;background:linear-gradient(#7cf27c,#1ea83c);
  box-shadow:0 5px 0 #146b2a;text-shadow:0 2px 0 rgba(0,0,0,.35)}
.md-form button:disabled{opacity:.6;cursor:default}
.md-form .md-error{min-height:20px;margin-top:10px;font-size:15px;font-weight:600;color:#ff9b9b;text-align:center}
`;
  document.head.appendChild(css);
}

export function showForm(opts: FormOpts): FormHandle {
  addStyles();
  const form = document.createElement('form');
  form.className = 'md-form';
  form.style.top = `${(opts.at ?? 0.5) * 100}%`;
  form.noValidate = true;
  const inputs: HTMLInputElement[] = [];
  for (const f of opts.fields) {
    const label = document.createElement('label');
    label.textContent = f.label;
    label.htmlFor = `md-${f.name}`;
    const input = document.createElement('input');
    input.id = `md-${f.name}`;
    input.name = f.name;
    input.type = f.type;
    input.setAttribute('autocomplete', f.autocomplete);
    input.autocapitalize = 'off';
    input.spellcheck = false;
    if (f.maxLength) input.maxLength = f.maxLength;
    form.append(label, input);
    if (f.hint) {
      const hint = document.createElement('small');
      hint.textContent = f.hint;
      form.append(hint);
    }
    inputs.push(input);
  }
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = opts.submit;
  const error = document.createElement('div');
  error.className = 'md-error';
  form.append(button, error);
  // Keep taps on the form away from the game underneath.
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'wheel']) form.addEventListener(ev, (e) => e.stopPropagation());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const values = Object.fromEntries(inputs.map((i) => [i.name, i.value.trim()]));
    if (opts.fields.some((f) => f.type === 'password')) {
      for (const i of inputs) if (i.type === 'password') values[i.name] = i.value;
    }
    button.disabled = true;
    error.textContent = '';
    void opts.onSubmit(values).then((msg) => {
      button.disabled = false;
      if (msg) error.textContent = msg;
    });
  });
  document.body.appendChild(form);
  return { close: () => form.remove() };
}
