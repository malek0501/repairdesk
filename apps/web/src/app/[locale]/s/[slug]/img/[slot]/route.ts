import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/api';

/**
 * A shop's own photo for its public page, relayed from the API (which is not reachable from the internet).
 * The page links it with ?v=<upload time>, so a replaced photo gets a new address and browsers may cache each one for a day.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string; slot: string }> }) {
  const { slug, slot } = await params;
  if (!/^[a-z0-9-]{3,40}$/i.test(slug) || !['hero', 'shop'].includes(slot)) return new NextResponse(null, { status: 404 });
  const res = await fetch(`${API_URL}/public/shops/${slug.toLowerCase()}/images/${slot}`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return new NextResponse(null, { status: 404 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
}
