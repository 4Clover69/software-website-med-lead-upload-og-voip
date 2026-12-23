import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { db } from './db';
import { ADMIN_ID, SESSION_COOKIE, adminName, authEnabled, sessionUserId } from './session';

export type User = { id: number; username: string; isAdmin: boolean };

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Den indloggede bruger, eller null. Uden APP_PASSWORD (kun lokal udvikling) er man administrator. */
export async function currentUser(): Promise<User | null> {
  const admin: User = { id: ADMIN_ID, username: adminName(), isAdmin: true };
  if (!authEnabled()) return process.env.NODE_ENV === 'production' ? null : admin;
  const uid = await sessionUserId((await cookies()).get(SESSION_COOKIE)?.value);
  if (uid === null) return null;
  if (uid === ADMIN_ID) return admin;
  const sql = await db();
  const [row] = await sql`SELECT id, username FROM users WHERE id = ${uid}`;
  return row ? { id: row.id as number, username: row.username as string, isAdmin: false } : null;
}

export const unauthorized = () => NextResponse.json({ error: 'Ikke logget ind' }, { status: 401 });
export const forbidden = () => NextResponse.json({ error: 'Kun administratoren har adgang' }, { status: 403 });
