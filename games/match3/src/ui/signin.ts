/**
 * Signing in or up, as an HTML form over the game (real inputs: phones show the right keyboard and offer a
 * texted code above it). A mobile number first: a code comes by text message and signs in, or makes the
 * account (with a username) for a new number. Email codes are for players without an Iranian mobile number,
 * and a password for accounts made with one before codes came in. New accounts are made with a code only.
 */
import type { AuthResponse, CodeChannel } from '../content/types';
import { digits, isFa, t } from '../i18n';
import { ApiFailure, api } from '../state/api';
import { type FormHandle, addFormStyles } from './dom';

type Method = CodeChannel | 'password';
type Step = 'address' | 'code' | 'username';

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SignInOpts {
  /** Vertical centre of the form, as a share of the screen height. */
  at: number;
  /** Signed in or up: the scene takes it from here (throw to show an error instead). */
  onSignedIn: (res: AuthResponse) => Promise<void>;
}

type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>>;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

/** Persian and Arabic digits typed in a code, as 0-9. */
const westernDigits = (s: string): string =>
  s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

const message = (e: unknown): string => (e instanceof ApiFailure ? e.message : t('Something went wrong. Try again.'));

export function showSignInForm(opts: SignInOpts): FormHandle {
  addFormStyles();
  const form = el('form', { className: 'md-form', dir: isFa ? 'rtl' : 'ltr', noValidate: true });
  form.style.top = `${opts.at * 100}%`;

  let method: Method = 'sms';
  let step: Step = 'address';
  let address = '';
  let sentTo = '';
  /** Goes back with the code: only this device has it. */
  let challenge = '';
  let code = '';
  let username = '';
  let password = '';
  let error = '';
  let busy = false;
  let resendAt = 0;
  let timer = 0;

  const input = (name: string, value: string, set: (v: string) => void, props: Props<'input'>): HTMLInputElement => {
    const i = el('input', { id: `md-${name}`, name, value, autocapitalize: 'off', spellcheck: false, dir: 'ltr', className: 'md-ltr', disabled: busy, ...props });
    i.addEventListener('input', () => set(i.value));
    return i;
  };
  const label = (text: string, i: HTMLInputElement) => el('label', { htmlFor: i.id, textContent: text });
  const link = (text: string, onClick: () => void) => {
    const b = el('button', { type: 'button', className: 'md-link', textContent: text, disabled: busy });
    b.addEventListener('click', onClick);
    return b;
  };
  const go = (next: Method) => {
    method = next;
    step = 'address';
    error = '';
    render(true);
  };

  /** Draws the form for the current step; `focus` puts the cursor in its main box (not on first show). */
  function render(focus = false): void {
    clearInterval(timer);
    const nodes: Node[] = [];
    let main: HTMLInputElement | null = null;
    if (method === 'password') {
      const u = input('username', username, (v) => (username = v), { type: 'text', autocomplete: 'username', maxLength: 20 });
      const p = input('password', password, (v) => (password = v), { type: 'password', autocomplete: 'current-password', maxLength: 200 });
      nodes.push(label(t('Username'), u), u, label(t('Password'), p), p);
      main = u;
    } else if (step === 'address') {
      const sms = method === 'sms';
      const a = input(
        'address',
        address,
        (v) => (address = v),
        sms
          ? { type: 'tel', inputMode: 'tel', autocomplete: 'tel', maxLength: 24, placeholder: digits('0912 345 6789') }
          : { type: 'email', inputMode: 'email', autocomplete: 'email', maxLength: 190, placeholder: 'name@example.com' },
      );
      nodes.push(label(sms ? t('Mobile number') : t('Email address'), a), a);
      main = a;
    } else {
      const shownTo = el('b', { dir: 'ltr', textContent: method === 'sms' ? digits(sentTo) : sentTo });
      const [before, after] = t(method === 'email' ? 'We emailed a code to {to}' : 'We texted a code to {to}').split('{to}');
      nodes.push(el('p', { className: 'md-msg' }, before, shownTo, after ?? '', ' ', link(t('Change'), () => go(method))));
      const c = input('code', code, (v) => (code = v), { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 12, className: 'md-ltr md-code' });
      c.disabled = busy || step === 'username';
      nodes.push(label(t('6-digit code'), c), c);
      main = c;
      if (step === 'username') {
        const u = input('username', username, (v) => (username = v), { type: 'text', autocomplete: 'username', maxLength: 20 });
        nodes.push(label(t('Pick a username for your new account'), u), u, el('small', { textContent: t('Your username is shown on the tables. Only English letters, digits and _ are allowed.') }));
        main = u;
      }
    }

    const submitText = busy
      ? t('One moment…')
      : method === 'password' || step === 'code'
        ? t('SIGN IN')
        : step === 'address'
          ? t('SEND CODE')
          : t('CREATE ACCOUNT');
    nodes.push(el('button', { type: 'submit', textContent: submitText, disabled: busy }), el('div', { className: 'md-error', textContent: error }));

    if (method !== 'password' && step !== 'address') {
      const resend = link('', () => void send());
      const tick = () => {
        const wait = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
        resend.textContent = wait > 0 ? t('Send a new code in {s} s', { s: wait }) : t('Send a new code');
        resend.disabled = busy || wait > 0;
      };
      tick();
      timer = window.setInterval(tick, 500);
      nodes.push(resend);
    } else {
      if (method === 'sms') nodes.push(el('small', { className: 'md-center', textContent: t('New here? The code makes your account. No password to remember.') }));
      const links = el('div', { className: 'md-links' });
      if (method !== 'sms') links.append(link(t('Sign in with your mobile number'), () => go('sms')));
      if (method === 'sms') links.append(link(t('No Iranian mobile number? Use your email'), () => go('email')));
      if (method !== 'password') links.append(link(t('Made your account with a password? Sign in with it'), () => go('password')));
      nodes.push(links);
    }
    form.replaceChildren(...nodes);
    if (focus) main?.focus();
  }

  const working = (on: boolean) => {
    busy = on;
    render();
  };

  async function send(): Promise<void> {
    const to = address.trim();
    if (method === 'email' && !EMAIL_RE.test(to)) return fail(t('Enter your email address, like name@example.com.'));
    if (method === 'sms' && westernDigits(to).replace(/\D/g, '').length < 10) return fail(t('Enter your mobile number, like 0912 345 6789.'));
    error = '';
    working(true);
    try {
      const sent = await api.sendCode(method as CodeChannel, to);
      sentTo = sent.to;
      challenge = sent.challenge;
      code = '';
      resendAt = Date.now() + sent.resendIn * 1000;
      step = 'code';
    } catch (e) {
      error = message(e);
    }
    busy = false;
    render(step === 'code' && !error);
  }

  async function verify(): Promise<void> {
    const typed = westernDigits(code).replace(/\D/g, '');
    if (typed.length !== 6) return fail(t('Enter the 6-digit code.'));
    const name = username.trim();
    if (step === 'username' && !USERNAME_RE.test(name)) return fail(t('Usernames are 3 to 20 English letters, digits or underscores.'));
    error = '';
    working(true);
    try {
      const res = await api.verifyCode({ channel: method as CodeChannel, to: sentTo, code: typed, challenge, ...(step === 'username' ? { username: name } : {}) });
      await opts.onSignedIn(res);
      return;
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'username_required') {
        step = 'username';
      } else {
        if (e instanceof ApiFailure && e.code === 'code_expired') step = 'address';
        error = message(e);
      }
    }
    busy = false;
    render(true);
  }

  async function signInWithPassword(): Promise<void> {
    const name = username.trim();
    if (!name || !password) return fail(t('Enter your username and password.'));
    error = '';
    working(true);
    try {
      await opts.onSignedIn(await api.login(name, password));
      return;
    } catch (e) {
      error = message(e);
    }
    busy = false;
    render();
  }

  function fail(text: string): void {
    error = text;
    render();
  }

  // Keep taps on the form away from the game underneath.
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'wheel']) form.addEventListener(ev, (e) => e.stopPropagation());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    void (method === 'password' ? signInWithPassword() : step === 'address' ? send() : verify());
  });
  render();
  document.body.appendChild(form);
  return {
    close: () => {
      clearInterval(timer);
      form.remove();
    },
  };
}
