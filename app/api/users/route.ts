import { NextResponse } from 'next/server';
import { currentUser, forbidden, hashPassword, unauthorized } from '@/lib/auth';
import { adminName } from '@/lib/session';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const me = await currentUser();
  if (!me) return unauthorized();
  if (!me.isAdmin) return forbidden();
  const sql = await db();
  const rows = await sql`
    SELECT u.id, u.username, u.created_at, COUNT(l.id)::int AS lists
    FROM users u LEFT JOIN lists l ON l.user_id = u.id
    GROUP BY u.id ORDER BY u.username`;
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  if (!me.isAdmin) return forbidden();
  const b = await req.json().catch(() => ({})) as { username?: string; password?: string };
  const username = String(b.username ?? '').trim();
  const password = String(b.password ?? '');
  if (!/^[\w.@-]{2,40}$/.test(username)) {
    return NextResponse.json({ error: 'Brugernavn skal være 2-40 tegn (bogstaver, tal, punktum, bindestreg, @)' }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Adgangskoden skal være mindst 8 tegn' }, { status: 400 });
  }
  const sql = await db();
  const [taken] = await sql`SELECT 1 FROM users WHERE lower(username) = ${username.toLowerCase()}`;
  if (taken || username.toLowerCase() === adminName().toLowerCase()) {
    return NextResponse.json({ error: 'Brugernavnet er allerede i brug' }, { status: 409 });
  }
  const [row] = await sql`
    INSERT INTO users (username, password_hash) VALUES (${username}, ${hashPassword(password)})
    RETURNING id, username, created_at`;
  return NextResponse.json({ ...row, lists: 0 });
}
