import type { AdminTeam } from '@server/admin-api';
import { api } from '../api';
import { Crest } from '../components/art';
import { Button, ErrorBox, MoveButtons, PageHeader, Spinner, moved, toastError } from '../components/ui';
import { num } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { teamsStore, useStadiums } from '../lib/store';
import { Link, navigate } from '../router';

/** A team needs this many players to appear in the game. */
export const MIN_SQUAD = 6;

export function Teams() {
  const teams = useLoad(() => teamsStore.refresh(), []);
  const stadiums = useStadiums();
  const stadiumName = new Map((stadiums ?? []).map((s) => [s.id, s.name]));
  const list = teams.data;

  const move = async (from: number, to: number): Promise<void> => {
    const next = moved(list ?? [], from, to);
    teams.setData(next);
    teamsStore.set(next);
    try {
      await api.put('/teams/order', { ids: next.map((t) => t.id) });
    } catch (e) {
      toastError(e);
      void teams.reload();
    }
  };

  return (
    <>
      <PageHeader title="Teams & players">
        <Button kind="primary" onClick={() => navigate('teams/new')}>
          New team
        </Button>
      </PageHeader>
      <p className="page-intro">Players pick one of these clubs. A club appears in the game once its squad has at least {MIN_SQUAD} players.</p>
      {teams.error && <ErrorBox error={teams.error} onRetry={teams.reload} />}
      {!list ? (
        teams.loading && <Spinner />
      ) : (
        <div className="team-grid">
          {list.map((t: AdminTeam, i) => (
            <div key={t.id} className="team-card">
              <Link to={`teams/${t.id}`} className="team-card-main">
                <Crest team={t} size={56} />
                <div>
                  <div className="row-title">{t.name}</div>
                  <div className="row-meta">
                    <span>{t.short}</span>
                    <span>{stadiumName.get(t.stadiumId) ?? 'No stadium'}</span>
                  </div>
                  <div className="row-meta">
                    <span className={t.players.length < MIN_SQUAD ? 'warning-text' : ''}>
                      {t.players.length} player{t.players.length === 1 ? '' : 's'}
                      {t.players.length < MIN_SQUAD && ` · needs ${MIN_SQUAD} to appear in the game`}
                    </span>
                    <span>{num(t.fans)} fans</span>
                  </div>
                </div>
              </Link>
              <MoveButtons index={i} count={list.length} onMove={move} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
