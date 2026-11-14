import { NextRequest, NextResponse } from 'next/server';
import { api, type Part } from '@/lib/api';

/** Parts matching what is typed in the picker on a repair (a cancellable GET, for the same reason as /new/hint). */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100);
  try {
    const parts = await api<Part[]>(`/parts${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    // An article with colours is picked by its colour (the stock is per colour).
    const pickable = parts.filter((p) => !p.has_variants).map((p) => (p.variant_label ? { ...p, name: `${p.name} — ${p.variant_label}` } : p));
    return NextResponse.json(pickable.slice(0, 8));
  } catch {
    return NextResponse.json([]);
  }
}
