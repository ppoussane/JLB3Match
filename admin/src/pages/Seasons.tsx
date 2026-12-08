import { useState } from 'react';
import type { AdminSeason } from '@server/admin-api';
import { api } from '../api';
import { Button, Card, ErrorBox, Field, Modal, MoveButtons, PageHeader, Spinner, StatusPill, moved, toast, toastError } from '../components/ui';
import { date } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { useStadiums } from '../lib/store';
import { Link, navigate } from '../router';

export function venueText(s: Pick<AdminSeason, 'venue' | 'stadiums'>, names: Map<number, string>): string {
  if (s.venue === 'home') return "Each player's home stadium";
  if (s.stadiums.length === 0) return 'No stadiums yet';
  if (s.stadiums.length === 1) return `All at ${names.get(s.stadiums[0]) ?? '?'}`;
  return s.stadiums.map((id) => names.get(id) ?? '?').join(' → ');
}

export function windowText(s: Pick<AdminSeason, 'startsAt' | 'endsAt'>): string {
  if (!s.startsAt && !s.endsAt) return 'Competition always open';
  if (s.startsAt && s.endsAt) return `Competition ${date(s.startsAt)} – ${date(s.endsAt)}`;
  return s.startsAt ? `Competition from ${date(s.startsAt)}` : `Competition until ${date(s.endsAt)}`;
}

export function Seasons() {
  const seasons = useLoad(async () => (await api.get<{ seasons: AdminSeason[] }>('/seasons')).seasons, []);
  const stadiums = useStadiums();
  const names = new Map((stadiums ?? []).map((s) => [s.id, s.name]));
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  const move = async (from: number, to: number): Promise<void> => {
    const list = moved(seasons.data ?? [], from, to);
    seasons.setData(list);
    try {
      await api.put('/seasons/order', { ids: list.map((s) => s.id) });
    } catch (e) {
      toastError(e);
      void seasons.reload();
    }
  };

  const toggle = async (s: AdminSeason): Promise<void> => {
    setBusy(s.id);
    try {
      const r = await api.post<{ season: AdminSeason }>(`/seasons/${s.id}/${s.status === 'published' ? 'unpublish' : 'publish'}`);
      seasons.setData((prev) => (prev ?? []).map((x) => (x.id === s.id ? r.season : x)));
      toast(r.season.status === 'published' ? `${s.name} is live in the game` : `${s.name} is hidden from the game`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title="Seasons & levels">
        <Button kind="primary" onClick={() => setCreating(true)}>
          New season
        </Button>
      </PageHeader>
      <p className="page-intro">The game shows published seasons in this order, each with its published levels. A season is only shown once it has a published level.</p>
      {seasons.error && <ErrorBox error={seasons.error} onRetry={seasons.reload} />}
      {!seasons.data ? (
        <Spinner />
      ) : seasons.data.length === 0 ? (
        <Card>
          <p className="muted">No seasons yet.</p>
        </Card>
      ) : (
        <div className="list">
          {seasons.data.map((s, i) => {
            const published = s.levels.filter((l) => l.status === 'published').length;
            const broken = s.levels.filter((l) => l.check.errors.length > 0).length;
            return (
              <div key={s.id} className="list-row season-row">
                <span className="order">{i + 1}</span>
                <div className="grow">
                  <Link to={`seasons/${s.id}`} className="row-title">
                    {s.name}
                  </Link>
                  <div className="row-meta">
                    <span>{venueText(s, names)}</span>
                    <span>{windowText(s)}</span>
                    <span>
                      {published} of {s.levels.length} level{s.levels.length === 1 ? '' : 's'} published
                    </span>
                    {broken > 0 && <span className="error-text">{broken} with problems</span>}
                  </div>
                </div>
                <StatusPill status={s.status} />
                <Button small busy={busy === s.id} onClick={() => toggle(s)}>
                  {s.status === 'published' ? 'Unpublish' : 'Publish'}
                </Button>
                <MoveButtons index={i} count={seasons.data!.length} onMove={move} />
              </div>
            );
          })}
        </div>
      )}
      {creating && <NewSeason onClose={() => setCreating(false)} />}
    </>
  );
}

function NewSeason({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async (): Promise<void> => {
    setBusy(true);
    try {
      const r = await api.post<{ season: AdminSeason }>('/seasons', { name, venue: 'home', stadiums: [], startsAt: null, endsAt: null });
      navigate(`seasons/${r.season.id}`);
    } catch (e) {
      toastError(e);
      setBusy(false);
    }
  };
  return (
    <Modal title="New season" onClose={onClose} small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Field label="Name" hint="You can set the venue, the competition dates and the levels next: one by one, or the whole season at random.">
          <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit" busy={busy} disabled={!name.trim()}>
            Create
          </Button>
        </div>
      </form>
    </Modal>
  );
}
