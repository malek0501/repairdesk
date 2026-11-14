import { ChevronLeft, ChevronRight, Phone, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OptOutToggle } from '@/components/optout-toggle';
import { StatusBadge } from '@/components/status-badge';
import { WarrantyBadge } from '@/components/warranty-badge';
import { api, ApiError, type CustomerItem, type Me, type TicketCard } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const c = t.customersPage;

  let customer: CustomerItem;
  try {
    customer = await api<CustomerItem>(`/customers/${id}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const [tickets, me] = await Promise.all([
    api<{ items: TicketCard[] }>(`/tickets?customerId=${id}&limit=50`),
    api<Me>('/auth/me'),
  ]);

  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: me.shop.timezone });
  const initials = customer.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/${locale}/customers`} className="mb-4 inline-flex min-h-11 items-center gap-1 rounded-xl pe-3 text-sm font-semibold text-muted transition-colors hover:text-fg">
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" /> {c.back}
      </Link>

      <section className="glass p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white" style={{ background: 'var(--grad)' }} aria-hidden>{initials}</span>
          <div className="min-w-0">
            <h1 className="font-display truncate text-2xl font-semibold tracking-tight">{customer.name}</h1>
            <p className="text-sm text-muted">{fill(c.since, { date: date.format(new Date(customer.created_at)) })}</p>
          </div>
        </div>
        <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
          <a href={`tel:${customer.phone}`} className="btn btn-ghost btn-sm"><Phone aria-hidden className="size-4" /> <bdi className="tabular-nums">{customer.phone}</bdi></a>
          <Link href={`/${locale}/new?phone=${encodeURIComponent(customer.phone)}&name=${encodeURIComponent(customer.name)}`} className="btn btn-primary btn-sm">
            <Plus aria-hidden className="size-4" strokeWidth={2.6} /> {c.newRepair}
          </Link>
        </div>
        <div className="mt-5 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
          <OptOutToggle customerId={customer.id} optedOut={customer.notify_opt_out} locale={locale} t={t} />
        </div>
      </section>

      <h2 className="font-display mt-8 mb-3 text-lg font-semibold tracking-tight">{c.repairs}</h2>
      {tickets.items.length === 0 ? (
        <p className="glass p-6 text-center text-sm text-muted">{c.noRepairs}</p>
      ) : (
        <ul className="space-y-2.5">
          {tickets.items.map((tk) => (
            <li key={tk.id}>
              <Link href={`/${locale}/tickets/${tk.id}`} className="glass flex items-center gap-3 p-4 transition-transform hover:-translate-y-0.5" style={{ borderRadius: '1.25rem' }}>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm text-muted"><span className="font-bold tabular-nums">#{tk.number}</span> · {date.format(new Date(tk.updated_at))}</p>
                  <p className="font-display truncate font-semibold tracking-tight">{tk.brand} {tk.model}</p>
                  <p className="truncate text-sm text-muted">{tk.problem}</p>
                  <WarrantyBadge tk={tk} t={t} locale={locale} timeZone={me.shop.timezone} />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <StatusBadge status={tk.status} label={t.status[tk.status]} />
                  {tk.estimate_amount !== null && <span className="text-sm font-bold tabular-nums">{formatMoney(tk.estimate_amount, me.shop.currency, locale)}</span>}
                </div>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted rtl:rotate-180" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
