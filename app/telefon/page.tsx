'use client';

import { useEffect, useRef, useState } from 'react';
import { formatPhone } from '@/lib/phone';

// Telefonsiden: står åben på brugerens telefon og ringer de numre op, som computeren sender ("Min telefon").
// Opkaldet går gennem telefonens eget SIM-kort. Telefonen kræver selv en bekræftelse pr. opkald.

type Req = { seq: number; phone: string; label: string };
type Status = 'loading' | 'waiting' | 'request' | 'sleep' | 'offline';

/** Computeren er aktiv, eller der ligger et nummer klar. */
const FAST_MS = 2500;
const SLOW_MS = 6000;
/** Uden aktivitet fra computeren holder siden pause, så telefon og server får ro. */
const SLEEP_AFTER_MS = 10 * 60_000;

/**
 * Telefonen kan finde på at genindlæse siden under en samtale. Derfor gemmes det igangværende opkald og
 * det senest afsluttede (pr. bruger), så varigheden stadig bliver meldt, og nummeret ikke dukker op igen.
 */
const CALL_KEY = 'ringeliste.telefon.opkald';
const HANDLED_KEY = 'ringeliste.telefon.sidste';
const MAX_CALL_SEC = 6 * 3600;
/** En anmodning lever højst 3 minutter på serveren, så længere behøver "allerede ringet op" ikke huskes. */
const HANDLED_TTL_MS = 5 * 60_000;

type SavedCall = { user: number; seq: number; hiddenAt: number; label: string; phone: string };
type SavedHandled = { user: number; seq: number; at: number };

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function stored<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
}
function store(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* privat browsing eller fuldt lager */ }
}

