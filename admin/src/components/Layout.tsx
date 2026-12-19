import { type ReactNode, useEffect, useState } from 'react';
import type { AdminInfo } from '@server/admin-api';
import { api, auth } from '../api';
import { passwordRequestsStore, usePasswordRequests } from '../lib/store';
import { Link } from '../router';

const NAV: { to: string; label: string; icon: string; match: string[] }[] = [
  { to: '', label: 'Dashboard', icon: '◎', match: [''] },
  { to: 'seasons', label: 'Seasons & levels', icon: '▦', match: ['seasons', 'levels'] },
  { to: 'teams', label: 'Teams & players', icon: '⛉', match: ['teams'] },
  { to: 'stadiums', label: 'Stadiums', icon: '⌂', match: ['stadiums'] },
  { to: 'users', label: 'Players', icon: '☺', match: ['users'] },
  { to: 'leaderboards', label: 'Leaderboards', icon: '★', match: ['leaderboards'] },
  { to: 'race', label: 'Jaddeh', icon: '⛰', match: ['race'] },
  { to: 'admins', label: 'Admins', icon: '⚿', match: ['admins'] },
];

/** The games on this server. */
const GAMES = [
  { href: '/tarkib/', label: 'Tarkib' },
  { href: '/jaddeh/', label: 'Jaddeh' },
];

export function Layout({ path, me, children }: { path: string; me: AdminInfo; children: ReactNode }) {
  const section = path.split('/')[0];
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  // How many players wait for a new password, checked again on every page.
  const requests = usePasswordRequests();
  useEffect(() => {
    passwordRequestsStore.refresh().catch(() => undefined);
  }, [path]);
  const logout = async (): Promise<void> => {
    try {
      await api.post('/logout');
    } catch {
      // signed out locally either way
    }
    auth.set(null);
  };
  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-ball" aria-hidden>
            ★
          </span>
          <span>
            Chareh Games <small>admin</small>
          </span>
          <button type="button" className="nav-toggle" aria-label="Menu" onClick={() => setOpen(!open)}>
            ☰
          </button>
        </div>
        <nav>
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className={`nav-link${n.match.includes(section) ? ' active' : ''}`}>
              <span className="nav-icon" aria-hidden>
                {n.icon}
              </span>
              {n.label}
              {n.to === 'users' && !!requests?.length && (
                <span className="nav-count" title={`${requests.length} forgotten password${requests.length === 1 ? '' : 's'} to answer`}>
                  {requests.length}
                </span>
              )}
            </Link>
          ))}
          <div className="nav-heading">Play</div>
          {GAMES.map((g) => (
            <a key={g.href} href={g.href} target="_blank" rel="noopener" className="nav-link">
              <span className="nav-icon" aria-hidden>
                ▶
              </span>
              {g.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className="muted-light">Signed in as {me.username}</span>
          <button type="button" className="link-btn" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
