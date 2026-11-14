import { NextRequest, NextResponse } from 'next/server';
import { api, type Part } from '@/lib/api';

/** Parts matching what is typed in the picker on a repair (a cancellable GET, for the same reason as /new/hint). */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100);
  try {
    const parts = await api<Part[]>(`/parts${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    return NextResponse.json(parts.slice(0, 8));
  } catch {
    return NextResponse.json([]);
  }
}
