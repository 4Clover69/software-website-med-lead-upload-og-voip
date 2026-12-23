import { NextResponse } from 'next/server';
import { currentUser, forbidden, hashPassword, unauthorized } from '@/lib/auth';
import { db } from '@/lib/db';

type Ctx = { params: Promise<{ id: string }> };

// Sletter brugeren og alle brugerens lister og leads.
export async function DELETE(_req: Request, { params }: Ctx) {
  const me = await currentUser();
  if (!me) return unauthorized();
  if (!me.isAdmin) return forbidden();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Ugyldig bruger' }, { status: 400 });
  const sql = await db();
  await sql.begin(async (tx) => {
    await tx`DELETE FROM lists WHERE user_id = ${id}`;
    await tx`DELETE FROM phone_links WHERE user_id = ${id}`;
    await tx`DELETE FROM users WHERE id = ${id}`;
  });
  return NextResponse.json({ ok: true });
}

// Sætter en ny adgangskode for brugeren.
export async function PATCH(req: Request, { params }: Ctx) {
  const me = await currentUser();
  if (!me) return unauthorized();
  if (!me.isAdmin) return forbidden();
  const id = Number((await params).id);
  const b = await req.json().catch(() => ({})) as { password?: string };
  const password = String(b.password ?? '');
  if (password.length < 8) return NextResponse.json({ error: 'Adgangskoden skal være mindst 8 tegn' }, { status: 400 });
  const sql = await db();
  await sql`UPDATE users SET password_hash = ${hashPassword(password)} WHERE id = ${id}`;
  return NextResponse.json({ ok: true });
}
