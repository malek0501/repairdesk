import { cookies } from 'next/headers';
import { ACCESS_COOKIE, REFRESH_COOKIE, cookieBase } from './cookies';

// Tokens live ONLY in httpOnly cookies, so page JavaScript (and any XSS) can never read them.
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export async function setSession(t: TokenPair) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, t.accessToken, { ...cookieBase, maxAge: t.expiresIn - 30 });
  jar.set(REFRESH_COOKIE, t.refreshToken, { ...cookieBase, maxAge: 60 * 60 * 24 * 30 });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

export async function getAccessToken() {
  return (await cookies()).get(ACCESS_COOKIE)?.value;
}

export async function hasSession() {
  const jar = await cookies();
  return Boolean(jar.get(ACCESS_COOKIE) || jar.get(REFRESH_COOKIE));
}
