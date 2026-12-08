import { type FormEvent, useState } from 'react';
import type { AdminLoginResponse } from '@server/admin-api';
import { api, auth, errorMessage } from '../api';
import { Button, Field } from '../components/ui';
import { nextPage } from '../router';

export function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<AdminLoginResponse>('/login', { username, password });
      auth.set(r.token);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <span className="brand-ball" aria-hidden>
            ★
          </span>
          <h1>Chareh Games</h1>
          <p>Admin panel</p>
        </div>
        {nextPage() && <p className="login-note">The games aren't open to everyone yet. Sign in as an admin to play.</p>}
        <Field label="Email or username">
          <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
        </Field>
        <Field label="Password">
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        {error && <div className="error-box">{error}</div>}
        <Button kind="primary" busy={busy} type="submit" className="btn-block">
          Sign in
        </Button>
      </form>
    </div>
  );
}
