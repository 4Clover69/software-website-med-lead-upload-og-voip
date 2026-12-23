import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser, unauthorized } from '@/lib/auth';

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const id = Number((await params).id);
  const sql = await db();
  await sql`DELETE FROM lists WHERE id = ${id} AND user_id = ${me.id}`;
  return NextResponse.json({ ok: true });
}
