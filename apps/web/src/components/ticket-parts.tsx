'use client';

import { Minus, Package, PackageCheck, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { addTicketPartAction, consumeTicketPartAction, removeTicketPartAction } from '@/app/actions/stock';
import type { Part, TicketPart } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';

/**
 * Parts on a repair (stock module). Adding a part takes it from stock when there is some; otherwise the repair is
 * recorded as waiting for it, and "Arrived" takes it from stock later. Purchase costs only for those who may see them.
 */
export function TicketParts({ ticketId, initial, locale, t, currency, editable, canManageStock }: {
  ticketId: string; initial: TicketPart[]; locale: Locale; t: Dict; currency: string; editable: boolean; canManageStock: boolean;
}) {
  const p = t.parts;
  const [parts, setParts] = useState(initial);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Part[]>([]);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  useEffect(() => setParts(initial), [initial]);

  // Search as you type (small debounce so a fast typist does not fire a request per letter).
  // A cancellable GET, not a server action: actions run one at a time and would hold up "Add" / "Remove".
  useEffect(() => {
    if (!editable) return;
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      fetch(`/${locale}/stock/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<Part[]>) : []))
        .then((r) => setFound(r.slice(0, 8)))
        .catch(() => undefined);
    }, 250);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [q, editable, locale]);

  const run = (fn: () => Promise<{ parts?: TicketPart[]; error?: string }>) =>
    start(async () => {
      setError('');
      const r = await fn();
      if (r.parts) setParts(r.parts);
      if (r.error) setError(r.error);
    });

  const cost = parts.reduce((n, x) => n + (x.status === 'used' && x.unit_cost !== null ? x.unit_cost * x.quantity : 0), 0);
  const seesCost = parts.some((x) => x.unit_cost !== null);

  return (
    <div className="space-y-4">
      {parts.length === 0 ? (
        <p className="text-sm text-muted">{p.none}</p>
      ) : (
        <ul className="space-y-2">
          {parts.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-2xl p-3" style={{ background: 'var(--surface-2)' }}>
              {x.status === 'used' ? <PackageCheck aria-hidden className="size-5 shrink-0" style={{ color: 'var(--success)' }} /> : <Package aria-hidden className="size-5 shrink-0" style={{ color: 'var(--st-awaiting_parts-fg)' }} />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{x.quantity} × {x.name}</p>
                <p className="text-xs text-muted">
                  {x.status === 'used' ? p.used : p.waiting} · {t.stock.qualities[x.quality]}
                  {x.unit_cost !== null && <> · {formatMoney(x.unit_cost * x.quantity, currency, locale)}</>}
                </p>
              </div>
              {editable && x.status === 'waiting' && (
                <button type="button" disabled={pending || x.stock < x.quantity} onClick={() => run(() => consumeTicketPartAction(locale, ticketId, x.id))} className="btn btn-primary btn-sm">
                  {p.useNow}
                </button>
              )}
              {editable && (
                <button type="button" disabled={pending} onClick={() => run(() => removeTicketPartAction(locale, ticketId, x.id))} aria-label={`${p.remove}: ${x.name}`} className="grid size-11 place-items-center rounded-xl text-muted hover:text-fg">
                  <Trash2 aria-hidden className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {seesCost && cost > 0 && <p className="text-sm font-semibold">{fill(p.cost, { cost: formatMoney(cost, currency, locale) })}</p>}

      {editable && (
        <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <label htmlFor={`part-q-${ticketId}`} className="label">{p.pick}</label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input id={`part-q-${ticketId}`} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder={t.stock.search} className="input ps-11" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">{p.qty}</span>
            <button type="button" aria-label="−" onClick={() => setQty(Math.max(1, qty - 1))} className="grid size-11 place-items-center rounded-xl border" style={{ borderColor: 'var(--border-strong)' }}><Minus aria-hidden className="size-4" /></button>
            <span className="w-8 text-center font-bold tabular-nums" aria-live="polite">{qty}</span>
            <button type="button" aria-label="+" onClick={() => setQty(Math.min(100, qty + 1))} className="grid size-11 place-items-center rounded-xl border" style={{ borderColor: 'var(--border-strong)' }}><Plus aria-hidden className="size-4" /></button>
          </div>
          <ul className="space-y-1.5">
            {found.map((part) => (
              <li key={part.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => addTicketPartAction(locale, ticketId, part.id, qty))}
                  className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2 text-start transition-colors hover:bg-primary-soft"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{part.name}</span>
                    <span className="block truncate text-xs text-muted">{[t.stock.qualities[part.quality], part.compatible].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className={`shrink-0 text-xs font-bold ${part.stock >= qty ? '' : 'text-[var(--danger)]'}`}>
                    {part.stock >= qty ? fill(p.inStock, { n: part.stock }) : p.outOfStock}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {canManageStock && <Link href={`/${locale}/stock`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">{p.manage}</Link>}
        </div>
      )}
      {error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}
