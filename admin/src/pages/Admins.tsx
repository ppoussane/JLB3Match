import { type FormEvent, useState } from 'react';
import type { AdminInfo } from '@server/admin-api';
import { api } from '../api';
import { Button, Card, ErrorBox, Field, PageHeader, Spinner, confirmDialog, toast, toastError } from '../components/ui';
import { ago, date } from '../lib/format';
import { useLoad } from '../lib/hooks';

export function Admins({ me }: { me: AdminInfo }) {
  const admins = useLoad(async () => (await api.get<{ admins: AdminInfo[] }>('/admins')).admins, []);

  const remove = async (a: AdminInfo): Promise<void> => {
    if (!(await confirmDialog({ title: `Remove ${a.username}?`, message: 'They are signed out and can no longer use the admin panel.', confirm: 'Remove', danger: true }))) return;
    try {
      await api.del(`/admins/${a.id}`);
      admins.setData((list) => (list ?? []).filter((x) => x.id !== a.id));
      toast(`${a.username} removed`);
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <>
      <PageHeader title="Admins" />
      <div className="two-col">
        <Card title="Admin accounts">
          {admins.error && <ErrorBox error={admins.error} onRetry={admins.reload} />}
          {!admins.data ? (
            <Spinner />
          ) : (
            <div className="list">
              {admins.data.map((a) => (
                <div key={a.id} className="list-row">
                  <div className="grow">
                    <div className="row-title">
                      {a.username} {a.id === me.id && <span className="pill pill-published">You</span>}
                    </div>
                    <div className="row-meta">
                      <span>added {date(a.createdAt)}</span>
                      <span>last sign-in {ago(a.lastLoginAt)}</span>
                    </div>
                  </div>
                  {a.id !== me.id && (
                    <Button small kind="ghost" onClick={() => remove(a)}>
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          <AddAdmin onAdded={(a) => admins.setData((list) => [...(list ?? []), a])} />
        </Card>
        <ChangePassword />
      </div>
    </>
  );
}

function AddAdmin({ onAdded }: { onAdded: (a: AdminInfo) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post<{ admin: AdminInfo }>('/admins', { username, password });
      onAdded(r.admin);
      setUsername('');
      setPassword('');
      toast(`${r.admin.username} can now sign in`);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="sub-form" onSubmit={submit}>
      <h3>Add an admin</h3>
      <div className="row-2">
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" required minLength={3} maxLength={40} />
        </Field>
        <Field label="Password" hint="At least 8 characters. Share it privately.">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        </Field>
      </div>
      <Button kind="primary" type="submit" busy={busy}>
        Add admin
      </Button>
    </form>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = again.length > 0 && next !== again;
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (next !== again) return;
    setBusy(true);
    try {
      await api.put('/password', { currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setAgain('');
      toast('Password changed. Other sessions were signed out.');
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Your password">
      <form onSubmit={submit}>
        <Field label="Current password">
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </Field>
        <Field label="New password" hint="At least 8 characters.">
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required minLength={8} />
        </Field>
        <Field label="New password again" error={mismatch ? "The passwords don't match." : null}>
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required />
        </Field>
        <Button kind="primary" type="submit" busy={busy} disabled={mismatch || !next}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
