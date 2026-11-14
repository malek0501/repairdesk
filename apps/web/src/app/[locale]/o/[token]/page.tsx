import { CheckCircle2, MessageCircle, PackageX, Truck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ClearCart } from '@/components/clear-cart';
import { framePanel, ShopFrame } from '@/components/shop-site';
import { publicGet, type PublicOrder } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { fill, getDict, isLocale } from '@/lib/i18n';
import { ACCENTS } from '@/lib/site-look';

// The buyer's own order page (its link is their receipt): never cached, never indexed.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Commande', robots: { index: false, follow: false } };

const STEP: Record<string, number> = { new: 0, accepted: 1, shipped: 2, delivered: 3 };

export default async function OrderPage({ params, searchParams }: { params: Promise<{ locale: string; token: string }>; searchParams: Promise<{ new?: string }> }) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const order = /^[A-Za-z0-9_-]{43}$/.test(token) ? await publicGet<PublicOrder>(`/public/orders/${token}`) : null;
  if (!order) notFound();
  const justPlaced = (await searchParams).new === '1';
  const t = getDict(locale).shopOrder;
  const dark = (order.template ?? 'atelier') !== 'lumiere';
  const a = ACCENTS[order.accent ?? 'amber'] ?? ACCENTS.amber;
  const money = (m: number) => formatMoney(m, order.currency.trim(), locale);
  const step = STEP[order.status];
  const ended = step === undefined; // rejected, cancelled, returned
  const muted = dark ? 'text-white/65' : 'text-muted';
  const wa = order.whatsapp && /^\+\d{7,15}$/.test(order.whatsapp) ? `https://wa.me/${order.whatsapp.slice(1)}?text=${encodeURIComponent(fill(t.statusTitle, { n: order.number }))}` : null;

  return (
    <ShopFrame name={order.shopName} slug={order.shopSlug} locale={locale} template={order.template} accent={order.accent}>
      {justPlaced && order.shopSlug && <ClearCart slug={order.shopSlug} />}
      {justPlaced && (
        <div role="status" className="mt-4 mb-5 flex items-start gap-3 rounded-3xl p-5" style={{ background: a.bg, color: a.ink }}>
          <CheckCircle2 aria-hidden className="mt-0.5 size-6 shrink-0" />
          <div>
            <p className="font-display text-xl font-semibold">{fill(t.thanks, { n: order.number })}</p>
            <p className="mt-1 opacity-85">{t.thanksHint}</p>
          </div>
        </div>
      )}

      <section className={framePanel(dark)}>
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{fill(t.statusTitle, { n: order.number })}</h1>
        <p className={`mt-1 text-sm ${muted}`}>{fill(t.placedOn, { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(order.createdAt)) })}</p>
        <p className="mt-4 flex items-center gap-2 text-lg font-semibold">
          {ended ? <PackageX aria-hidden className="size-5" /> : <Truck aria-hidden className="size-5" style={{ color: a.bg }} />}
          {t.statuses[order.status]}
        </p>
        {!ended && (
          <ol className="mt-5 grid grid-cols-4 gap-1.5" aria-label={fill(t.statusTitle, { n: order.number })}>
            {t.steps.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined}>
                <span className="mb-2 block h-1.5 rounded-full" style={{ background: i <= step ? a.bg : dark ? 'rgb(255 255 255 / 0.15)' : 'var(--surface-2)' }} />
                <span className={`text-xs font-semibold ${i <= step ? '' : muted}`}>{label}</span>
              </li>
            ))}
          </ol>
        )}
        {order.carrier && <p className={`mt-4 text-sm ${muted}`}>{fill(t.carrier, { c: order.carrier })}{order.tracking && <> · <bdi dir="ltr">{fill(t.tracking, { t: order.tracking })}</bdi></>}</p>}
      </section>

      <section className={`${framePanel(dark)} mt-5`}>
        <ul className="space-y-2">
          {order.items.map((i) => (
            <li key={i.name + (i.variant ?? '')} className="flex justify-between gap-3">
              <span className="[overflow-wrap:anywhere]">{i.quantity} × {i.name}{i.variant ? ` — ${i.variant}` : ''}</span>
              <span className="shrink-0 tabular-nums">{money(i.unitPrice * i.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className={`mt-4 space-y-1.5 border-t pt-4 text-sm ${dark ? 'border-white/15' : ''}`} style={dark ? undefined : { borderColor: 'var(--border)' }}>
          <div className="flex justify-between"><dt className={muted}>{t.subtotal}</dt><dd className="tabular-nums">{money(order.subtotal)}</dd></div>
          <div className="flex justify-between"><dt className={muted}>{t.delivery}</dt><dd className="tabular-nums">{order.deliveryFee === 0 ? t.free : money(order.deliveryFee)}</dd></div>
          <div className="flex justify-between text-lg font-bold"><dt>{t.total}</dt><dd className="tabular-nums" style={{ color: dark ? a.bg : a.strong }}>{money(order.total)}</dd></div>
        </dl>
        <p className={`mt-3 text-sm ${muted}`}>{t.cod}</p>
      </section>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn font-bold" style={{ background: a.bg, color: a.ink }}><MessageCircle aria-hidden className="size-5" /> {t.contact}</a>}
        {order.shopSlug && <Link href={`/${locale}/s/${order.shopSlug}`} className={dark ? 'btn bg-white/10 text-white ring-1 ring-white/25 hover:bg-white/20' : 'btn btn-ghost'}>{t.backToShop}</Link>}
      </div>
    </ShopFrame>
  );
}
