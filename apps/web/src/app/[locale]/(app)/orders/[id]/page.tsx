import { AlertTriangle, ChevronLeft, Clock, ExternalLink, MapPin, MessageCircle, Package, Phone, User } from 'lucide-react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OrderActions } from '@/components/order-actions';
import { OrderStatusBadge } from '@/components/order-status';
import { api, ApiError, type Me, type OrderDetail } from '@/lib/api';
import { formatMoney, formatPhone } from '@/lib/countries';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Order' };

function Card({ title, Icon, children, className = '' }: { title?: string; Icon?: typeof User; children: React.ReactNode; className?: string }) {
  return (
    <section className={`glass p-5 sm:p-6 ${className}`}>
      {title && (
        <h2 className="font-display mb-4 flex items-center gap-2.5 text-base font-semibold tracking-tight">
          {Icon && <span className="grid size-8 place-items-center rounded-xl bg-primary-soft text-primary"><Icon aria-hidden className="size-4" /></span>}
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

export default async function OrderPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const o = t.orders;
  let order: OrderDetail;
  try {
    order = await api<OrderDetail>(`/orders/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const me = await api<Me>('/auth/me');
  const money = (m: number) => formatMoney(m, me.shop.currency, locale);
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: me.shop.timezone });
  const canAct = ['owner', 'manager', 'cashier'].includes(me.user.role); // payments:write

  // Ready-to-send messages for the customer, from the shop's own WhatsApp (nothing is sent by us).
  const h = await headers();
  const link = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host') ?? ''}/${locale}/o/${order.public_token}`;
  const vars = {
    name: order.customer_name.split(/\s+/)[0],
    shop: me.shop.name,
    n: order.number,
    total: money(order.total),
    link,
    carrier: order.carrier || '…',
    tracking: order.tracking ? fill(o.trackingPart, { t: order.tracking }) : '',
  };
  const wa = (text: string) => `https://wa.me/${order.customer_phone.replace(/^\+/, '')}?text=${encodeURIComponent(text)}`;
  const messages = [
    { label: o.waConfirm, text: fill(o.msgConfirm, vars), when: ['accepted', 'shipped'] },
    { label: o.waShipped, text: fill(o.msgShipped, vars), when: ['shipped'] },
    { label: o.waDelivered, text: fill(o.msgDelivered, vars), when: ['delivered'] },
  ];
  const past = order.history;
  const risky = past.returned + past.rejected > 0;

  return (
    <div className="mx-auto max-w-5xl">
      <Link href={`/${locale}/orders`} className="mb-4 inline-flex min-h-11 items-center gap-1 rounded-xl pe-3 text-sm font-semibold text-muted transition-colors hover:text-fg">
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" /> {o.back}
      </Link>
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums" style={{ background: 'var(--surface-2)' }}>#{order.number}</span>
              <OrderStatusBadge status={order.status} label={o.status[order.status]} />
              <span className="text-sm text-muted">{fmt.format(new Date(order.created_at))}</span>
            </div>
            <p className="font-display mt-4 text-3xl font-semibold tabular-nums">{money(order.total)}</p>
            <p className="text-sm text-muted">{o.cod}</p>
            {order.carrier && <p className="mt-2 text-sm"><b>{order.carrier}</b>{order.tracking && <> · <bdi dir="ltr">{order.tracking}</bdi></>}</p>}
            <div className="mt-5 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
              <OrderActions orderId={order.id} status={order.status} locale={locale} t={t} editable={canAct} />
            </div>
          </Card>

          <Card title={o.content} Icon={Package}>
            <ul className="space-y-2.5">
              {order.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0">
                    <b>{i.quantity} ×</b> {i.name}{i.variant_label && <> — <b>{i.variant_label}</b></>}
                    {order.status === 'new' && <span className={`ms-2 text-xs font-semibold ${i.stock < i.quantity ? 'text-[var(--danger)]' : 'text-muted'}`}>{fill(o.stockLeft, { n: i.stock })}</span>}
                  </span>
                  <span className="tabular-nums">{money(i.unit_price * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1 border-t pt-4 text-sm" style={{ borderColor: 'var(--border)' }}>
              <div className="flex justify-between"><dt className="text-muted">{o.subtotal}</dt><dd className="tabular-nums">{money(order.subtotal)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{o.delivery}</dt><dd className="tabular-nums">{order.delivery_fee === 0 ? o.free : money(order.delivery_fee)}</dd></div>
              <div className="flex justify-between text-base font-bold"><dt>{o.total}</dt><dd className="tabular-nums">{money(order.total)}</dd></div>
            </dl>
          </Card>

          <Card title={o.historyTitle} Icon={Clock}>
            <ol className="space-y-2.5 text-sm">
              {order.events.map((e) => (
                <li key={e.id} className="flex flex-wrap justify-between gap-2">
                  <span>
                    {e.type === 'created' ? o.evCreated : o.status[e.to_status ?? ''] ?? e.type}
                    {e.note && <span className="text-muted"> · {e.note}</span>}
                    {e.actor_name && <span className="text-muted"> · {e.actor_name}</span>}
                  </span>
                  <time className="text-muted" dateTime={e.created_at}>{fmt.format(new Date(e.created_at))}</time>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title={o.customer} Icon={User}>
            <p className="font-display text-lg font-semibold">{order.customer_name}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={`tel:${order.customer_phone}`} className="btn btn-ghost btn-sm"><Phone aria-hidden className="size-4" /> <bdi dir="ltr">{formatPhone(order.customer_phone)}</bdi></a>
              <a href={wa('')} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm"><MessageCircle aria-hidden className="size-4" /> {o.whatsapp}</a>
            </div>
            <p className={`mt-4 text-sm ${risky ? 'font-semibold' : 'text-muted'}`} style={risky ? { color: 'var(--danger)' } : undefined}>
              {risky && <AlertTriangle aria-hidden className="me-1 inline size-4" />}
              {past.total === 0 ? o.firstOrder : risky ? o.risky : fill(o.past, past)}
            </p>
            {past.total > 0 && risky && <p className="mt-1 text-xs text-muted">{fill(o.past, past)}</p>}
          </Card>

          <Card title={o.address} Icon={MapPin}>
            <p className="font-semibold">{order.region}{order.city ? ` · ${order.city}` : ''}</p>
            <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{order.address}</p>
            {order.note && (
              <>
                <p className="eyebrow mt-4">{o.note}</p>
                <p className="mt-1 text-sm [overflow-wrap:anywhere]">{order.note}</p>
              </>
            )}
          </Card>

          {canAct && messages.some((m) => m.when.includes(order.status)) && (
            <Card title={o.waTitle} Icon={MessageCircle}>
              <ul className="space-y-3">
                {messages.filter((m) => m.when.includes(order.status)).map((m) => (
                  <li key={m.label} className="rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{m.label}</p>
                      <a href={wa(m.text)} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm"><ExternalLink aria-hidden className="size-4" /> WhatsApp</a>
                    </div>
                    <p className="mt-2 text-sm text-muted [overflow-wrap:anywhere]">{m.text}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
