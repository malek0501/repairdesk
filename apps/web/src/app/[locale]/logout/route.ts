import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/api';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/cookies';

export async function GET(req: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  if (access) {
    // Best effort: revoke refresh tokens server-side too.
    await fetch(`${API_URL}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${access}` } }).catch(() => undefined);
  }
  // Relative Location: behind a proxy/container, req.url holds the INTERNAL address (0.0.0.0:3000), not the public one.
  const res = new NextResponse(null, { status: 307, headers: { Location: `/${locale}/login` } });
  res.cookies.delete(ACCESS_COOKIE);
  res.cookies.delete(REFRESH_COOKIE);
  return res;
}
