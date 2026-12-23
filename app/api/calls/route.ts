import { NextResponse } from 'next/server';
import { db, STATUSES } from '@/lib/db';
import { currentUser, unauthorized } from '@/lib/auth';

// Gemmer udfaldet af et opkald og opdaterer leadet.
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const b = await req.json().catch(() => null) as
    { leadId?: number; outcome?: string; durationSec?: number; callSid?: string; notes?: string; called?: boolean } | null;
  if (!b?.leadId || !b.outcome || !(STATUSES as readonly string[]).includes(b.outcome) || b.outcome === 'new') {
    return NextResponse.json({ error: 'Ugyldigt udfald' }, { status: 400 });
  }
  const sql = await db();
  const leadId = Number(b.leadId);
  const [own] = await sql`
    SELECT 1 FROM leads d JOIN lists l ON l.id = d.list_id WHERE d.id = ${leadId} AND l.user_id = ${me.id}`;
  if (!own) return NextResponse.json({ error: 'Lead ikke fundet' }, { status: 404 });
  if (b.called) {
    await sql`INSERT INTO calls (lead_id, call_sid, outcome, duration_sec)
      VALUES (${leadId}, ${b.callSid ?? null}, ${b.outcome}, ${Math.max(0, Math.round(b.durationSec ?? 0))})`;
    await sql`UPDATE leads SET attempts = attempts + 1, last_called_at = now() WHERE id = ${leadId}`;
  }
  const notes = typeof b.notes === 'string' ? b.notes : null;
  const [lead] = await sql`
    UPDATE leads SET status = ${b.outcome}, notes = COALESCE(${notes}, notes) WHERE id = ${leadId} RETURNING *`;
  return NextResponse.json(lead ?? null);
}
