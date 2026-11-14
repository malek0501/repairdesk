import { NextRequest, NextResponse } from 'next/server';
import { api, type PriceHint } from '@/lib/api';

/**
 * Usual price for a model + issue, fetched while staff type on the new-repair form. A plain GET (not a server action):
 * server actions run one at a time, so a hint still on its way would hold up the form's own submit, and the browser can
 * cancel a GET when the next keystroke makes it useless.
 */
export async function GET(req: NextRequest) {
  const model = (req.nextUrl.searchParams.get('model') ?? '').trim().slice(0, 100);
  const issue = (req.nextUrl.searchParams.get('issue') ?? '').trim().slice(0, 60);
  if (model.length < 2) return NextResponse.json(null);
  try {
    const q = new URLSearchParams({ model, ...(issue ? { issue } : {}) });
    return NextResponse.json(await api<PriceHint>(`/tickets/price-hint?${q}`));
  } catch {
    return NextResponse.json(null); // a hint is optional: never an error for the user
  }
}
