import { NextResponse } from 'next/server';
import { accountsFor, sipAccounts } from '@/lib/sip';
import { currentUser, unauthorized } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Giver den indloggede browser de SIP-konti, den skal ringe med.
// Browseren skal selv kunne logge på udbyderen, så adgangskoderne følger med – kun bag login.
// Uden SIP-konti ringer appen gennem brugerens egen telefon (mode "phone").
export async function GET() {
  const user = await currentUser();
  if (!user) return unauthorized();
  const all = sipAccounts();
  // Hver bruger får kun sine egne numre (feltet "owner") – andres SIP-adgangskoder sendes aldrig med.
  const accounts = accountsFor(all.accounts, user.username);
  return NextResponse.json({ mode: accounts.length ? 'live' : 'phone', accounts, error: all.error });
}
