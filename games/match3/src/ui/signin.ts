/**
 * Signing in or up, as an HTML form over the game (real inputs: phones show the right keyboard and offer a
 * texted code above it). A mobile number first: a code comes by text message and signs in, or makes the
 * account (with a username) for a new number. "Continue with Google" is for players without an Iranian
 * mobile number (texts go to those only) or who'd rather, and a password for accounts made with one before
 * codes came in. New accounts are made with a code or Google only.
 */
import type { AuthResponse, GoogleSignIn, GoogleUsernameRequired } from '../content/types';
import { digits, isFa, t } from '../i18n';
import { ApiFailure, api } from '../state/api';
import { GoogleCodeError, googleClientId, googleReady, loadGoogle, requestGoogleCode } from '../state/google';
import { type FormHandle, addFormStyles } from './dom';

type Method = 'sms' | 'password';
type Step = 'address' | 'code' | 'username';
/** A Google account new here, picking its username: the server's ticket, and the Google account's address. */
type GoogleSignup = Pick<GoogleUsernameRequired, 'ticket' | 'email'>;

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

/** Google's four-colour "G", which its branding puts on the button unchanged. */
const GOOGLE_G = `<svg viewBox="0 0 48 48" aria-hidden="true">
<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
</svg>`;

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

const message = (e: unknown): string => (e instanceof ApiFailure || e instanceof GoogleCodeError ? e.message : t('Something went wrong. Try again.'));

