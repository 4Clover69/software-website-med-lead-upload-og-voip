import { NextResponse } from 'next/server';
import { db, STATUSES } from '@/lib/db';
import { currentUser, unauthorized } from '@/lib/auth';

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const id = Number((await params).id);
  const body = await req.json().catch(() => ({})) as { status?: string; notes?: string };
  const sql = await db();
  const mine = sql`id = ${id} AND list_id IN (SELECT id FROM lists WHERE user_id = ${me.id})`;
  if (typeof body.notes === 'string') await sql`UPDATE leads SET notes = ${body.notes} WHERE ${mine}`;
  if (body.status && (STATUSES as readonly string[]).includes(body.status)) {
    await sql`UPDATE leads SET status = ${body.status} WHERE ${mine}`;
  }
  const [lead] = await sql`SELECT * FROM leads WHERE ${mine}`;
  return lead ? NextResponse.json(lead) : NextResponse.json({ error: 'Lead ikke fundet' }, { status: 404 });
}
