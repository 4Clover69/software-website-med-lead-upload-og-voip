import { NextResponse } from 'next/server';
import { currentUser, unauthorized } from '@/lib/auth';
import { authEnabled } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ ...user, authEnabled: authEnabled() });
}
