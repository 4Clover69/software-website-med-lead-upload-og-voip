'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ImportDialog from './components/ImportDialog';
import UsersDialog from './components/UsersDialog';
import { useDialer, type Via } from '@/lib/useDialer';
import { formatPhone } from '@/lib/phone';

type List = { id: number; name: string; total: number; fresh: number };
type Lead = {
  id: number; list_id: number; name: string; company: string; phone: string; email: string;
  extra: string; status: string; notes: string; attempts: number; last_called_at: string | null;
};

const STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: 'Ny', tone: 'neutral' },
  no_answer: { label: 'Intet svar', tone: 'warn' },
  busy: { label: 'Optaget', tone: 'warn' },
  callback: { label: 'Ring tilbage', tone: 'info' },
  not_interested: { label: 'Ikke interesseret', tone: 'bad' },
  meeting: { label: 'Møde booket', tone: 'good' },
  sale: { label: 'Salg', tone: 'good' },
  wrong_number: { label: 'Forkert nummer', tone: 'bad' },
};
const OUTCOMES = ['no_answer', 'busy', 'callback', 'not_interested', 'meeting', 'sale', 'wrong_number'];
const OPEN = new Set(['new', 'no_answer', 'busy', 'callback']);

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

// En telefon kan finde på at genindlæse siden, mens samtalen er i gang. Opkaldet huskes derfor her,
// så leadet stadig er valgt, og opkaldet bliver gemt med udfaldet, når man vender tilbage.
const CALL_KEY = 'ringeliste.opkald';
type SavedCall = { listId: number; leadId: number; at: number; hiddenAt: number | null };
function savedCall(): SavedCall | null {
  try {
    const c = JSON.parse(localStorage.getItem(CALL_KEY) ?? 'null') as SavedCall | null;
    return c && Date.now() - c.at < 6 * 3600_000 ? c : null;
  } catch { return null; }
}
function saveCall(c: SavedCall | null) {
  try {
    if (c) localStorage.setItem(CALL_KEY, JSON.stringify(c)); else localStorage.removeItem(CALL_KEY);
  } catch { /* privat browsing eller fuldt lager */ }
}

