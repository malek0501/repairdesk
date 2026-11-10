import { NextResponse } from 'next/server';

// Always live: an uptime monitor must see the real state, never a cached answer.
export const dynamic = 'force-dynamic';

const API_URL = process.env.API_URL ?? 'http://localhost:3001/api/v1';

/**
 * Public health check for an external uptime monitor (e.g. https://your-domain/api/health).
 * 200 only when the web app AND the API AND the database all answer; otherwise 503.
 * Reveals nothing beyond ok/down, so it is safe to expose.
 */
export async function GET() {
  try {
    const res = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
    if (res.ok) return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    // fall through
  }
  return NextResponse.json({ status: 'down' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
