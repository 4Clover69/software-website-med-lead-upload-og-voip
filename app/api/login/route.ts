import { NextResponse } from 'next/server';
import { ADMIN_ID, SESSION_COOKIE, SESSION_DAYS, authEnabled, checkAdminLogin, createSession } from '@/lib/session';
import { verifyPassword } from '@/lib/auth';
import { db } from '@/lib/db';

// Bremser gætteri: højst 10 forkerte forsøg pr. 15 minutter (pr. serverproces).
const fails: number[] = [];

export async function POST(req: Request) {
  if (!authEnabled()) {
    return NextResponse.json({ error: 'Der er ikke sat en adgangskode. Sæt APP_PASSWORD i miljøvariablerne.' }, { status: 503 });
  }
  const now = Date.now();
  while (fails.length && fails[0] < now - 15 * 60_000) fails.shift();
  if (fails.length >= 10) {
    return NextResponse.json({ error: 'For mange forsøg. Prøv igen om lidt.' }, { status: 429 });
  }
  const b = await req.json().catch(() => ({})) as { user?: string; password?: string };
  const user = String(b.user ?? '').trim();
  const password = String(b.password ?? '');

  let userId: number | null = null;
  if (await checkAdminLogin(user, password)) {
    userId = ADMIN_ID;
  } else if (user && password) {
    const sql = await db();
    const [row] = await sql`SELECT id, password_hash FROM users WHERE lower(username) = ${user.toLowerCase()}`;
    if (row && verifyPassword(password, row.password_hash as string)) userId = row.id as number;
  }
  if (userId === null) {
    fails.push(now);
    await new Promise((r) => setTimeout(r, 400));
    return NextResponse.json({ error: 'Forkert brugernavn eller adgangskode' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSession(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
  return res;
}
