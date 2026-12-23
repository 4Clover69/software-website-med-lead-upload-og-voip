'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UA } from 'jssip';
import type { RTCSession } from 'jssip/lib/RTCSession';
import type { SipAccount } from './sip';

export type CallState = 'idle' | 'connecting' | 'ringing' | 'active' | 'ended';
/** live = SIP i browseren. phone = opkaldet går gennem brugerens egen telefon og dens SIM-kort. */
export type Mode = 'loading' | 'phone' | 'live';
/**
 * Kun i phone-tilstand. device = "Ring op" er et tel:-link på denne enhed (iPhone, Mac med iPhone,
 * Windows med Phone Link). remote = nummeret sendes til brugerens telefon, som har /telefon åben.
 */
export type Via = 'device' | 'remote';
export type Line = 'offline' | 'connecting' | 'ready' | 'error';

type DeskStatus = {
  seq: number; pending: boolean; picked: boolean; dialed: boolean; ended: boolean;
  durationSec: number | null; dialedAgo: number | null; requestedAgo: number | null; phoneOnline: boolean;
};

const CAUSES: Record<string, string> = {
  Busy: 'Optaget',
  Rejected: 'Opkaldet blev afvist',
  Unavailable: 'Nummeret kan ikke nås lige nu',
  'Not Found': 'Nummeret findes ikke',
  'No Answer': 'Intet svar',
  'Authentication Error': 'Udbyderen afviste login (tjek SIP-bruger og adgangskode)',
  'Connection Error': 'Ingen forbindelse til udbyderen',
  'User Denied Media Access': 'Browseren har ikke adgang til mikrofonen. Giv tilladelse og prøv igen.',
  'SIP Failure Code': 'Udbyderen afviste opkaldet',
};

const phoneOffline = () =>
  `Telefonen er ikke forbundet. Åbn ${window.location.host}/telefon på din telefon, og lad siden stå åben.`;
/** Så længe venter computeren på, at telefonsiden henter nummeret. */
const PICKUP_TIMEOUT_SEC = 90;

function dialString(phone: string, format: SipAccount['dialFormat']): string {
  if (format === '00') return '00' + phone.slice(1);
  if (format === 'national') return phone.startsWith('+45') ? phone.slice(3) : '00' + phone.slice(1);
  return phone;
}

const clearRemote = () => fetch('/api/phone', { method: 'DELETE', keepalive: true }).catch(() => {});

