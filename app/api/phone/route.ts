import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser, unauthorized } from '@/lib/auth';
import { normalizePhone } from '@/lib/phone';

export const dynamic = 'force-dynamic';

// "Min telefon": computeren lægger et nummer til brugerens telefon, og telefonsiden (/telefon)
// henter det og ringer op gennem telefonens SIM-kort. Der er én række pr. bruger i phone_links;
// seq tæller anmodningerne, så en forsinket besked om et gammelt opkald aldrig rammer et nyt.

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

/** `?role=phone`: telefonsiden spørger efter næste nummer. Ellers: computeren spørger til status. */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const sql = await db();

  if (new URL(req.url).searchParams.get('role') === 'phone') {
    const [r] = await sql`
      INSERT INTO phone_links (user_id, phone_seen_at) VALUES (${me.id}, now())
      ON CONFLICT (user_id) DO UPDATE SET
        phone_seen_at = now(),
        picked_at = CASE
          WHEN phone_links.phone IS NOT NULL AND phone_links.ended_at IS NULL
            AND phone_links.requested_at > now() - interval '3 minutes'
          THEN COALESCE(phone_links.picked_at, now())
          ELSE phone_links.picked_at END
      RETURNING seq, phone, label,
        COALESCE(phone IS NOT NULL AND ended_at IS NULL AND requested_at > now() - interval '3 minutes', false) AS open,
        COALESCE(desk_seen_at > now() - interval '30 seconds', false) AS desk_active,
        COALESCE(desk_seen_at > now() - interval '150 seconds', false) AS desk_present`;
    return NextResponse.json({
      user: me.id,
      deskActive: r.desk_active as boolean,
      deskPresent: r.desk_present as boolean,
      request: r.open ? { seq: r.seq as number, phone: r.phone as string, label: r.label as string } : null,
    });
  }

  const [r] = await sql`
    INSERT INTO phone_links (user_id, desk_seen_at) VALUES (${me.id}, now())
    ON CONFLICT (user_id) DO UPDATE SET desk_seen_at = now()
    RETURNING seq, phone IS NOT NULL AS pending,
      picked_at IS NOT NULL AS picked, dialed_at IS NOT NULL AS dialed, ended_at IS NOT NULL AS ended,
      duration_sec,
      EXTRACT(EPOCH FROM now() - dialed_at)::float8 AS dialed_ago,
      EXTRACT(EPOCH FROM now() - requested_at)::float8 AS requested_ago,
      COALESCE(phone_seen_at > now() - interval '12 seconds', false) AS phone_online`;
  return NextResponse.json({
    seq: r.seq as number,
    pending: r.pending as boolean,
    picked: r.picked as boolean,
    dialed: r.dialed as boolean,
    ended: r.ended as boolean,
    durationSec: r.duration_sec as number | null,
    dialedAgo: r.dialed_ago as number | null,
    requestedAgo: r.requested_ago as number | null,
    phoneOnline: r.phone_online as boolean,
  });
}

/** Computeren beder telefonen ringe et nummer op. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const b = await req.json().catch(() => null) as { phone?: string; label?: string } | null;
  const phone = normalizePhone(b?.phone);
  if (!phone) return bad('Ugyldigt telefonnummer');
  const label = String(b?.label ?? '').slice(0, 120);
  const sql = await db();
  const [r] = await sql`
    INSERT INTO phone_links (user_id, seq, phone, label, requested_at, desk_seen_at)
    VALUES (${me.id}, 1, ${phone}, ${label}, now(), now())
    ON CONFLICT (user_id) DO UPDATE SET
      seq = phone_links.seq + 1, phone = EXCLUDED.phone, label = EXCLUDED.label,
      requested_at = now(), picked_at = NULL, dialed_at = NULL, ended_at = NULL, duration_sec = NULL,
      desk_seen_at = now()
    RETURNING seq, COALESCE(phone_seen_at > now() - interval '12 seconds', false) AS phone_online`;
  return NextResponse.json({ seq: r.seq as number, phoneOnline: r.phone_online as boolean });
}

/** Telefonsiden melder, at opkaldet er startet ("dialed") eller slut ("ended" med varighed). */
export async function PATCH(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const b = await req.json().catch(() => null) as { seq?: number; event?: string; durationSec?: number } | null;
  const seq = Number(b?.seq);
  if (!Number.isInteger(seq)) return bad('Mangler seq');
  const sql = await db();
  if (b?.event === 'dialed') {
    await sql`
      UPDATE phone_links SET dialed_at = COALESCE(dialed_at, now()), phone_seen_at = now()
      WHERE user_id = ${me.id} AND seq = ${seq} AND phone IS NOT NULL AND ended_at IS NULL`;
  } else if (b?.event === 'ended') {
    const dur = Math.max(0, Math.min(6 * 3600, Math.round(Number(b.durationSec) || 0)));
    await sql`
      UPDATE phone_links SET ended_at = now(), duration_sec = ${dur}, phone_seen_at = now(),
        dialed_at = COALESCE(dialed_at, now() - (${dur}::int * interval '1 second'))
      WHERE user_id = ${me.id} AND seq = ${seq} AND phone IS NOT NULL AND ended_at IS NULL`;
  } else {
    return bad('Ukendt hændelse');
  }
  return NextResponse.json({ ok: true });
}

/** Computeren fortryder eller rydder op efter et opkald, så telefonsiden går tilbage til at vente. */
export async function DELETE() {
  const me = await currentUser();
  if (!me) return unauthorized();
  const sql = await db();
  await sql`UPDATE phone_links SET phone = NULL WHERE user_id = ${me.id}`;
  return NextResponse.json({ ok: true });
}
