import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser, unauthorized } from '@/lib/auth';
import { normalizePhone } from '@/lib/phone';

export const dynamic = 'force-dynamic';

export async function GET() {
  const me = await currentUser();
  if (!me) return unauthorized();
  const sql = await db();
  const rows = await sql`
    SELECT l.id, l.name, l.created_at,
      COUNT(d.id)::int AS total,
      COUNT(d.id) FILTER (WHERE d.status = 'new')::int AS fresh
    FROM lists l LEFT JOIN leads d ON d.list_id = l.id
    WHERE l.user_id = ${me.id}
    GROUP BY l.id ORDER BY l.id DESC`;
  return NextResponse.json(rows);
}

type InLead = { name?: string; company?: string; phone?: string; email?: string; extra?: Record<string, string> };

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const body = await req.json().catch(() => null) as { name?: string; leads?: InLead[] } | null;
  const name = body?.name?.trim();
  if (!name || !Array.isArray(body?.leads)) {
    return NextResponse.json({ error: 'Mangler navn eller leads' }, { status: 400 });
  }
  if (body.leads.length > 50000) {
    return NextResponse.json({ error: 'Højst 50.000 leads pr. liste' }, { status: 400 });
  }
  const seen = new Set<string>();
  let skipped = 0, duplicates = 0;
  const rows: { name: string; company: string; phone: string; email: string; extra: string }[] = [];
  for (const l of body.leads) {
    const phone = normalizePhone(l.phone);
    if (!phone) { skipped++; continue; }
    if (seen.has(phone)) { duplicates++; continue; }
    seen.add(phone);
    rows.push({
      name: String(l.name ?? '').trim(), company: String(l.company ?? '').trim(), phone,
      email: String(l.email ?? '').trim(), extra: JSON.stringify(l.extra ?? {}),
    });
  }
  if (!rows.length) {
    return NextResponse.json({ error: 'Ingen gyldige telefonnumre fundet i filen' }, { status: 400 });
  }
  const sql = await db();
  const id = await sql.begin(async (tx) => {
    const [list] = await tx`INSERT INTO lists (name, user_id) VALUES (${name}, ${me.id}) RETURNING id`;
    for (let i = 0; i < rows.length; i += 1000) {
      const chunk = rows.slice(i, i + 1000).map((r) => ({ list_id: list.id as number, ...r }));
      await tx`INSERT INTO leads ${tx(chunk, 'list_id', 'name', 'company', 'phone', 'email', 'extra')}`;
    }
    return list.id as number;
  });
  return NextResponse.json({ id, imported: rows.length, skipped, duplicates });
}
