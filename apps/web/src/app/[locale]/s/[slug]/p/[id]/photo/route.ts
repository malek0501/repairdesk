import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/api';

/** A product's photo on the shop's page, relayed from the API (not reachable from the internet). ?v= changes with each photo. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!/^[a-z0-9-]{3,40}$/i.test(slug) || !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const res = await fetch(`${API_URL}/public/shops/${slug.toLowerCase()}/products/${id}/photo`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return new NextResponse(null, { status: 404 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
}
