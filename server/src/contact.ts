/** Email addresses and phone numbers for signing in with a one-time code: tidying them up, and the codes. */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

/** Persian (۰-۹) and Arabic-Indic (٠-٩) digits as 0-9: phones type them. */
export function westernDigits(s: string): string {
  return s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

const EMAIL_RE = /^[^\s@"<>(),;:\\[\]]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** An email address in lower case, or null if it doesn't look like one. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (s.length > 190 || !EMAIL_RE.test(s)) return null;
  const tld = s.slice(s.lastIndexOf('.') + 1);
  return /^[a-z]{2,}$|^xn--[a-z0-9-]+$/.test(tld) ? s : null;
}

/**
 * A mobile number as +<country><number>, or null. Iranian numbers may be typed the local way (09121234567,
 * 9121234567, 989121234567, 00989121234567), with spaces or dashes, in Persian digits; other countries need
 * their + or 00 prefix.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let s = westernDigits(raw).replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  // Iran: 09xx..., 9xx..., 989xx... and +989xx... are all the same mobile number.
  const ir = /^(?:\+?98|0)?(9\d{9})$/.exec(s);
  if (ir) return `+98${ir[1]}`;
  if (s.startsWith('+98')) return null; // an Iranian number that isn't a mobile one
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  return null;
}

export const CODE_LENGTH = 6;

/** A random six-digit code. */
export const newCode = (): string => String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');

/** Codes are stored hashed with what they were sent to, so a leaked table row can't be tried elsewhere. */
export const hashCode = (code: string, destination: string): string => createHash('sha256').update(`${destination}\n${code}`).digest('hex');

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** What a typed code looks like: six digits, any spacing, Persian digits allowed. */
export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = westernDigits(raw).replace(/\s+/g, '');
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(s) ? s : null;
}

/** "a•••@gmail.com" / "+98912•••4567", for logs. */
export function masked(destination: string): string {
  if (destination.includes('@')) {
    const [name, host] = destination.split('@');
    return `${name.slice(0, 1)}•••@${host}`;
  }
  return destination.length > 8 ? `${destination.slice(0, 6)}•••${destination.slice(-4)}` : '•••';
}
