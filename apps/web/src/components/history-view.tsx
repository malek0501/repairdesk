'use client';

import { ChevronRight, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { loadHistoryPage } from '@/app/actions/history';
import type { HistoryItem, HistoryPage } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import type { HistoryFilters } from '@/lib/history';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { StatusBadge } from './status-badge';
import { WarrantyBadge } from './warranty-badge';

const SCOPES = ['all', 'open', 'closed'] as const;

/**
 * Searchable, scrollable list of every repair (finished ones included). The filters live in the URL, so a search can be
 * bookmarked and the back button works; more rows load by themselves when the list is scrolled to the bottom.
 */
export function HistoryView({ first, filters, locale, t, currency, timeZone }: { first: HistoryPage; filters: HistoryFilters; locale: Locale; t: Dict; currency: string; timeZone: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const h = t.history;

  // ----- filters (typing is debounced; everything else applies at once)
  const [q, setQ] = useState(filters.q);
  const go = useCallback(
    (next: Partial<HistoryFilters>) => {
      const f = { ...filters, ...next };
      const p = new URLSearchParams();
      if (f.q.trim()) p.set('q', f.q.trim());
      if (f.scope !== 'all') p.set('scope', f.scope);
      if (f.from) p.set('from', f.from);
      if (f.to) p.set('to', f.to);
      const qs = p.toString();
      startTransition(() => router.replace(`/${locale}/history${qs ? `?${qs}` : ''}`, { scroll: false }));
    },
    [filters, locale, router],
  );
  useEffect(() => {
    if (q.trim() === filters.q.trim()) return;
    const id = setTimeout(() => go({ q }), 320);
    return () => clearTimeout(id);
  }, [q, filters.q, go]);

  // ----- rows: the server sends the first page, the rest is loaded on scroll
  const [items, setItems] = useState<HistoryItem[]>(first.items);
  const [cursor, setCursor] = useState<string | null>(first.nextCursor);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLUListElement>(null);
  const sentinel = useRef<HTMLLIElement>(null);
  useEffect(() => {
    setItems(first.items);
    setCursor(first.nextCursor);
  }, [first]);

  const more = useCallback(async () => {
    if (!cursor || loading) return;
    setLoading(true);
    const page = await loadHistoryPage(filters, cursor);
    setLoading(false);
    if (!page) return setCursor(null);
    setItems((cur) => {
      const seen = new Set(cur.map((i) => i.id));
      return [...cur, ...page.items.filter((i) => !seen.has(i.id))];
    });
    setCursor(page.nextCursor);
  }, [cursor, loading, filters]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void more(), { root: box.current, rootMargin: '160px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, more, items.length]);

  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone });
  const active = filters.q || filters.scope !== 'all' || filters.from || filters.to;

  return (
    <div>
      <div className="glass-solid space-y-4 p-4 sm:p-5">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={h.search} aria-label={h.search} className="input ps-11" />
        </div>

        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div role="group" aria-label={h.title} className="flex flex-wrap gap-1.5">
            {SCOPES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={filters.scope === s}
                onClick={() => go({ scope: s })}
                className={`min-h-11 rounded-xl px-3.5 text-sm font-semibold transition-colors ${filters.scope === s ? 'bg-primary-soft text-primary' : 'text-muted hover:text-fg'}`}
                style={filters.scope === s ? undefined : { background: 'var(--surface-2)' }}
              >
                {h.scope[s]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="h-from" className="mb-1 block text-xs font-semibold text-muted">{h.from}</label>
              <input id="h-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => go({ from: e.target.value })} dir="ltr" className="input min-h-11 w-auto py-1.5 text-sm" />
            </div>
            <div>
              <label htmlFor="h-to" className="mb-1 block text-xs font-semibold text-muted">{h.to}</label>
              <input id="h-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => go({ to: e.target.value })} dir="ltr" className="input min-h-11 w-auto py-1.5 text-sm" />
            </div>
          </div>
          {active && (
            <button
              type="button"
              onClick={() => {
                setQ('');
                go({ q: '', scope: 'all', from: '', to: '' });
              }}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              <X aria-hidden className="size-4" /> {h.clear}
            </button>
          )}
        </div>
      </div>

      <p className="mt-4 mb-2 text-sm text-muted" aria-live="polite">
        {fill(h.count, { n: items.length })}
        {cursor ? '+' : ''}
      </p>

      {/* A fixed-height scrolling area: the page stays short however long the history gets */}
      <ul
        ref={box}
        className="max-h-[62dvh] divide-y overflow-y-auto rounded-3xl pe-1"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-sm)' }}
        tabIndex={0}
        aria-label={h.title}
      >
        {items.length === 0 && <li className="p-8 text-center text-muted">{h.none}</li>}
        {items.map((tk) => {
          const amount = tk.final_amount ?? tk.estimate_amount;
          return (
            <li key={tk.id}>
              <Link href={`/${locale}/tickets/${tk.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--surface-2)] sm:gap-4 sm:px-5">
                <span className="w-14 shrink-0 text-sm font-bold text-muted tabular-nums">#{tk.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{tk.brand} {tk.model}</span>
                  <span className="block truncate text-sm text-muted">
                    {tk.customer_name} · <bdi dir="ltr">{tk.customer_phone}</bdi>
                  </span>
                  <WarrantyBadge tk={tk} t={t} locale={locale} timeZone={timeZone} />
                </span>
                <span className="hidden shrink-0 text-sm text-muted sm:block" title={h.dropped}>{day.format(new Date(tk.created_at))}</span>
                <span className="hidden w-28 shrink-0 text-end text-sm font-bold tabular-nums md:block">{amount !== null ? formatMoney(amount, currency, locale) : ''}</span>
                <StatusBadge status={tk.status} label={t.status[tk.status]} className="shrink-0" />
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:rotate-180" />
              </Link>
            </li>
          );
        })}
        {cursor && <li ref={sentinel} className="py-4 text-center text-sm text-muted">{h.more}</li>}
        {!cursor && items.length > 0 && <li className="py-4 text-center text-sm text-muted">{h.end}</li>}
      </ul>
    </div>
  );
}
