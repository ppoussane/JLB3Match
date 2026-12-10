/**
 * The signed-in player's account settings, as an HTML form over the account screen (scenes/AccountScene.ts): their
 * mobile number, where a new password goes if they forget theirs, and their password. After signing in with a
 * password an admin set (a forgotten-password request), the account screen opens it at once, so the player picks a
 * password only they know.
 */
import type { AccountSettings } from '../content/types';
import { digits, isFa, t } from '../i18n';
import { ApiFailure, api } from '../state/api';
import { type FormHandle, addFormStyles } from './dom';
import { PASSWORD_MIN, type Props, el, looksLikePhone } from './signin';

export interface SettingsOpts {
  /** Whose account it is (for password managers, next to the new password). */
  username: string;
  /** The player closed it. */
  onClose: () => void;
  /** The server no longer takes this device's sign-in (a password changed on another device, say): it has closed. */
  onExpired: () => void;
}

/** A number as the server keeps it, written the way Iranians type theirs (+989121234567 as 09121234567). */
const localPhone = (phone: string): string => digits(phone.startsWith('+98') ? `0${phone.slice(3)}` : phone);

const message = (e: unknown): string => (e instanceof ApiFailure ? e.message : t('Something went wrong. Try again.'));

export function showAccountSettings(opts: SettingsOpts): FormHandle {
  addFormStyles();
  // Dims the game and keeps taps off it while the settings are open.
  const backdrop = el('div', { className: 'md-backdrop' });
  const box = el('div', { className: 'md-form md-settings', dir: isFa ? 'rtl' : 'ltr' });

  let account: AccountSettings | null = null;
  /** The password part comes first after an admin's password, and stays there once it's changed. */
  let passwordFirst = false;
  let loadError = '';
  let closed = false;
  let phone = '';
  let phoneBusy = false;
  let phoneError = '';
  let phoneDone = '';
  let currentPassword = '';
  let newPassword = '';
  let passwordBusy = false;
  let passwordError = '';
  let passwordDone = '';

  const input = (name: string, value: string, set: (v: string) => void, props: Props<'input'>): HTMLInputElement => {
    const i = el('input', { id: `md-${name}`, name, value, autocapitalize: 'off', spellcheck: false, dir: 'ltr', className: 'md-ltr', ...props });
    i.addEventListener('input', () => set(i.value));
    return i;
  };
  const label = (text: string, i: HTMLInputElement) => el('label', { htmlFor: i.id, textContent: text });
  const link = (text: string, onClick: () => void, disabled = false) => {
    const b = el('button', { type: 'button', className: 'md-link', textContent: text, disabled });
    b.addEventListener('click', onClick);
    return b;
  };
  /** What happened to a part: its error, or that it worked. */
  const status = (error: string, done: string) =>
    error ? el('div', { className: 'md-error', role: 'alert', textContent: error }) : el('div', { className: 'md-ok', role: 'status', textContent: done });

  const close = (): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    box.remove();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || phoneBusy || passwordBusy) return;
    close();
    opts.onClose();
  };
  /** Whether `e` says the sign-in has expired: the settings close, and the account screen signs the player out (unless it's gone already). */
  const expired = (e: unknown): boolean => {
    if (!(e instanceof ApiFailure) || e.status !== 401) return false;
    if (!closed) {
      close();
      opts.onExpired();
    }
    return true;
  };

  function phonePart(): HTMLFormElement {
    const f = el('form', { className: 'md-part', noValidate: true });
    const i = input('phone', phone, (v) => (phone = v), {
      type: 'tel',
      inputMode: 'tel',
      autocomplete: 'tel',
      maxLength: 24,
      placeholder: digits('0912 345 6789'),
      disabled: phoneBusy,
    });
    f.append(
      label(t('Mobile number'), i),
      i,
      el('small', { textContent: t('For getting back into your account if you forget your password. Only admins see it.') }),
      el('button', { type: 'submit', textContent: phoneBusy ? t('One moment…') : t('SAVE NUMBER'), disabled: phoneBusy }),
    );
    if (account?.phone) f.append(link(t('Remove number'), () => void savePhone(null), phoneBusy));
    f.append(status(phoneError, phoneDone));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!phoneBusy) void savePhone(phone.trim() || null);
    });
    return f;
  }

  function passwordPart(): HTMLFormElement {
    const has = account?.hasPassword ?? true;
    const f = el('form', { className: 'md-part', noValidate: true });
    f.append(el('h3', { className: 'md-sub', textContent: has ? t('Change password') : t('Set a password') }));
    // Password managers file the new password under this name.
    const who = el('input', { type: 'text', name: 'username', autocomplete: 'username', value: opts.username, readOnly: true, tabIndex: -1, className: 'md-hidden' });
    who.setAttribute('aria-hidden', 'true');
    f.append(who);
    if (has) {
      const c = input('current-password', currentPassword, (v) => (currentPassword = v), { type: 'password', autocomplete: 'current-password', maxLength: 200, disabled: passwordBusy });
      f.append(label(t('Current password'), c), c);
    }
    const n = input('new-password', newPassword, (v) => (newPassword = v), { type: 'password', autocomplete: 'new-password', maxLength: 200, disabled: passwordBusy });
    f.append(
      label(t('New password'), n),
      n,
      el('small', { textContent: t('At least {n} characters.', { n: PASSWORD_MIN }) }),
      el('button', { type: 'submit', textContent: passwordBusy ? t('One moment…') : t('SAVE PASSWORD'), disabled: passwordBusy }),
      status(passwordError, passwordDone),
    );
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!passwordBusy) void savePassword();
    });
    return f;
  }

  function render(): void {
    if (closed) return;
    const nodes: Node[] = [el('h2', { className: 'md-title', textContent: t('Account settings') })];
    if (!account) {
      nodes.push(el('p', { className: loadError ? 'md-error' : 'md-msg', textContent: loadError || t('One moment…') }));
    } else {
      // A password an admin set: picking their own comes first.
      if (account.passwordReset) nodes.push(el('p', { className: 'md-note', textContent: t('An admin set this password for you. Pick a new one that only you know.') }));
      nodes.push(...(passwordFirst ? [passwordPart(), phonePart()] : [phonePart(), passwordPart()]));
    }
    nodes.push(
      link(t('Close'), () => {
        close();
        opts.onClose();
      }),
    );
    box.replaceChildren(...nodes);
  }

  async function load(): Promise<void> {
    try {
      account = await api.account();
      passwordFirst = account.passwordReset;
      phone = account.phone ? localPhone(account.phone) : '';
    } catch (e) {
      if (expired(e)) return;
      loadError = message(e);
    }
    render();
  }

  /** Saves the number, or removes it (null, or an emptied box). */
  async function savePhone(value: string | null): Promise<void> {
    phoneDone = '';
    // An empty box with no number saved: nothing to remove, so ask for one.
    if (value ? !looksLikePhone(value) : !account?.phone) {
      phoneError = t('Enter your mobile number, like 0912 345 6789.');
      return render();
    }
    phoneError = '';
    phoneBusy = true;
    render();
    try {
      account = await api.setPhone(value);
      phone = account.phone ? localPhone(account.phone) : '';
      phoneDone = account.phone ? t('Number saved') : t('Number removed');
    } catch (e) {
      if (expired(e)) return;
      phoneError = message(e);
    }
    phoneBusy = false;
    render();
  }

  async function savePassword(): Promise<void> {
    const has = account?.hasPassword ?? true;
    passwordDone = '';
    passwordError = has && !currentPassword ? t('Enter your current password.') : newPassword.length < PASSWORD_MIN ? t('Passwords need at least {n} characters.', { n: PASSWORD_MIN }) : '';
    if (passwordError) return render();
    passwordBusy = true;
    render();
    try {
      account = await api.changePassword({ ...(has ? { currentPassword } : {}), newPassword });
      currentPassword = '';
      newPassword = '';
      passwordDone = t('Password changed. Your other devices are signed out.');
    } catch (e) {
      if (expired(e)) return;
      passwordError = message(e);
    }
    passwordBusy = false;
    render();
  }

  // Keep taps on the settings away from the game underneath.
  for (const target of [backdrop, box]) {
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'wheel']) target.addEventListener(ev, (e) => e.stopPropagation());
  }
  window.addEventListener('keydown', onKey);
  render();
  document.body.append(backdrop, box);
  void load();
  return { close };
}
