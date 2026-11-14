import { ChevronRight, Search } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OrderStatusBadge } from '@/components/order-status';
import { PageHeader } from '@/components/page-header';
import { api, type Me, type OrderRow, type OrderSummary } from '@/lib/api';
import { formatMoney, formatPhone } from '@/lib/countries';
import { fill, getDict, isLocale } from '@/lib/i18n';
import { getModules } from '@/lib/shop';

export const metadata: Metadata = { title: 'Orders' };

const TABS = { new: 'new', open: 'open', all: '' } as const;

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string; q?: string; cursor?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const o = t.orders;
  const sp = await searchParams;
  const [me, modules] = await Promise.all([api<Me>('/auth/me'), getModules()]);
  if (!modules.orders) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow={me.shop.name} title={o.title} />
        <p className="glass p-6 text-sm text-muted">{o.moduleOff}</p>
      </div>
    );
  }

  const tab = (sp.tab && sp.tab in TABS ? sp.tab : 'new') as keyof typeof TABS;
  const q = (sp.q ?? '').slice(0, 100);
  const query = new URLSearchParams({ limit: '50', ...(TABS[tab] ? { status: TABS[tab] } : {}), ...(q ? { q } : {}), ...(sp.cursor && /^[0-9a-f-]{36}$/i.test(sp.cursor) ? { cursor: sp.cursor } : {}) });
  const [list, summary] = await Promise.all([api<{ items: OrderRow[]; nextCursor: string | null }>(`/orders?${query}`), api<OrderSummary>('/orders/summary')]);
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: me.shop.timezone });
  const counts: Record<string, number> = { new: summary.new, open: summary.new + summary.accepted + summary.shipped };
  const href = (extra: Record<string, string>) => `/${locale}/orders?${new URLSearchParams({ tab, ...(q ? { q } : {}), ...extra })}`;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={me.shop.name} title={o.title} />
      <p className="-mt-3 mb-5 max-w-2xl text-sm text-muted">{o.intro}</p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label={o.title} className="flex flex-wrap gap-1.5">
          {(Object.keys(TABS) as Array<keyof typeof TABS>).map((k) => (
            <Link
              key={k}
              href={`/${locale}/orders?tab=${k}`}
              aria-current={tab === k ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold ${tab === k ? 'bg-primary-soft text-primary' : 'text-muted hover:text-fg'}`}
              style={tab === k ? undefined : { background: 'var(--surface-2)' }}
            >
              {o.tabs[k]}
              {counts[k] > 0 && <span className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: k === 'new' ? 'var(--danger)' : 'var(--primary)' }}>{counts[k]}</span>}
            </Link>
          ))}
        </nav>
        <form method="get" className="relative ms-auto w-full sm:w-72">
          <input type="hidden" name="tab" value={tab} />
          <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input type="search" name="q" defaultValue={q} placeholder={o.search} aria-label={o.search} className="input ps-11" />
        </form>
      </div>

      {list.items.length === 0 ? (
        <div className="glass p-8 text-center">
          <p className="font-semibold">{o.none}</p>
          <p className="mt-1 text-sm text-muted">{o.noneHint}</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {list.items.map((r) => (
            <li key={r.id}>
              <Link href={`/${locale}/orders/${r.id}`} className="glass flex flex-wrap items-center gap-x-4 gap-y-2 p-4 transition-transform hover:-translate-y-0.5" style={{ borderRadius: '1.25rem' }}>
                <span className="w-14 shrink-0 font-bold tabular-nums text-muted">#{r.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.customer_name}</span>
                  <span className="block truncate text-sm text-muted"><bdi dir="ltr">{formatPhone(r.customer_phone)}</bdi> · {r.region}{r.city ? `, ${r.city}` : ''}</span>
                </span>
                <span className="text-sm text-muted">{fill(o.items, { n: r.items })} · {fmt.format(new Date(r.created_at))}</span>
                <span className="w-28 text-end font-bold tabular-nums">{formatMoney(r.total, me.shop.currency, locale)}</span>
                <OrderStatusBadge status={r.status} label={o.status[r.status]} />
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:rotate-180" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {list.nextCursor && (
        <div className="mt-4 text-center">
          <Link href={href({ cursor: list.nextCursor })} className="btn btn-ghost btn-sm">{o.more}</Link>
        </div>
      )}
    </div>
  );
}
