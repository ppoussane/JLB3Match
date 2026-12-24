import { type ReactNode, useEffect, useState } from 'react';
import type { AdminInfo } from '@server/admin-api';
import { api, auth } from '../api';
import { count } from '../lib/format';
import { openChecksStore, openReportsStore, passwordRequestsStore, useOpenChecks, useOpenReports, usePasswordRequests } from '../lib/store';
import { Link } from '../router';

type Game = 'tarkib' | 'jaddeh';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** Sections whose pages it stands for, when there are more than its own. */
  match?: string[];
}

/** Each game has its own menu; Jaddeh's pages are all under race/. */
const GAMES: Record<Game, { name: string; home: string; play: string; nav: NavItem[] }> = {
  tarkib: {
    name: 'Tarkib',
    home: '',
    play: '/tarkib/',
    nav: [
      { to: '', label: 'Dashboard', icon: '◎' },
      { to: 'seasons', label: 'Seasons & levels', icon: '▦', match: ['seasons', 'levels'] },
      { to: 'teams', label: 'Teams & players', icon: '⛉' },
      { to: 'stadiums', label: 'Stadiums', icon: '⌂' },
      { to: 'leaderboards', label: 'Leaderboards', icon: '★' },
    ],
  },
  jaddeh: {
    name: 'Jaddeh',
    home: 'race',
    play: '/jaddeh/',
    nav: [
      { to: 'race', label: 'Overview', icon: '◎' },
      { to: 'race/levels', label: 'Levels', icon: '⛰' },
      { to: 'race/checks', label: 'Levels to check', icon: '✓' },
      { to: 'race/vehicles', label: 'Vehicles', icon: '⛟' },
      { to: 'race/players', label: 'Players', icon: '☺' },
      { to: 'race/coins', label: 'Coins', icon: '◉' },
      { to: 'race/reports', label: 'Bug reports', icon: '⚑' },
    ],
  },
};

/** An account is the same one in both games, and so are the admins. */
const BOTH: NavItem[] = [
  { to: 'users', label: 'Accounts', icon: '▤' },
  { to: 'admins', label: 'Admins', icon: '⚿' },
];

const GAME_KEY = 'games.admin.game';

/** The game whose menu to show: the page's own; on a page of both games, the one last looked at. */
function useGame(section: string): Game {
  const own: Game | null = section === 'race' ? 'jaddeh' : BOTH.some((n) => n.to === section) ? null : 'tarkib';
  useEffect(() => {
    try {
      if (own) localStorage.setItem(GAME_KEY, own);
    } catch {
      // storage blocked: those pages come with Tarkib's menu
    }
  }, [own]);
  if (own) return own;
  try {
    return localStorage.getItem(GAME_KEY) === 'jaddeh' ? 'jaddeh' : 'tarkib';
  } catch {
    return 'tarkib';
  }
}

/** How many of something wait for an admin (nothing when none do). */
function Waiting({ n, title }: { n: number; title: string }) {
  return n ? (
    <span className="nav-count" title={title}>
      {n}
    </span>
  ) : null;
}

export function Layout({ path, me, children }: { path: string; me: AdminInfo; children: ReactNode }) {
  const [section, page] = path.split('/');
  const here = section === 'race' && page ? `race/${page}` : section;
  const game = useGame(section);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  // How many players wait for a new password, players' levels for a look and bug reports for an answer: checked again on
  // every page.
  const requests = usePasswordRequests()?.length ?? 0;
  const checks = useOpenChecks();
  const levels = checks ? checks.waiting + checks.reported : 0;
  const reports = useOpenReports() ?? 0;
  useEffect(() => {
    passwordRequestsStore.refresh().catch(() => undefined);
    openChecksStore.refresh().catch(() => undefined);
    openReportsStore.refresh().catch(() => undefined);
  }, [path]);
  const levelsText = `${count(levels, 'level')} to check`;
  const reportsText = `${count(reports, 'bug report')} to answer`;
  const waiting: Record<string, ReactNode> = {
    'race/checks': <Waiting n={levels} title={levelsText} />,
    'race/reports': <Waiting n={reports} title={reportsText} />,
    users: <Waiting n={requests} title={`${count(requests, 'forgotten password')} to answer`} />,
  };
  const logout = async (): Promise<void> => {
    try {
      await api.post('/logout');
    } catch {
      // signed out locally either way
    }
    auth.set(null);
  };
  const link = (n: NavItem) => (
    <Link key={n.to} to={n.to} className={`nav-link${(n.match ?? [n.to]).includes(here) ? ' active' : ''}`}>
      <span className="nav-icon" aria-hidden>
        {n.icon}
      </span>
      {n.label}
      {waiting[n.to]}
    </Link>
  );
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
          <div className="game-switch">
            {(['tarkib', 'jaddeh'] as const).map((g) => (
              <Link key={g} to={GAMES[g].home} className={g === game ? 'active' : ''}>
                {GAMES[g].name}
                {g === 'jaddeh' && game !== g && <Waiting n={levels + reports} title={[levels && levelsText, reports && reportsText].filter(Boolean).join(', ')} />}
              </Link>
            ))}
          </div>
          {GAMES[game].nav.map(link)}
          <a href={GAMES[game].play} target="_blank" rel="noopener" className="nav-link">
            <span className="nav-icon" aria-hidden>
              ▶
            </span>
            Play {GAMES[game].name}
          </a>
          <div className="nav-heading">Both games</div>
          {BOTH.map(link)}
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
