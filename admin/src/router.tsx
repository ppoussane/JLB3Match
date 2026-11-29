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
