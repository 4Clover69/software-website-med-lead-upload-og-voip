'use client';

import { useState } from 'react';

export default function Login() {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, password }),
    });
    if (res.ok) {
      // Kun lokale stier – aldrig en adresse uden for appen.
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.href = next && /^\/(?!\/)[\w\-/]*$/.test(next) ? next : '/';
      return;
    }
    setError((await res.json().catch(() => ({}))).error || 'Login fejlede');
    setBusy(false);
  }

  return (
    <div className="loginwrap">
      <form className="modal" onSubmit={submit}>
        <div className="brand"><span className="dot" />Ringeliste</div>
        <label className="field">
          <span>Brugernavn</span>
          <input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoFocus required />
        </label>
        <label className="field">
          <span>Adgangskode</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Logger ind…' : 'Log ind'}</button>
      </form>
    </div>
  );
}
