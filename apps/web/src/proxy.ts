import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_COOKIE, LOCALE_COOKIE, REFRESH_COOKIE, cookieBase } from './lib/cookies';
import { DEFAULT_LOCALE, isLocale, LOCALES } from './lib/i18n';

const API_URL = process.env.API_URL ?? 'http://localhost:3001/api/v1';

interface Pair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// Refresh tokens are single-use. If several requests arrive at once with the same expired session
// (page + prefetches), they must share ONE refresh call, otherwise the API would treat the second
// use as token theft and sign the user out.
const inflight = new Map<string, Promise<Pair | null>>();

function refreshOnce(refreshToken: string, clientIp: string | null): Promise<Pair | null> {
  let p = inflight.get(refreshToken);
  if (!p) {
    p = fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(clientIp ? { 'X-Forwarded-For': clientIp } : {}) },
      body: JSON.stringify({ refreshToken }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<Pair>) : null))
      .catch(() => null)
      .finally(() => setTimeout(() => inflight.delete(refreshToken), 10_000));
    inflight.set(refreshToken, p);
  }
  return p;
}

function detectLocale(req: NextRequest) {
  const saved = req.cookies.get(LOCALE_COOKIE)?.value;
  if (saved && isLocale(saved)) return saved;
  for (const part of (req.headers.get('accept-language') ?? '').split(',')) {
    const tag = part.split(';')[0].trim().slice(0, 2).toLowerCase();
    if (isLocale(tag)) return tag;
  }
  return DEFAULT_LOCALE;
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const first = pathname.split('/')[1];

  if (!isLocale(first)) {
    const url = req.nextUrl.clone();
    url.pathname = `/${detectLocale(req)}${pathname === '/' ? '' : pathname}`;
    url.search = search;
    return NextResponse.redirect(url);
  }

  let res = NextResponse.next();
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!req.cookies.get(ACCESS_COOKIE)?.value && refresh) {
    const pair = await refreshOnce(refresh, req.headers.get('x-forwarded-for'));
    if (pair) {
      // Make the new tokens visible to this very request's server components, and persist them in the browser.
      req.cookies.set(ACCESS_COOKIE, pair.accessToken);
      req.cookies.set(REFRESH_COOKIE, pair.refreshToken);
      res = NextResponse.next({ request: { headers: req.headers } });
      res.cookies.set(ACCESS_COOKIE, pair.accessToken, { ...cookieBase, maxAge: pair.expiresIn - 30 });
      res.cookies.set(REFRESH_COOKIE, pair.refreshToken, { ...cookieBase, maxAge: 60 * 60 * 24 * 30 });
    } else {
      req.cookies.delete(REFRESH_COOKIE);
      res = NextResponse.next({ request: { headers: req.headers } });
      res.cookies.delete(REFRESH_COOKIE);
    }
  }

  res.cookies.set(LOCALE_COOKIE, first, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
  return res;
}

export const config = { matcher: ['/((?!_next|api|.*\\..*).*)'] };

export const _locales = LOCALES;
