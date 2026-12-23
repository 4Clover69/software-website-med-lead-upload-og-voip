import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser, unauthorized } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return unauthorized();
  const listId = Number(new URL(req.url).searchParams.get('listId'));
  if (!listId) return NextResponse.json([]);
  const sql = await db();
  return NextResponse.json(await sql`
    SELECT d.* FROM leads d JOIN lists l ON l.id = d.list_id
    WHERE d.list_id = ${listId} AND l.user_id = ${me.id} ORDER BY d.id`);
}
