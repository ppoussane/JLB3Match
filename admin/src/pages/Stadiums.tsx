import { useEffect, useState } from 'react';
import { SKIES } from '@game/content/types';
import type { Sky } from '@game/content/types';
import type { AdminStadium, StadiumInput } from '@server/admin-api';
import { api } from '../api';
import { StadiumView } from '../components/art';
import { Button, Card, ColorInput, Field, ImageField, NumberInput, PageHeader, Spinner, confirmDialog, toast, toastError } from '../components/ui';
import { num } from '../lib/format';
import { stadiumsStore, useStadiums, useTeams } from '../lib/store';
import { Link, navigate } from '../router';

const NEW_STADIUM: StadiumInput = { name: '', city: '', capacity: 30000, sky: 'night', seats: '#2b6cb0', accent: '#ffffff', grass: '#1f8a3e', image: null };
const SKY_NAMES: Record<Sky, string> = { night: 'Night (floodlights)', dusk: 'Dusk', day: 'Day' };

export function Stadiums({ selected }: { selected: number | 'new' | null }) {
  const stadiums = useStadiums();
  useEffect(() => {
    void stadiumsStore.refresh().catch(toastError);
  }, []);
  const current = selected === 'new' ? null : (stadiums?.find((s) => s.id === selected) ?? null);

  return (
    <>
      <PageHeader title="Stadiums">
        <Button kind="primary" onClick={() => navigate('stadiums/new')}>
          New stadium
        </Button>
      </PageHeader>
      {!stadiums ? (
        <Spinner />
      ) : (
        <div className="split">
          <div className="list stadium-list">
            {stadiums.map((s) => (
              <Link key={s.id} to={`stadiums/${s.id}`} className={`list-row stadium-row${s.id === selected ? ' active' : ''}`}>
                <span className="swatch-stack" aria-hidden>
                  <i style={{ background: s.seats }} />
                  <i style={{ background: s.accent }} />
                  <i style={{ background: s.grass }} />
                </span>
                <div className="grow">
                  <div className="row-title">{s.name}</div>
                  <div className="row-meta">
                    <span>{s.city}</span>
                    <span>{num(s.capacity)}</span>
                    {s.teams.length > 0 && <span>home of {s.teams.length} club{s.teams.length > 1 ? 's' : ''}</span>}
                    {s.seasons.length > 0 && <span>in {s.seasons.length} season{s.seasons.length > 1 ? 's' : ''}</span>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
          {selected === null ? (
            <Card>
              <p className="muted">Pick a stadium to edit it, or add a new one.</p>
            </Card>
          ) : selected !== 'new' && !current ? (
            <Card>
              <p className="muted">Stadium not found.</p>
            </Card>
          ) : (
            <StadiumEditor key={selected} stadium={current} />
          )}
        </div>
      )}
    </>
  );
}

function StadiumEditor({ stadium }: { stadium: AdminStadium | null }) {
  const teams = useTeams();
  const [form, setForm] = useState<StadiumInput>(stadium ?? NEW_STADIUM);
  const [crowdId, setCrowdId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<StadiumInput>): void => setForm((f) => ({ ...f, ...patch }));
  const crowd = teams?.find((t) => t.id === crowdId) ?? teams?.find((t) => stadium?.teams.includes(t.id)) ?? teams?.[0];

  const save = async (): Promise<void> => {
    setBusy(true);
    const body: StadiumInput = { name: form.name, city: form.city, capacity: form.capacity, sky: form.sky, seats: form.seats, accent: form.accent, grass: form.grass, image: form.image ?? null };
    try {
      if (stadium) {
        await api.put(`/stadiums/${stadium.id}`, body);
        toast('Stadium saved');
        await stadiumsStore.refresh();
      } else {
        const r = await api.post<{ stadium: AdminStadium }>('/stadiums', body);
        await stadiumsStore.refresh();
        toast('Stadium added');
        navigate(`stadiums/${r.stadium.id}`, { replace: true });
      }
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!stadium) return;
    if (!(await confirmDialog({ title: `Delete ${stadium.name}?`, confirm: 'Delete', danger: true }))) return;
    try {
      await api.del(`/stadiums/${stadium.id}`);
      await stadiumsStore.refresh();
      toast(`${stadium.name} deleted`);
      navigate('stadiums', { replace: true });
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <Card
      title={stadium ? stadium.name : 'New stadium'}
      actions={
        stadium && (
          <Button small kind="danger" onClick={remove}>
            Delete
          </Button>
        )
      }
    >
      <div className="stadium-editor">
        <div className="stadium-fields">
          <div className="row-2">
            <Field label="Name">
              <input value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="City">
              <input value={form.city} maxLength={80} onChange={(e) => set({ city: e.target.value })} />
            </Field>
          </div>
          <div className="row-2">
            <Field label="Capacity" hint="Smaller grounds show empty seats.">
              <NumberInput value={form.capacity} min={0} max={500000} step={1000} onChange={(n) => set({ capacity: Math.max(0, Math.round(n)) })} />
            </Field>
            <Field label="Sky">
              <select value={form.sky} onChange={(e) => set({ sky: e.target.value as Sky })}>
                {SKIES.map((s) => (
                  <option key={s} value={s}>
                    {SKY_NAMES[s]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Seats">
            <ColorInput value={form.seats} onChange={(seats) => set({ seats })} />
          </Field>
          <Field label="Accent" hint="Seat patterns, the roof edge and advertising boards.">
            <ColorInput value={form.accent} onChange={(accent) => set({ accent })} />
          </Field>
          <Field label="Grass">
            <ColorInput value={form.grass} onChange={(grass) => set({ grass })} swatches={['#1f8a3e', '#22924a', '#2a9a48', '#1d8640', '#2f9e52', '#1b8139']} />
          </Field>
          <Field label="Photo" hint="Used as the background instead of the drawn stands.">
            <ImageField value={form.image} onChange={(image) => set({ image })} label="photo" />
          </Field>
          <div className="form-actions">
            <Button kind="primary" busy={busy} onClick={save} disabled={!form.name.trim()}>
              {stadium ? 'Save stadium' : 'Add stadium'}
            </Button>
          </div>
        </div>
        <div className="stadium-preview">
          {crowd ? (
            <>
              <StadiumView stadium={{ id: stadium?.id ?? 0, ...form }} crowd={crowd} width={216} />
              <Field label="Fans in the stands">
                <select value={crowd.id} onChange={(e) => setCrowdId(Number(e.target.value))}>
                  {(teams ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          ) : (
            <Spinner label="Loading preview…" />
          )}
        </div>
      </div>
    </Card>
  );
}
