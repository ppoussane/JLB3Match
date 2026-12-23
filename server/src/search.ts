/** Searches in the admin panel. */
import { normalizePhone } from './contact';

/** A LIKE pattern for text anywhere in a value. */
export const likeOf = (search: string): string => `%${search.replace(/[\\%_]/g, '\\$&')}%`;

/** Finds accounts (users u): by username, the email address or phone number players sign in with, or id. */
export function userSearch(search: string): { where: string; params: unknown[] } {
  const like = likeOf(search);
  let where = 'u.username LIKE ? OR u.email LIKE ? OR u.phone LIKE ?';
  const params: unknown[] = [like, like, like];
  // Phones are kept as +98912...: find 0912... (and Persian digits) too.
  const phone = normalizePhone(search);
  if (phone) {
    where += ' OR u.phone = ?';
    params.push(phone);
  }
  if (/^\d{1,10}$/.test(search)) {
    where += ' OR u.id = ?';
    params.push(Number(search));
  }
  return { where: `(${where})`, params };
}
