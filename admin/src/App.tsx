import { useEffect, useState } from 'react';
import type { AdminInfo } from '@server/admin-api';
import { api, auth } from './api';
import { ConfirmHost, Spinner, Toasts } from './components/ui';
import { Layout } from './components/Layout';
import { Admins } from './pages/Admins';
import { Dashboard } from './pages/Dashboard';
import { Leaderboards } from './pages/Leaderboards';
import { LevelEditor } from './pages/LevelEditor';
import { Login } from './pages/Login';
import { SeasonPage } from './pages/SeasonPage';
import { Seasons } from './pages/Seasons';
import { Stadiums } from './pages/Stadiums';
import { TeamPage } from './pages/TeamPage';
import { Teams } from './pages/Teams';
import { racePage } from './pages/race';
import { Users } from './pages/Users';
import { nextPage, usePath } from './router';

function NoPage({ path }: { path: string }) {
  return (
    <div className="card">
      <h2>Page not found</h2>
      <p className="muted">There is nothing at /admin/{path}.</p>
    </div>
  );
}

function Page({ path, me }: { path: string; me: AdminInfo }) {
  const [section, id, raceId] = path.split('/');
  switch (section) {
    case '':
      return <Dashboard />;
    case 'seasons':
      return id ? <SeasonPage key={id} id={Number(id)} /> : <Seasons />;
    case 'levels':
      return <LevelEditor key={id} id={Number(id)} />;
    case 'teams':
      return id ? <TeamPage key={id} id={id === 'new' ? null : Number(id)} /> : <Teams />;
    case 'stadiums':
      return <Stadiums selected={id ? (id === 'new' ? 'new' : Number(id)) : null} />;
    case 'users':
      return <Users />;
    case 'leaderboards':
      return <Leaderboards />;
    case 'race':
      return racePage(id, raceId) ?? <NoPage path={path} />;
    case 'admins':
      return <Admins me={me} />;
    default:
      return <NoPage path={path} />;
  }
}

export function App() {
  const [token, setToken] = useState(auth.token);
  const [me, setMe] = useState<AdminInfo | null>(null);
  const path = usePath();

  useEffect(() => auth.subscribe(setToken), []);
  useEffect(() => {
    setMe(null);
    if (!token) return;
    api.get<{ admin: AdminInfo }>('/me').then(
      (r) => {
        // Sent here to sign in on the way to a game: go back to it (this answer set the games' cookie).
        const next = nextPage();
        if (next) location.replace(next);
        else setMe(r.admin);
      },
      () => undefined,
    );
  }, [token]);

  return (
    <>
      {!token ? (
        <Login />
      ) : !me ? (
        <div className="center-screen">
          <Spinner />
        </div>
      ) : (
        <Layout path={path} me={me}>
          <Page path={path} me={me} />
        </Layout>
      )}
      <Toasts />
      <ConfirmHost />
    </>
  );
}