export default function Telefon() {
  const [status, setStatus] = useState<Status>('loading');
  const [req, setReq] = useState<Req | null>(null);
  const [deskActive, setDeskActive] = useState(false);
  const [last, setLast] = useState<{ label: string; phone: string; sec: number } | null>(null);
  const resume = useRef<() => void>(() => {});

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let asleep = false;
    let desk = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastActivity = Date.now();
    let lock: WakeLockSentinel | null = null;
    let current: Req | null = null;
    /** Den indloggede bruger; kendes efter første svar fra serveren. */
    let user: number | null = null;
    /** Højeste seq, der allerede er ringet op – vises ikke igen. */
    let handled = 0;
    /** Opkaldet, der er sendt videre til telefonen. hiddenAt sættes, når opkaldsskærmen tager over. */
    let call: { seq: number; hiddenAt: number | null } | null = null;

    const keepAwake = async () => {
      try {
        if (!lock || lock.released) lock = (await navigator.wakeLock?.request('screen')) ?? null;
      } catch { /* ikke understøttet, eller siden er ikke synlig */ }
    };
    const letSleep = () => { lock?.release().catch(() => {}); lock = null; };

    const report = (body: { seq: number; event: 'dialed' | 'ended'; durationSec?: number }) =>
      fetch('/api/phone', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true,
      }).catch(() => {});

    const show = (q: Req | null) => {
      current = q;
      setReq(q);
      setStatus(q ? 'request' : 'waiting');
    };

    const ended = (c: { seq: number; hiddenAt: number }, who: { label: string; phone: string } | null) => {
      const sec = Math.min(MAX_CALL_SEC, Math.max(0, Math.round((Date.now() - c.hiddenAt) / 1000)));
      handled = Math.max(handled, c.seq);
      if (user !== null) store(HANDLED_KEY, { user, seq: handled, at: Date.now() } satisfies SavedHandled);
      store(CALL_KEY, null);
      report({ seq: c.seq, event: 'ended', durationSec: sec });
      if (who) setLast({ ...who, sec });
    };

    // Første svar fra serveren fortæller, hvem der er logget ind. Hent det, siden evt. nåede at gemme,
    // før den blev genindlæst: en samtale, der var i gang, meldes færdig nu.
    const restore = (uid: number) => {
      user = uid;
      const done = stored<SavedHandled>(HANDLED_KEY);
      if (done && done.user === uid && Date.now() - done.at < HANDLED_TTL_MS) handled = Number(done.seq) || 0;
      const left = stored<SavedCall>(CALL_KEY);
      if (left && left.user === uid && Number.isInteger(left.seq) && typeof left.hiddenAt === 'number') ended(left, left);
      else store(CALL_KEY, null);
    };

    const poll = async () => {
      const res = await fetch('/api/phone?role=phone', { cache: 'no-store' });
      if (res.status === 401) { window.location.href = '/login?next=/telefon'; return; }
      if (!res.ok) throw new Error(String(res.status));
      const d = await res.json() as { user: number; deskActive: boolean; deskPresent: boolean; request: Req | null };
      if (stopped) return;
      if (user !== d.user) restore(d.user);
      desk = d.deskActive;
      setDeskActive(desk);
      if (d.deskPresent || d.request) lastActivity = Date.now();
      const q = d.request && d.request.seq > handled ? d.request : null;
      if (q) {
        if (current?.seq !== q.seq) {
          // Nyt nummer fra computeren. Prøv at starte opkaldet med det samme; telefonen spørger selv om lov.
          call = { seq: q.seq, hiddenAt: null };
          show(q);
          window.location.href = `tel:${q.phone}`;
        }
      } else if (current) {
        // Computeren har fortrudt eller gemt udfaldet.
        call = null;
        show(null);
      } else {
        setStatus('waiting');
      }
    };

    const loop = async () => {
      if (stopped || inFlight || asleep) return;
      clearTimeout(timer);
      if (!document.hidden) {
        inFlight = true;
        try {
          await poll();
        } catch {
          if (!stopped) setStatus((s) => (s === 'request' ? s : 'offline'));
        }
        inFlight = false;
        if (stopped) return;
        if (!current && Date.now() - lastActivity > SLEEP_AFTER_MS) {
          asleep = true;
          letSleep();
          setStatus('sleep');
          return;
        }
      }
      timer = setTimeout(loop, desk || current ? FAST_MS : SLOW_MS);
    };

    // Under samtalen ligger siden skjult bag telefonens opkaldsskærm. Tiden fra den forsvandt, til den
    // kom frem igen, meldes til computeren som samtalens længde (ringetid medregnet).
    const onVisibility = () => {
      if (document.hidden) {
        if (call && !call.hiddenAt) {
          call.hiddenAt = Date.now();
          if (user !== null) {
            store(CALL_KEY, {
              user, seq: call.seq, hiddenAt: call.hiddenAt, label: current?.label ?? '', phone: current?.phone ?? '',
            } satisfies SavedCall);
          }
          report({ seq: call.seq, event: 'dialed' });
        }
        return;
      }
      if (call?.hiddenAt) {
        ended({ seq: call.seq, hiddenAt: call.hiddenAt }, current && { label: current.label, phone: current.phone });
        call = null;
        show(null);
      }
      wakeUp();
    };

    const wakeUp = () => {
      lastActivity = Date.now();
      if (asleep) { asleep = false; setStatus('waiting'); }
      keepAwake();
      loop();
    };
    resume.current = wakeUp;

    document.addEventListener('visibilitychange', onVisibility);
    // Nogle browsere giver først lov til at holde skærmen tændt efter en berøring.
    window.addEventListener('pointerdown', keepAwake, { once: true });
    keepAwake();
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', keepAwake);
      letSleep();
    };
  }, []);

  const info: Record<Exclude<Status, 'request'>, { tone: string; title: string; text: string }> = {
    loading: { tone: 'warn', title: 'Forbinder…', text: 'Et øjeblik.' },
    waiting: deskActive
      ? { tone: 'good', title: 'Klar', text: 'Klik Ring op på computeren, så dukker opkaldet op her.' }
      : { tone: 'good', title: 'Klar', text: 'Åbn ringelisten på computeren, og vælg Min telefon under Ring via.' },
    offline: { tone: 'bad', title: 'Ingen forbindelse', text: 'Tjek telefonens internet. Siden prøver selv igen.' },
    sleep: { tone: 'warn', title: 'På pause', text: 'Der har ikke været aktivitet fra computeren i 10 minutter.' },
  };

  const now = status === 'request' ? null : info[status];

  return (
    <main className="phonepage">
      <div className="brand"><span className="dot" />Ringeliste · telefon</div>

      {!now && req ? (
        <section className="phonecard">
          <span className="plabel">Ring op til</span>
          <div className="pname">{req.label || 'Ukendt'}</div>
          <div className="pnum mono">{formatPhone(req.phone)}</div>
          <a className="bigcall" href={`tel:${req.phone}`}>Ring op</a>
          <p className="muted center">Bekræft opkaldet, når telefonen spørger. Sker der ikke noget, så tryk på knappen.</p>
        </section>
      ) : (
        <section className="phonecard">
          <div className="pstatus"><span className={`badge ${(now ?? info.loading).tone}`}>{(now ?? info.loading).title}</span></div>
          <p className="ptext">{(now ?? info.loading).text}</p>
          {status === 'sleep' && <button className="btn primary block" onClick={() => resume.current()}>Forbind igen</button>}
        </section>
      )}

      {last && (
        <p className="muted center">
          Sidste opkald: {last.label || formatPhone(last.phone)} · ca. {clock(last.sec)}
        </p>
      )}

      <section className="phonehelp">
        <h3>Sådan virker det</h3>
        <ol>
          <li>Lad denne side stå åben på telefonen, gerne med telefonen i opladeren.</li>
          <li>Vælg <b>Min telefon</b> under <b>Ring via</b> på computeren.</li>
          <li>Klik <b>Ring op</b> på computeren, og bekræft opkaldet her på telefonen.</li>
        </ol>
        <p className="muted">Opkaldet går gennem telefonens SIM-kort, og du taler i telefonen eller dens headset.</p>
        <a className="btn block" href="/">Åbn ringelisten på telefonen</a>
      </section>
    </main>
  );
}
