// Signeret session-cookie (HMAC). Bruges både af proxy.ts og API-ruterne.
// Bruger-id 0 er administratoren fra APP_USER/APP_PASSWORD; øvrige brugere ligger i databasen.
export const SESSION_COOKIE = 'ringeliste_session';
export const SESSION_DAYS = 30;
export const ADMIN_ID = 0;

const enc = new TextEncoder();

async function sign(data: string): Promise<string> {
  const secret = process.env.SESSION_SECRET || process.env.APP_PASSWORD || '';
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const authEnabled = () => Boolean(process.env.APP_PASSWORD);
export const adminName = () => process.env.APP_USER || 'admin';

export async function createSession(userId: number): Promise<string> {
  const exp = Date.now() + SESSION_DAYS * 86400_000;
  return `${userId}.${exp}.${await sign(`session:${userId}:${exp}`)}`;
}

/** Returnerer bruger-id for en gyldig session, ellers null. */
export async function sessionUserId(value: string | undefined): Promise<number | null> {
  if (!value) return null;
  const [uid, exp, sig] = value.split('.');
  if (!uid || !exp || !sig || !/^\d+$/.test(uid) || Number(exp) < Date.now()) return null;
  return same(sig, await sign(`session:${uid}:${exp}`)) ? Number(uid) : null;
}

export async function checkAdminLogin(user: string, password: string): Promise<boolean> {
  const okUser = same(await sign(`u:${user.toLowerCase()}`), await sign(`u:${adminName().toLowerCase()}`));
  const okPass = same(await sign(`p:${password}`), await sign(`p:${process.env.APP_PASSWORD}`));
  return okUser && okPass;
}
