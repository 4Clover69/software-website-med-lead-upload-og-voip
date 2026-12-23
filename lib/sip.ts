export type SipAccount = {
  /** Nummeret der ringes fra, f.eks. +4512345678 (vises i appen). */
  number: string;
  /** SIP-brugernavn hos udbyderen. */
  user: string;
  password: string;
  /** SIP-domæne, f.eks. sip.udbyder.dk */
  domain: string;
  /** WebSocket-adresse, f.eks. wss://sip.udbyder.dk:7443 */
  wsUrl: string;
  /** Kun hvis udbyderen bruger et separat godkendelses-brugernavn. */
  authUser?: string;
  /** Registrér hos udbyderen (standard: true). */
  register?: boolean;
  /** Hvordan nummeret sendes: "e164" (+4512345678), "00" (004512345678) eller "national" (12345678). */
  dialFormat?: 'e164' | '00' | 'national';
  /** Appens brugernavn på den bruger, nummeret tilhører. Uden feltet deles nummeret af alle brugere. */
  owner?: string;
};

/** De konti en bestemt bruger må ringe fra: brugerens egne plus dem uden ejer. */
export function accountsFor(accounts: SipAccount[], username: string): SipAccount[] {
  const me = username.trim().toLowerCase();
  return accounts.filter((a) => !a.owner || a.owner.trim().toLowerCase() === me);
}

export function sipAccounts(): { accounts: SipAccount[]; error?: string } {
  const raw = process.env.SIP_ACCOUNTS?.trim();
  if (!raw) return { accounts: [] };
  try {
    const parsed = JSON.parse(raw);
    const list = (Array.isArray(parsed) ? parsed : [parsed]) as SipAccount[];
    const bad = list.findIndex((a) => !a?.number || !a.user || !a.password || !a.domain || !/^wss?:\/\//.test(a.wsUrl ?? ''));
    if (bad >= 0) return { accounts: [], error: `Konto nr. ${bad + 1} i SIP_ACCOUNTS mangler number, user, password, domain eller wsUrl` };
    return { accounts: list };
  } catch {
    return { accounts: [], error: 'SIP_ACCOUNTS er ikke gyldig JSON' };
  }
}