/** Styrer ét opkald ad gangen: via SIP/WebRTC i browseren, eller gennem brugerens egen telefon. */
export function useDialer() {
  const [mode, setMode] = useState<Mode>('loading');
  const [via, setVia] = useState<Via>('device');
  const [phoneOnline, setPhoneOnline] = useState<boolean | null>(null);
  const [accounts, setAccounts] = useState<SipAccount[]>([]);
  const [accountIdx, setAccountIdx] = useState(0);
  const [line, setLine] = useState<Line>('offline');
  const [state, setState] = useState<CallState>('idle');
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const uaRef = useRef<UA | null>(null);
  const sessionRef = useRef<RTCSession | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const answeredAt = useRef<number | null>(null);
  const result = useRef<{ durationSec: number; callSid: string | null }>({ durationSec: 0, callSid: null });
  /** Igangværende anmodning til telefonsiden (seq er null, indtil serveren har svaret). */
  const remote = useRef<{ seq: number | null } | null>(null);
  /** tel:-opkald på en telefon: hvornår opkaldsskærmen første gang tog over (se effekten nedenfor). */
  const deviceCall = useRef<{ firstHidden: number | null } | null>(null);

  useEffect(() => {
    setVia(localStorage.getItem('ringeliste.via') === 'remote' ? 'remote' : 'device');
    fetch('/api/sip', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { mode: 'phone' | 'live'; accounts: SipAccount[]; error?: string }) => {
        setAccounts(d.accounts ?? []);
        if (d.error) setError(d.error);
        const saved = Number(localStorage.getItem('ringeliste.account') ?? 0);
        setAccountIdx(saved < (d.accounts?.length ?? 0) ? saved : 0);
        setMode(d.mode === 'live' ? 'live' : 'phone');
      })
      .catch(() => setMode('phone'));
  }, []);

  // Forbind til udbyderen med den valgte konto.
  const account = mode === 'live' ? accounts[accountIdx] : undefined;
  useEffect(() => {
    if (!account) return;
    let ua: UA | null = null;
    let cancelled = false;
    setLine('connecting');
    import('jssip').then((JsSIP) => {
      if (cancelled) return;
      ua = new JsSIP.UA({
        sockets: [new JsSIP.WebSocketInterface(account.wsUrl)],
        uri: `sip:${account.user}@${account.domain}`,
        password: account.password,
        authorization_user: account.authUser || undefined,
        register: account.register !== false,
        session_timers: false,
        user_agent: 'Ringeliste',
      });
      const wantsRegister = account.register !== false;
      ua.on('connected', () => { if (!wantsRegister) setLine('ready'); });
      ua.on('registered', () => setLine('ready'));
      ua.on('disconnected', () => setLine('error'));
      ua.on('registrationFailed', (e) => {
        setLine('error');
        setError(`Kunne ikke logge på udbyderen: ${CAUSES[e.cause ?? ''] ?? e.cause ?? 'ukendt fejl'}`);
      });
      // Indgående opkald håndteres ikke endnu – afvis høfligt.
      ua.on('newRTCSession', (e: { originator: string; session: RTCSession }) => {
        if (e.originator === 'remote') e.session.terminate({ status_code: 486 });
      });
      ua.start();
      uaRef.current = ua;
    });
    return () => {
      cancelled = true;
      ua?.stop();
      uaRef.current = null;
      setLine('offline');
    };
  }, [account]);

  useEffect(() => {
    if (state !== 'active') return;
    const i = setInterval(() => {
      if (answeredAt.current) setSeconds(Math.floor((Date.now() - answeredAt.current) / 1000));
    }, 500);
    return () => clearInterval(i);
  }, [state]);

  // "Min telefon": hold øje med, om telefonsiden er forbundet, og følg det opkald, der er sendt til den.
  const remoteBusy = mode === 'phone' && via === 'remote' && (state === 'connecting' || state === 'ringing' || state === 'active');
  useEffect(() => {
    if (mode !== 'phone' || via !== 'remote') { setPhoneOnline(null); return; }
    let stopped = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const apply = (d: DeskStatus) => {
      const r = remote.current;
      const mine = remoteBusy && r !== null && r.seq !== null && d.seq === r.seq;
      // Under selve samtalen er telefonsiden skjult bag opkaldsskærmen og melder sig ikke – det er forventet.
      setPhoneOnline(d.phoneOnline || (mine && d.picked && !d.ended));
      if (!mine) return;
      if (d.ended) {
        result.current.durationSec = d.durationSec ?? 0;
        answeredAt.current = null;
        remote.current = null;
        clearRemote();
        setSeconds(d.durationSec ?? 0);
        setState('ended');
      } else if (d.dialed) {
        if (state !== 'active') {
          answeredAt.current = Date.now() - Math.round((d.dialedAgo ?? 0) * 1000);
          setSeconds(Math.floor(d.dialedAgo ?? 0));
          setError(null);
          setState('active');
        }
      } else if (d.picked) {
        if (state === 'connecting') { setError(null); setState('ringing'); }
      } else if ((d.requestedAgo ?? 0) > PICKUP_TIMEOUT_SEC) {
        remote.current = null;
        clearRemote();
        setError('Telefonen hentede ikke nummeret. ' + phoneOffline());
        setState('idle');
      } else {
        setError(d.phoneOnline ? null : phoneOffline());
      }
    };

    const tick = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/phone', { cache: 'no-store' });
        const d = res.ok ? await res.json() as DeskStatus : null;
        if (d && !stopped) apply(d);
      } catch { /* prøver igen om lidt */ }
      inFlight = false;
      // I en baggrundsfane meldes der kun sjældent, lige nok til at telefonsiden ikke går på pause.
      if (!stopped) timer = setTimeout(tick, remoteBusy ? 1500 : document.hidden ? 60_000 : 8000);
    };
    const onVisible = () => { if (!document.hidden) { clearTimeout(timer); tick(); } };
    document.addEventListener('visibilitychange', onVisible);
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [mode, via, remoteBusy, state]);

  // "Denne enhed" på en telefon: under samtalen ligger siden skjult bag telefonens opkaldsskærm.
  // Tiden fra den forsvandt, til den kom frem igen, er vores bedste mål for samtalens længde.
  // På en computer bliver siden stående, så dér måles fra klikket, til brugeren selv afslutter.
  useEffect(() => {
    if (mode !== 'phone' || via !== 'device') return;
    if (!window.matchMedia('(hover: none) and (pointer: coarse)').matches) return;
    const onVisibility = () => {
      const c = deviceCall.current;
      if (!c) return;
      if (document.hidden) {
        c.firstHidden ??= Date.now();
      } else if (c.firstHidden) {
        const dur = Math.round((Date.now() - c.firstHidden) / 1000);
        result.current.durationSec = dur;
        answeredAt.current = null;
        setSeconds(dur);
        setState('ended');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [mode, via]);

  const finish = useCallback(() => {
    if (answeredAt.current) result.current.durationSec = Math.round((Date.now() - answeredAt.current) / 1000);
    answeredAt.current = null;
    sessionRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    setMuted(false);
    setState((s) => (s === 'idle' ? s : 'ended'));
  }, []);

  const answered = useCallback(() => {
    if (answeredAt.current) return;
    answeredAt.current = Date.now();
    setSeconds(0);
    setState('active');
  }, []);

  /**
   * Starter et opkald. I phone-tilstand med via = device er "Ring op" selv et tel:-link, som browseren
   * følger; her startes kun uret. label er det navn, telefonsiden viser, når via = remote.
   */
  const start = useCallback((phone: string, label = '') => {
    if (sessionRef.current || remote.current) return;
    setError(null);
    setSeconds(0);
    result.current = { durationSec: 0, callSid: null };

    if (mode === 'phone' && via === 'device') {
      result.current.callSid = 'tel';
      deviceCall.current = { firstHidden: null };
      answeredAt.current = Date.now();
      setState('active');
      return;
    }
    if (mode === 'phone') {
      const req: { seq: number | null } = { seq: null };
      remote.current = req;
      result.current.callSid = 'tel-fjern';
      setState('connecting');
      fetch('/api/phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, label }),
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({})) as { seq?: number; phoneOnline?: boolean; error?: string };
          if (!r.ok || typeof d.seq !== 'number') throw new Error(d.error || 'Kunne ikke sende nummeret til telefonen');
          if (remote.current !== req) { if (!remote.current) clearRemote(); return; } // fortrudt imens
          req.seq = d.seq;
          setPhoneOnline(Boolean(d.phoneOnline));
          if (!d.phoneOnline) setError(phoneOffline());
        })
        .catch((e) => {
          if (remote.current !== req) return;
          remote.current = null;
          setError(e instanceof Error ? e.message : String(e));
          setState('idle');
        });
      return;
    }
    if (mode !== 'live' || !account) return;
    const ua = uaRef.current;
    if (!ua || line !== 'ready') {
      setError('Ingen forbindelse til udbyderen endnu. Vent et øjeblik, eller tjek SIP-opsætningen.');
      return;
    }
    setState('connecting');
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.autoplay = true;
    }
    const audio = audioRef.current;
    try {
      const session = ua.call(`sip:${dialString(phone, account.dialFormat)}@${account.domain}`, {
        mediaConstraints: { audio: true, video: false },
        pcConfig: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
        eventHandlers: {
          peerconnection: (e) => {
            e.peerconnection.addEventListener('track', (t: RTCTrackEvent) => {
              audio.srcObject = t.streams[0] ?? new MediaStream([t.track]);
              audio.play().catch(() => {});
            });
          },
          progress: () => setState('ringing'),
          confirmed: answered,
          ended: finish,
          failed: (e) => {
            if (e.cause !== 'Canceled') setError(CAUSES[e.cause] ?? `Opkaldet fejlede: ${e.cause}`);
            finish();
          },
        },
      });
      sessionRef.current = session;
      result.current.callSid = session.id ?? null;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('idle');
    }
  }, [mode, via, account, line, answered, finish]);

  /** Lægger på (SIP), eller stopper uret/fortryder, når opkaldet går gennem telefonen. */
  const hangup = useCallback(() => {
    if (sessionRef.current) {
      try { sessionRef.current.terminate(); } catch { finish(); }
      return;
    }
    if (remote.current) {
      remote.current = null;
      clearRemote();
      setError(null);
    }
    finish();
  }, [finish]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const s = sessionRef.current;
      if (s) { if (m) s.unmute({ audio: true }); else s.mute({ audio: true }); }
      return !m;
    });
  }, []);

  const reset = useCallback(() => {
    if (remote.current) { remote.current = null; clearRemote(); }
    deviceCall.current = null;
    answeredAt.current = null;
    setState('idle');
    setSeconds(0);
    setError(null);
  }, []);

  /** Genskaber et afsluttet tel:-opkald, hvis telefonen genindlæste siden, mens samtalen var i gang. */
  const resume = useCallback((durationSec: number) => {
    result.current = { durationSec, callSid: 'tel' };
    answeredAt.current = null;
    deviceCall.current = null;
    setSeconds(durationSec);
    setState('ended');
  }, []);

  const chooseAccount = useCallback((i: number) => {
    localStorage.setItem('ringeliste.account', String(i));
    setAccountIdx(i);
  }, []);

  const chooseVia = useCallback((v: Via) => {
    localStorage.setItem('ringeliste.via', v);
    setError(null);
    setVia(v);
  }, []);

  return {
    mode, line, accounts, accountIdx, chooseAccount,
    via, chooseVia, phoneOnline,
    state, muted, seconds, error,
    start, hangup, toggleMute, reset, resume,
    /** Varighed og id for det seneste opkald. Er opkaldet stadig i gang, er det tiden indtil nu. */
    lastResult: () => (answeredAt.current
      ? { ...result.current, durationSec: Math.round((Date.now() - answeredAt.current) / 1000) }
      : result.current),
  };
}
