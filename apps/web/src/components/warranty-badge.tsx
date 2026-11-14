import { ShieldCheck } from 'lucide-react';
import type { TicketCard } from '@/lib/api';
import { warrantyEnd } from '@/lib/dates';
import { fill, type Dict, type Locale } from '@/lib/i18n';

/** "Under warranty until …" for a handed-back repair still covered; nothing otherwise. Used in lists (history, customer). */
export function WarrantyBadge({ tk, t, locale, timeZone }: { tk: TicketCard; t: Dict; locale: Locale; timeZone: string }) {
  if (tk.status !== 'picked_up') return null;
  const end = warrantyEnd(tk.picked_up_at, tk.warranty_days);
  if (!end || end.getTime() <= Date.now()) return null;
  return (
    <span className="mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--st-ready-bg)', color: 'var(--st-ready-fg)' }}>
      <ShieldCheck aria-hidden className="size-3.5" />
      {fill(t.track.warrantyUntil, { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(end) })}
    </span>
  );
}
