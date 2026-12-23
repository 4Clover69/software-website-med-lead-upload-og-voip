'use client';

import { useEffect, useState } from 'react';

type UserRow = { id: number; username: string; lists: number };

export default function UsersDialog({ adminName, onClose }: { adminName: string; onClose: () => void }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/users').then((r) => r.json()).then((d) => { if (Array.isArray(d)) setUsers(d); });
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) { setError(data.error || 'Kunne ikke oprette brugeren'); return; }
    setUsers((u) => [...u, data].sort((a, b) => a.username.localeCompare(b.username)));
    setNotice(`Brugeren "${data.username}" er oprettet. Giv personen brugernavn og adgangskode.`);
    setUsername('');
    setPassword('');
  }

  async function remove(u: UserRow) {
    const extra = u.lists ? ` og brugerens ${u.lists} ${u.lists === 1 ? 'liste' : 'lister'} med alle leads` : '';
    if (!confirm(`Slet brugeren "${u.username}"${extra}? Det kan ikke fortrydes.`)) return;
    await fetch(`/api/users/${u.id}`, { method: 'DELETE' });
    setUsers((list) => list.filter((x) => x.id !== u.id));
  }

  async function resetPassword(u: UserRow) {
    const pw = prompt(`Ny adgangskode til "${u.username}" (mindst 8 tegn):`);
    if (pw == null) return;
    const res = await fetch(`/api/users/${u.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    setError(null);
    setNotice(null);
    if (res.ok) setNotice(`Adgangskoden til "${u.username}" er ændret.`);
    else setError((await res.json()).error || 'Kunne ikke ændre adgangskoden');
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Brugere">
        <h2>Brugere</h2>
        <p className="hint">Hver bruger har sit eget login og ser kun sine egne lister.</p>
        <ul className="users">
          <li>
            <span className="uname">{adminName}</span>
            <span className="badge info">Administrator</span>
          </li>
          {users.map((u) => (
            <li key={u.id}>
              <span className="uname">{u.username}</span>
              <span className="muted">{u.lists} {u.lists === 1 ? 'liste' : 'lister'}</span>
              <button className="linkbtn" onClick={() => resetPassword(u)}>Ny kode</button>
              <button className="linkbtn danger" onClick={() => remove(u)}>Slet</button>
            </li>
          ))}
        </ul>
        <form className="newuser" onSubmit={create}>
          <h3>Opret bruger</h3>
          <div className="mapgrid">
            <label className="field">
              <span>Brugernavn</span>
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" required />
            </label>
            <label className="field">
              <span>Adgangskode (mindst 8 tegn)</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          {notice && <p className="ok">{notice}</p>}
          <div className="actions">
            <button type="button" className="btn" onClick={onClose}>Luk</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Opretter…' : 'Opret bruger'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
