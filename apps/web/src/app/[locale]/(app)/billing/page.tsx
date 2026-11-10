import { CircleCheck, CreditCard, FileText, TriangleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { api, ApiError, type BillingOverview } from '@/lib/api';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Subscription' };

export default async function BillingPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ blocked?: string }> }) {
  const { locale } = await params;
  const { blocked } = await searchParams;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const b = t.billing;

  let overview: BillingOverview | null = null;
  try {
    overview = await api<BillingOverview>('/billing');
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 403)) throw err;
  }
  if (!overview) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={b.title} />
        <p className="glass p-6 text-muted">{b.ownerOnly}</p>
      </div>
    );
  }

  const { subscription: sub, invoices, plans } = overview;
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
  const money = (millimes: number) => `${new Intl.NumberFormat(locale === 'ar' ? 'ar-TN-u-nu-latn' : locale, { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(millimes / 1000)} TND`;
  const bad = sub.readOnly;
  const warn = sub.state === 'past_due' || (sub.state === 'trial' && sub.daysLeft <= 7);
  const tone = bad ? 'var(--danger)' : warn ? '#b45309' : 'var(--success)';
  const contact = process.env.BILLING_CONTACT || 'RepairDesk';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={b.title} eyebrow={b.subtitle} />

      {blocked && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl p-4 text-sm font-semibold" style={{ background: 'rgb(200 30 60 / 0.1)', color: 'var(--danger)' }}>
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" /> {b.blocked}
        </p>
      )}

      <section className="glass p-5 sm:p-7">
        <p className="eyebrow mb-2">{b.status}</p>
        <p className="font-display flex items-center gap-2 text-2xl font-semibold" style={{ color: tone }}>
          {bad || warn ? <TriangleAlert aria-hidden className="size-6" /> : <CircleCheck aria-hidden className="size-6" />}
          {b.states[sub.state]}
        </p>
        <p className="mt-2 text-muted">
          {sub.state === 'trial' && fill(b.trialUntil, { date: date(sub.periodEnd) })}
          {sub.state === 'active' && fill(b.paidUntil, { date: date(sub.periodEnd) })}
          {sub.state === 'past_due' && sub.graceEnds && fill(b.graceUntil, { date: date(sub.graceEnds) })}
          {(sub.state === 'trial' || sub.state === 'active') && ` · ${fill(b.daysLeft, { n: Math.max(sub.daysLeft, 0) })}`}
        </p>
        {sub.state !== 'active' && (
          <p className="mt-4 text-sm">
            {fill(b.howToPay, { contact })}
          </p>
        )}
      </section>

      <section className="glass p-5 sm:p-7">
        <h2 className="font-display mb-4 flex items-center gap-2 text-lg font-semibold"><CreditCard aria-hidden className="size-5 text-muted" /> {b.plans}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <li key={p.code} className="rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
              <p className="font-bold">{p.name}</p>
              <p className="text-sm text-muted">{fill(b.per, { price: money(p.price_millimes), months: p.months })}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="glass p-5 sm:p-7">
        <h2 className="font-display mb-4 flex items-center gap-2 text-lg font-semibold"><FileText aria-hidden className="size-5 text-muted" /> {b.history}</h2>
        {invoices.length === 0 ? (
          <p className="text-sm text-muted">{b.noInvoices}</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="min-w-0">
                  <p className="font-semibold" dir="ltr">{i.number}</p>
                  <p className="text-sm text-muted">{date(i.paid_at)} · {date(i.period_start)} → {date(i.period_end)}</p>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-bold" dir="ltr">{money(i.amount_millimes)}</span>
                  <a href={`/${locale}/billing/invoices/${i.id}`} target="_blank" rel="noopener" className="btn btn-ghost min-h-10 px-3 text-sm">{b.download}</a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
