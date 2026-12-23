import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, authEnabled, sessionUserId } from '@/lib/session';

// Alt kræver login, når APP_PASSWORD er sat. Uden adgangskode er appen kun åben
// under lokal udvikling; i produktion er den spærret, indtil der er sat en.
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === '/login' || pathname === '/api/login') return NextResponse.next();
  if (!authEnabled() && process.env.NODE_ENV !== 'production') return NextResponse.next();
  if (authEnabled() && (await sessionUserId(req.cookies.get(SESSION_COOKIE)?.value)) !== null) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Ikke logget ind' }, { status: 401 });
  // Husk, hvor brugeren var på vej hen (f.eks. /telefon), så login kan sende dem videre dertil.
  const login = new URL('/login', req.url);
  if (pathname !== '/') login.searchParams.set('next', pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