export default function Page() {
  const dialer = useDialer();
  const [lists, setLists] = useState<List[]>([]);
  const [listId, setListId] = useState<number | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<string>('open');
  const [importing, setImporting] = useState(false);
  const [notes, setNotes] = useState('');
  const [called, setCalled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [me, setMe] = useState<{ username: string; isAdmin: boolean; authEnabled: boolean } | null>(null);
  const [showUsers, setShowUsers] = useState(false);
  // Telefon eller tablet: her ringer enheden selv op. På en computer skal opkaldet videre til en telefon.
  const [touch, setTouch] = useState(false);

  useEffect(() => {
    setTouch(window.matchMedia('(hover: none) and (pointer: coarse)').matches);
    fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then(setMe).catch(() => {});
  }, []);

  const loadLists = useCallback(async () => {
    const data: List[] = await fetch('/api/lists').then((r) => r.json());
    setLists(data);
    setLoaded(true);
    return data;
  }, []);

  // Et opkald, der var i gang, da siden blev genindlæst. Bruges kun ved første indlæsning.
  const restore = useRef<SavedCall | null>(null);

  useEffect(() => {
    restore.current = savedCall();
    loadLists().then((d) => {
      const back = restore.current && d.some((l) => l.id === restore.current?.listId) ? restore.current.listId : null;
      setListId((cur) => cur ?? back ?? d[0]?.id ?? null);
    });
  }, [loadLists]);

  useEffect(() => {
    if (!listId) { setLeads([]); return; }
    fetch(`/api/leads?listId=${listId}`).then((r) => r.json()).then((d: Lead[]) => {
      setLeads(d);
      const saved = restore.current;
      restore.current = null;
      const back = saved && saved.listId === listId ? d.find((l) => l.id === saved.leadId) : undefined;
      if (saved && back) {
        setSelectedId(back.id);
        setCalled(true);
        dialer.resume(saved.hiddenAt ? Math.round((Date.now() - saved.hiddenAt) / 1000) : 0);
        return;
      }
      setSelectedId(d.find((l) => OPEN.has(l.status))?.id ?? d[0]?.id ?? null);
    });
  }, [listId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Husk tidspunktet, hvor telefonens opkaldsskærm tog over, så varigheden overlever en genindlæsning.
  useEffect(() => {
    const onHidden = () => {
      const c = document.hidden ? savedCall() : null;
      if (c && !c.hiddenAt) saveCall({ ...c, hiddenAt: Date.now() });
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, []);

  const selected = leads.find((l) => l.id === selectedId) ?? null;
  const inCall = dialer.state === 'connecting' || dialer.state === 'ringing' || dialer.state === 'active';
  // Opkaldet går gennem brugerens egen telefon: enten som tel:-link her, eller sendt til telefonsiden.
  const phoneMode = dialer.mode === 'phone';
  const viaDevice = phoneMode && dialer.via === 'device';

  useEffect(() => { setNotes(selected?.notes ?? ''); }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: leads.length, open: 0 };
    for (const l of leads) {
      c[l.status] = (c[l.status] ?? 0) + 1;
      if (OPEN.has(l.status)) c.open++;
    }
    return c;
  }, [leads]);

  const visible = useMemo(
    () => leads.filter((l) => (filter === 'all' ? true : filter === 'open' ? OPEN.has(l.status) : l.status === filter)),
    [leads, filter],
  );

  function select(id: number) {
    if (inCall) return;
    saveCall(null);
    dialer.reset();
    setCalled(false);
    setSelectedId(id);
  }

  function call() {
    if (!selected) return;
    if (viaDevice && touch) saveCall({ listId: selected.list_id, leadId: selected.id, at: Date.now(), hiddenAt: null });
    setCalled(true);
    dialer.start(selected.phone, [selected.name, selected.company].filter(Boolean).join(' · '));
  }

  async function saveOutcome(outcome: string) {
    if (!selected) return;
    const r = dialer.lastResult();
    // Gennem telefonen ved appen ikke, om der blev svaret, så et ubesvaret opkald får ingen taletid.
    const durationSec = phoneMode && (outcome === 'no_answer' || outcome === 'busy') ? 0 : r.durationSec;
    const updated: Lead = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadId: selected.id, outcome, notes, called, durationSec, callSid: r.callSid }),
    }).then((res) => res.json());
    saveCall(null);
    const next = leads.map((l) => (l.id === updated.id ? updated : l));
    setLeads(next);
    // Videre til næste åbne lead efter det aktuelle (ellers forfra).
    const idx = next.findIndex((l) => l.id === updated.id);
    const candidate = [...next.slice(idx + 1), ...next.slice(0, idx)].find((l) => l.status === 'new')
      ?? [...next.slice(idx + 1), ...next.slice(0, idx)].find((l) => OPEN.has(l.status));
    dialer.reset();
    setCalled(false);
    if (candidate) setSelectedId(candidate.id);
    loadLists();
  }

  async function saveNotes() {
    if (!selected || notes === selected.notes) return;
    const updated: Lead = await fetch(`/api/leads/${selected.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes }),
    }).then((r) => r.json());
    setLeads((ls) => ls.map((l) => (l.id === updated.id ? updated : l)));
  }

  async function removeList(l: List) {
    if (!confirm(`Slet listen "${l.name}" og alle dens ${l.total} leads?`)) return;
    await fetch(`/api/lists/${l.id}`, { method: 'DELETE' });
    const d = await loadLists();
    if (listId === l.id) setListId(d[0]?.id ?? null);
  }

  const extra = useMemo(() => {
    try { return Object.entries(JSON.parse(selected?.extra || '{}') as Record<string, string>); } catch { return []; }
  }, [selected?.extra]);

  const stateLabel = phoneMode
    ? {
      idle: '',
      connecting: 'Sender til telefonen…',
      ringing: 'Tryk "Ring op" på telefonen',
      active: `Opkald i gang · ${clock(dialer.seconds)}`,
      ended: dialer.seconds > 0 ? `Opkald afsluttet · ca. ${clock(dialer.seconds)}` : 'Opkald afsluttet',
    }[dialer.state]
    : { idle: '', connecting: 'Forbinder…', ringing: 'Ringer…', active: clock(dialer.seconds), ended: 'Opkald afsluttet' }[dialer.state];
  const tel = selected ? `tel:${selected.phone}` : undefined;

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><span className="dot" />Ringeliste</div>
        <div className="grow" />
        {dialer.mode === 'live' && (
          <label className="fromsel">
            Ringer fra
            <select value={dialer.accountIdx} disabled={inCall} onChange={(e) => dialer.chooseAccount(Number(e.target.value))}>
              {dialer.accounts.map((a, i) => <option key={i} value={i}>{formatPhone(a.number)}</option>)}
            </select>
          </label>
        )}
        {dialer.mode === 'live' && (
          <span className={`badge ${dialer.line === 'ready' ? 'good' : dialer.line === 'error' ? 'bad' : 'warn'}`}>
            {{ ready: 'Forbundet', connecting: 'Forbinder…', error: 'Ingen forbindelse', offline: 'Offline' }[dialer.line]}
          </span>
        )}
        {phoneMode && (
          <label className="fromsel" title="Denne enhed: opkaldet startes her (iPhone, Mac med iPhone eller Windows med Phone Link). Min telefon: nummeret sendes til din telefon, som har siden /telefon åben.">
            Ring via
            <select value={dialer.via} disabled={inCall} onChange={(e) => dialer.chooseVia(e.target.value as Via)}>
              <option value="device">Denne enhed</option>
              <option value="remote">Min telefon</option>
            </select>
          </label>
        )}
        {phoneMode && dialer.via === 'remote' && dialer.phoneOnline !== null && (
          <span className={`badge ${dialer.phoneOnline ? 'good' : 'warn'}`}>
            {dialer.phoneOnline ? 'Telefon forbundet' : 'Telefon ikke forbundet'}
          </span>
        )}
        {me?.isAdmin && <button className="linkbtn" onClick={() => setShowUsers(true)}>Brugere</button>}
        {me?.authEnabled && (
          <>
            <span className="muted">{me.username}</span>
            <button className="linkbtn" onClick={async () => { await fetch('/api/logout', { method: 'POST' }); window.location.href = '/login'; }}>Log ud</button>
          </>
        )}
      </header>

      <aside className="side">
        <button className="btn primary block" onClick={() => setImporting(true)}>Upload leadliste</button>
        <h3>Lister</h3>
        {loaded && !lists.length && <p className="muted">Ingen lister endnu.</p>}
        <ul className="lists">
          {lists.map((l) => (
            <li key={l.id} className={l.id === listId ? 'on' : ''}>
              <button className="listbtn" onClick={() => { if (!inCall) setListId(l.id); }}>
                <span className="lname">{l.name}</span>
                <span className="lmeta">{l.fresh} nye af {l.total}</span>
              </button>
              <button className="x" title="Slet liste" aria-label={`Slet ${l.name}`} onClick={() => removeList(l)}>×</button>
            </li>
          ))}
        </ul>
      </aside>

      <main className="main">
        {!listId ? (
          <div className="empty">
            <h2>Kom i gang</h2>
            <p>Upload en CSV-fil med dine leads, og ring dem op med ét klik.</p>
            <button className="btn primary" onClick={() => setImporting(true)}>Upload leadliste</button>
          </div>
        ) : (
          <>
            <div className="chips">
              {[['open', 'Skal ringes'], ['all', 'Alle'], ...OUTCOMES.map((o) => [o, STATUS[o].label])].map(([k, label]) => (
                <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
                  {label} <b>{counts[k] ?? 0}</b>
                </button>
              ))}
            </div>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Navn</th><th>Firma</th><th>Telefon</th><th>Status</th><th className="num">Forsøg</th></tr></thead>
                <tbody>
                  {visible.map((l) => (
                    <tr key={l.id} className={l.id === selectedId ? 'on' : ''} onClick={() => select(l.id)}>
                      <td>{l.name || '—'}</td>
                      <td>{l.company || '—'}</td>
                      <td className="mono">{formatPhone(l.phone)}</td>
                      <td><span className={`badge ${STATUS[l.status]?.tone}`}>{STATUS[l.status]?.label ?? l.status}</span></td>
                      <td className="num">{l.attempts}</td>
                    </tr>
                  ))}
                  {!visible.length && <tr><td colSpan={5} className="muted center">Ingen leads i denne visning.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>

      <section className="dialer">
        {!selected ? (
          <p className="muted">Vælg et lead for at ringe.</p>
        ) : (
          <>
            <div className="who">
              <div className="name">{selected.name || selected.company || 'Ukendt'}</div>
              {selected.name && selected.company && <div className="muted">{selected.company}</div>}
              <div className="phone mono">{formatPhone(selected.phone)}</div>
              {selected.email && <div className="muted">{selected.email}</div>}
            </div>

            {extra.length > 0 && (
              <dl className="extra">
                {extra.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
              </dl>
            )}

            <div className={`callbox ${dialer.state}`}>
              {stateLabel && <div className="state" aria-live="polite">{stateLabel}</div>}
              {viaDevice ? (
                // Et rigtigt tel:-link: browseren giver selv nummeret videre til telefonen. Linket bliver
                // stående under opkaldet, så man kan ringe op igen, hvis bekræftelsen blev lukket.
                <div className="row">
                  <a className={`btn ${inCall ? '' : 'call'}`} href={tel} onClick={() => { if (!inCall) call(); }}>
                    {inCall ? 'Ring op igen' : dialer.state === 'ended' ? 'Ring igen' : 'Ring op'}
                  </a>
                  {inCall && <button className="btn hang" onClick={dialer.hangup}>Afslut</button>}
                </div>
              ) : !inCall ? (
                <button className="btn call" onClick={call} disabled={dialer.mode === 'loading'}>
                  {dialer.state === 'ended' ? 'Ring igen' : 'Ring op'}
                </button>
              ) : phoneMode ? (
                <button className="btn hang" onClick={dialer.hangup}>{dialer.state === 'active' ? 'Afslut' : 'Fortryd'}</button>
              ) : (
                <div className="row">
                  <button className="btn" onClick={dialer.toggleMute} disabled={dialer.state !== 'active'}>
                    {dialer.muted ? 'Slå lyd til' : 'Slå lyd fra'}
                  </button>
                  <button className="btn hang" onClick={dialer.hangup}>Læg på</button>
                </div>
              )}
              {dialer.error && <p className="error">{dialer.error}</p>}
              {phoneMode && (
                <p className="callhint">
                  {!viaDevice ? (
                    <>Nummeret sendes til din telefon, som ringer op. Lad <a href="/telefon">{window.location.host}/telefon</a> stå åben på telefonen.</>
                  ) : touch ? (
                    'Opkaldet går gennem telefonens SIM-kort. Bekræft opkaldet, når telefonen spørger.'
                  ) : (
                    'Opkaldet går gennem din telefon (Mac med iPhone eller Windows med Phone Link). Bekræft det i vinduet, der dukker op. Sker der ikke noget, så vælg Min telefon under Ring via.'
                  )}
                </p>
              )}
            </div>

            <label className="field">
              <span>Noter</span>
              <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} placeholder="Skriv noter fra samtalen…" />
            </label>

            <div className="outcomes">
              <span className="olabel">Udfald — gemmer og går til næste lead</span>
              <div className="ogrid">
                {OUTCOMES.map((o) => (
                  <button key={o} className={`btn out ${STATUS[o].tone}`} disabled={inCall && !phoneMode} onClick={() => saveOutcome(o)}>
                    {STATUS[o].label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      {showUsers && me && <UsersDialog adminName={me.isAdmin ? me.username : 'admin'} onClose={() => setShowUsers(false)} />}
      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onImported={async (id) => { setImporting(false); await loadLists(); setFilter('open'); setListId(id); }}
        />
      )}
    </div>
  );
}
