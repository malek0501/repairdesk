import { NextRequest, NextResponse } from 'next/server';
import { apiRaw } from '@/lib/api';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Streams an invoice PDF through the web app so the browser never needs (or sees) the API token. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return new NextResponse('Not found', { status: 404 });
  const upstream = await apiRaw(`/billing/invoices/${id}/pdf`);
  if (!upstream.ok) return new NextResponse('Not found', { status: upstream.status === 404 ? 404 : 502 });
  return new NextResponse(upstream.body, {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="invoice.pdf"', 'Cache-Control': 'private, no-store' },
  });
}