/** The ticket and address in the server's answer to a Google account new here (409 username_required), if that's what `e` is. */
function googleSignup(e: unknown): GoogleSignup | null {
  if (!(e instanceof ApiFailure) || e.code !== 'username_required') return null;
  const { ticket, email } = e.body as Partial<GoogleUsernameRequired>;
  return typeof ticket === 'string' && typeof email === 'string' ? { ticket, email } : null;
}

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
  let closed = false;
  /** A Google account new here is picking its username: the other ways in wait until "Change" goes back. */
  let signup: GoogleSignup | null = null;
  /** The server's Google client id, once it has said it offers Google (null: no Google button). */
  let googleId: string | null = null;
  /** Google's script: its button waits while it loads, and works anyway after a failure (to say so and try again). */
  let script: 'loading' | 'ready' | 'failed' = googleReady() ? 'ready' : 'loading';
  /** What went wrong with "Continue with Google", shown under its button. */
  let googleError = '';
  /** The "or", Google's button and its error. Redrawn on their own as Google's script loads, so a box being typed in keeps its cursor. */
  const googleBox = el('div');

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
    signup = null;
    error = '';
    googleError = '';
    render(true);
  };

  /** Fills googleBox (left empty while the server hasn't offered Google). */
  function renderGoogle(): void {
    if (!googleId) return googleBox.replaceChildren();
    const button = el('button', { type: 'button', className: 'md-google', innerHTML: GOOGLE_G, disabled: busy || script === 'loading' }, el('span', { textContent: t('Continue with Google') }));
    button.addEventListener('click', continueWithGoogle);
    googleBox.replaceChildren(el('div', { className: 'md-or', textContent: t('or') }), button, ...(googleError ? [el('div', { className: 'md-error', textContent: googleError })] : []));
  }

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
    } else if (signup) {
      const email = el('b', { dir: 'ltr', textContent: signup.email });
      const [before, after] = t('New account with Google: {email}').split('{email}');
      nodes.push(el('p', { className: 'md-msg' }, before, email, after ?? '', ' ', link(t('Change'), () => go('sms'))));
      const u = input('username', username, (v) => (username = v), { type: 'text', autocomplete: 'username', maxLength: 20 });
      nodes.push(label(t('Pick a username for your new account'), u), u, el('small', { textContent: t('Your username is shown on the tables. Only English letters, digits and _ are allowed.') }));
      main = u;
    } else if (step === 'address') {
      const a = input('address', address, (v) => (address = v), { type: 'tel', inputMode: 'tel', autocomplete: 'tel', maxLength: 24, placeholder: digits('0912 345 6789') });
      nodes.push(label(t('Mobile number'), a), a);
      main = a;
    } else {
      const shownTo = el('b', { dir: 'ltr', textContent: digits(sentTo) });
      const [before, after] = t('We texted a code to {to}').split('{to}');
      nodes.push(el('p', { className: 'md-msg' }, before, shownTo, after ?? '', ' ', link(t('Change'), () => go('sms'))));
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
      : signup || step === 'username'
        ? t('CREATE ACCOUNT')
        : method === 'password' || step === 'code'
          ? t('SIGN IN')
          : t('SEND CODE');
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
    } else if (method === 'password') {
      nodes.push(el('div', { className: 'md-links' }, link(t('Sign in with your mobile number'), () => go('sms'))));
    } else if (!signup) {
      renderGoogle();
      nodes.push(
        el('small', { className: 'md-center', textContent: t('New here? The code makes your account. No password to remember.') }),
        googleBox,
        el('div', { className: 'md-links' }, link(t('Made your account with a password? Sign in with it'), () => go('password'))),
      );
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
    if (westernDigits(to).replace(/\D/g, '').length < 10) return fail(t('Enter your mobile number, like 0912 345 6789.'));
    error = '';
    working(true);
    try {
      const sent = await api.sendCode('sms', to);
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
      const res = await api.verifyCode({ channel: 'sms', to: sentTo, code: typed, challenge, ...(step === 'username' ? { username: name } : {}) });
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

  /** Loads Google's script for its button (again after a failed try). */
  function loadScript(): void {
    if (googleReady()) {
      script = 'ready';
      return renderGoogle();
    }
    script = 'loading';
    renderGoogle();
    loadGoogle().then(() => (script = 'ready'), () => (script = 'failed')).then(() => renderGoogle());
  }

  /** "Continue with Google": its window opens straight from the click (an await first and browsers block it). */
  function continueWithGoogle(): void {
    if (busy || !googleId) return;
    error = '';
    googleError = '';
    if (script === 'failed') {
      googleError = t("Couldn't load Google sign-in. Check your connection and try again.");
      loadScript();
    } else {
      requestGoogleCode(googleId).then(
        (googleCode) => {
          if (!closed) void signInWithGoogle({ code: googleCode });
        },
        (e: unknown) => {
          // Closing Google's window or saying no there needs no message.
          if (e instanceof GoogleCodeError && e.problem === 'cancelled') return;
          googleError = message(e);
          renderGoogle();
        },
      );
    }
    render();
  }

  /** Signs in with Google's code (a Google account new here then picks its username), or makes the new account. */
  async function signInWithGoogle(req: GoogleSignIn): Promise<void> {
    error = '';
    googleError = '';
    working(true);
    try {
      await opts.onSignedIn(await api.googleSignIn(req));
      return;
    } catch (e) {
      const next = googleSignup(e);
      if (next) {
        signup = next;
      } else if (signup && !(e instanceof ApiFailure && e.code === 'google_expired')) {
        // A taken name, say: pick another.
        error = message(e);
      } else {
        // Back to Google's button, and an old ticket means signing in with Google again.
        signup = null;
        googleError = message(e);
      }
    }
    busy = false;
    render(signup !== null);
  }

  async function pickGoogleUsername(ticket: string): Promise<void> {
    const name = username.trim();
    if (!USERNAME_RE.test(name)) return fail(t('Usernames are 3 to 20 English letters, digits or underscores.'));
    await signInWithGoogle({ ticket, username: name });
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
    googleError = '';
    void (method === 'password' ? signInWithPassword() : signup ? pickGoogleUsername(signup.ticket) : step === 'address' ? send() : verify());
  });
  render();
  document.body.appendChild(form);
  // Asks the server whether it offers Google (once per page load), and loads Google's script for its button.
  void googleClientId().then((id) => {
    if (!id || closed) return;
    googleId = id;
    loadScript();
  });
  return {
    close: () => {
      closed = true;
      clearInterval(timer);
      form.remove();
    },
  };
}
