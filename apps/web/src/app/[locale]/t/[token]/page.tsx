import { Ban, CheckCircle2, Search, Store, Wrench } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { QuoteDecision } from '@/components/quote-decision';
import { ReviewForm } from '@/components/review-form';
import { StatusBadge } from '@/components/status-badge';
import { formatMoney } from '@/lib/countries';
import { publicGet, type PublicTicket } from '@/lib/api';
import { fill, getDict, isLocale } from '@/lib/i18n';

// Customer-facing and unauthenticated: never cached, never indexed.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Repair status', robots: { index: false, follow: false } };

const STEP: Record<string, number> = { received: 0, diagnosed: 1, awaiting_approval: 1, awaiting_parts: 2, repairing: 2, ready: 3, picked_up: 3 };

export default async function TrackingPage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  // Tokens are 43 url-safe characters; anything else is rejected before touching the API.
  const ticket = /^[A-Za-z0-9_-]{43}$/.test(token) ? await publicGet<PublicTicket>(`/public/tickets/${token}`) : null;

  const shell = (children: React.ReactNode) => (
    <div className="flex min-h-dvh flex-col px-4 py-5 sm:px-6">
      <div className="mx-auto flex w-full max-w-lg items-center justify-between">
        <div className="flex items-center gap-2.5 font-bold">
          <span className="grid size-9 place-items-center rounded-xl text-white" style={{ background: 'var(--grad)' }}><Wrench aria-hidden className="size-[1.1rem]" /></span>
          <span className="font-display tracking-tight">RepairDesk</span>
        </div>
        <LocaleSwitcher current={locale} compact />
      </div>
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center py-8">{children}</main>
      <p className="text-center text-xs text-muted">{t.track.powered}</p>
    </div>
  );

  if (!ticket) {
    return shell(
      <div className="glass p-9 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl" style={{ background: 'var(--surface-2)' }}><Search aria-hidden className="size-6 text-muted" /></span>
        <h1 className="font-display mt-4 text-xl font-semibold tracking-tight">{t.track.notFound}</h1>
        <p className="mt-2 text-muted">{t.track.notFoundBody}</p>
      </div>,
    );
  }

  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  // The promise is a day (kept until the end of the working day), so no hour is shown for it.
  const dayFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  const step = STEP[ticket.status] ?? 0;
  const done = ticket.status === 'ready' || ticket.status === 'picked_up';
  const cancelled = ticket.status === 'cancelled';

  return shell(
    <>
      <p className="eyebrow mb-2 text-center">{ticket.shop_name}</p>
      {ticket.quote?.status === 'pending' && <QuoteDecision token={token} quote={ticket.quote} locale={locale} t={t} />}
      {ticket.quote && ['accepted', 'declined'].includes(ticket.quote.status) && ticket.quote.decidedAt && Date.now() - new Date(ticket.quote.decidedAt).getTime() < 7 * 86_400_000 && (
        <p role="status" className="glass mb-5 p-4 text-center text-sm font-semibold">
          {fill(ticket.quote.status === 'accepted' ? t.quote.pub.doneAccepted : t.quote.pub.doneDeclined, { price: formatMoney(ticket.quote.amount, ticket.quote.currency, locale) })}
        </p>
      )}
      <div className="glass overflow-hidden">
        <div className="p-6 text-center sm:p-8" style={{ background: `color-mix(in srgb, var(--st-${ticket.status}-bg) 70%, transparent)` }}>
          <span className="mx-auto mb-4 grid size-16 place-items-center rounded-3xl" style={{ background: 'var(--surface)', color: `var(--st-${ticket.status}-fg)`, boxShadow: 'var(--sh-md)' }}>
            {cancelled ? <Ban aria-hidden className="size-8" /> : done ? <CheckCircle2 aria-hidden className="size-8" /> : <Wrench aria-hidden className="size-8" />}
          </span>
          <StatusBadge status={ticket.status} label={t.status[ticket.status]} className="!px-4 !py-1.5 !text-sm" />
          <h1 className="font-display mt-4 text-2xl leading-tight font-semibold tracking-tight text-balance">{ticket.brand} {ticket.model}</h1>
          <p className="mt-1 text-sm font-semibold text-muted">{fill(t.track.repairNo, { n: ticket.number })}</p>
        </div>

        <div className="p-6 sm:p-8">
          <p className="text-center text-base leading-relaxed text-balance">{t.track.desc[ticket.status]}</p>

          {!cancelled && (
            <ol className="mt-7 grid grid-cols-4 gap-1.5" aria-label={t.track.title}>
              {t.track.steps.map((label, i) => (
                <li key={label} className="text-center" aria-current={i === step ? 'step' : undefined}>
                  <span className="mb-2 block h-1.5 rounded-full" style={{ background: i <= step ? (done ? 'linear-gradient(90deg,#34d399,#10b981)' : 'var(--grad)') : 'var(--surface-2)' }} />
                  <span className={`text-[0.7rem] leading-tight font-semibold ${i <= step ? '' : 'text-muted'}`}>{label}</span>
                </li>
              ))}
            </ol>
          )}

          <dl className="mt-7 space-y-1.5 text-center text-sm text-muted">
            {ticket.promised_at && !done && !cancelled && <div><dd className="font-semibold text-fg">{fill(t.track.readyBy, { date: dayFmt.format(new Date(ticket.promised_at)) })}</dd></div>}
            {ticket.warranty_until && new Date(ticket.warranty_until).getTime() > Date.now() && (
              <div><dd className="font-semibold" style={{ color: 'var(--success)' }}>{fill(t.track.warrantyUntil, { date: dayFmt.format(new Date(ticket.warranty_until)) })}</dd></div>
            )}
            <div><dd>{fill(t.track.updated, { date: fmt.format(new Date(ticket.updated_at)) })}</dd></div>
          </dl>
        </div>
      </div>
      {ticket.can_review && <ReviewForm token={token} locale={locale} t={t} />}
      {ticket.shop_slug && (
        <Link href={`/${locale}/s/${ticket.shop_slug}`} className="btn btn-ghost mt-5 w-full">
          <Store aria-hidden className="size-4" /> {t.track.shopPage}
        </Link>
      )}
    </>,
  );
}
