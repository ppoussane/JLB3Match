/** A tiny History API router for paths under the app's base (/admin/). */
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Path below the base, without slashes at either end: '' | 'seasons' | 'levels/12'. */
export function currentPath(): string {
  const p = location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname;
  return p.replace(/^\/+|\/+$/g, '');
}

/**
 * The page an admin was sent from to sign in (?next=/race/): a page of this site outside the panel, such as a
 * game while only admins can open the games (ADMIN_ONLY on the server).
 */
export function nextPage(): string | null {
  const next = new URLSearchParams(location.search).get('next');
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (next === BASE || next.startsWith(`${BASE}/`) || next.startsWith(`${BASE}?`)) return null;
  return next;
}

type Guard = () => boolean;
let guard: Guard | null = null;

/** While set, navigating away asks first (used by editors with unsaved changes). */
export function setLeaveGuard(g: Guard | null): void {
  guard = g;
}

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  if (guard && !guard()) return;
  const url = `${BASE}/${to.replace(/^\/+/, '')}`;
  if (opts.replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  window.dispatchEvent(new Event('app:navigate'));
  window.scrollTo(0, 0);
}

export function usePath(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const update = (): void => setPath(currentPath());
    window.addEventListener('popstate', update);
    window.addEventListener('app:navigate', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('app:navigate', update);
    };
  }, []);
  return path;
}

/** What each list was last set to: the ?... of its address. */
const lastQuery = new Map<string, string>();

/** A list's address with the filters, order and page it was left with, for links back to it. */
export const asLeft = (path: string): string => path + (lastQuery.get(path) ?? '');

/**
 * A list's filters, order and page, kept in its address (?sort=newest&from=50), so they are still there after a look at
 * something in the list, or a reload. What is as in `defaults` stays out of the address. `from` (where the page of the
 * list starts) goes back to its default when anything else changes.
 */
export function useQuery<T extends Record<string, string>>(defaults: T): [T, (change: Partial<T>) => void] {
  const [path] = useState(currentPath);
  const read = (): T => {
    const q = new URLSearchParams(location.search);
    return Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, q.get(k) ?? v])) as T;
  };
  const [query, setQuery] = useState(read);
  const text = (q: T): string => {
    const set = Object.entries(q).filter(([k, v]) => v !== defaults[k]);
    return set.length ? `?${new URLSearchParams(set)}` : '';
  };
  lastQuery.set(path, text(query));
  useEffect(() => {
    // Back, forward, or a link to this same page.
    const update = (): void => {
      if (currentPath() === path) setQuery(read());
    };
    window.addEventListener('popstate', update);
    window.addEventListener('app:navigate', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('app:navigate', update);
    };
  }, []);
  const change = (c: Partial<T>): void => {
    const next = { ...query, ...('from' in defaults ? { from: defaults.from } : {}), ...c };
    history.replaceState(history.state, '', `${BASE}/${path}${text(next)}`);
    setQuery(next);
  };
  return [query, change];
}

export function Link({ to, className, children, title }: { to: string; className?: string; children: ReactNode; title?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={`${BASE}/${to.replace(/^\/+/, '')}`} className={className} onClick={onClick} title={title}>
      {children}
    </a>
  );
}
