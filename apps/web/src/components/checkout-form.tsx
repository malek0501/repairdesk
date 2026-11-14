'use client';

import { AlertCircle, Minus, Package, Plus, Trash2, Truck } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { placeOrderAction, type OrderActionState } from '@/app/actions/orders';
import type { PublicProduct } from '@/lib/api';
import { onCartChange, readCart, sellables, writeCart, type Cart } from '@/lib/cart';
import { formatMoney } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/**
 * The order form, in the shop's style. The cart lives in this browser; the totals shown here are only a preview:
 * the server recomputes them from the catalog. Cash on delivery.
 */
export function CheckoutForm({ slug, locale, products, currency, deliveryFee, freeFrom, governorates, dark, accent, t }: {
  slug: string;
  locale: Locale;
  products: PublicProduct[];
  currency: string;
  deliveryFee: number;
  freeFrom: number | null;
  /** The list to choose from (Tunisia), or null for a free text region. */
  governorates: readonly string[] | null;
  dark: boolean;
  accent: { bg: string; ink: string; strong: string };
  t: Dict['shopOrder'];
}) {
  const [cart, setCart] = useState<Cart>({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setCart(readCart(slug));
    setReady(true);
    return onCartChange(slug, () => setCart(readCart(slug)));
  }, [slug]);

  const byId = useMemo(() => sellables(products), [products]);
  const lines = Object.entries(cart).flatMap(([id, quantity]) => (byId.has(id) ? [{ product: byId.get(id)!, quantity }] : []));
  const subtotal = lines.reduce((n, l) => n + l.product.price * l.quantity, 0);
  const fee = freeFrom !== null && subtotal >= freeFrom ? 0 : deliveryFee;
  const money = (m: number) => formatMoney(m, currency, locale);
  const setQty = (id: string, q: number) => {
    const next = { ...readCart(slug) };
    if (q <= 0) delete next[id];
    else next[id] = Math.min(20, q);
    writeCart(slug, next);
  };

  // The action reads the cart at the moment of sending (it may have changed since the page was drawn).
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const [state, action] = useActionState(
    (prev: OrderActionState, form: FormData) => placeOrderAction(locale, slug, linesRef.current.map((l) => ({ productId: l.product.id, quantity: l.quantity })), prev, form),
    {} as OrderActionState,
  );

  const panel = dark ? 'rounded-3xl bg-white/[0.07] p-5 ring-1 ring-white/15 sm:p-7' : 'glass-solid p-5 sm:p-7';
  const muted = dark ? 'text-white/65' : 'text-muted';
  const label = `label ${dark ? '!text-white/85' : ''}`;

  if (ready && lines.length === 0) {
    return (
      <div className={`${panel} text-center`}>
        <Package aria-hidden className="mx-auto size-10" style={{ color: dark ? accent.bg : accent.strong }} />
        <p className="mt-3 text-lg font-semibold">{t.empty}</p>
        <Link href={`/${locale}/s/${slug}#boutique`} className="btn mt-5 font-bold" style={{ background: accent.bg, color: accent.ink }}>{t.backToShop}</Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-5">
      <section className={panel} aria-label={t.checkoutTitle}>
        <ul className="space-y-3">
          {lines.map(({ product: p, quantity }) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                {p.color && (
                  <span className={`flex items-center gap-1.5 text-sm ${muted}`}>
                    <span aria-hidden className="size-3.5 rounded-full ring-1 ring-current/25" style={{ background: p.swatch ?? 'transparent' }} />
                    {t.color} : {p.color}
                  </span>
                )}
                <span className={`block text-sm tabular-nums ${muted}`}>{money(p.price)}</span>
              </span>
              <span className="flex items-center gap-1" role="group" aria-label={`${t.qty}: ${p.name}`}>
                <button type="button" onClick={() => setQty(p.id, quantity - 1)} aria-label="−" className="grid size-11 place-items-center rounded-xl ring-1 ring-current/20"><Minus aria-hidden className="size-4" /></button>
                <span className="w-8 text-center font-bold tabular-nums" aria-live="polite">{quantity}</span>
                <button type="button" onClick={() => setQty(p.id, quantity + 1)} aria-label="+" className="grid size-11 place-items-center rounded-xl ring-1 ring-current/20"><Plus aria-hidden className="size-4" /></button>
              </span>
              <span className="w-28 text-end font-semibold tabular-nums">{money(p.price * quantity)}</span>
              <button type="button" onClick={() => setQty(p.id, 0)} aria-label={`${t.remove}: ${p.name}`} className={`grid size-11 place-items-center rounded-xl ${muted}`}><Trash2 aria-hidden className="size-4" /></button>
            </li>
          ))}
        </ul>
        <dl className={`mt-5 space-y-1.5 border-t pt-4 text-sm ${dark ? 'border-white/15' : ''}`} style={dark ? undefined : { borderColor: 'var(--border)' }}>
          <div className="flex justify-between"><dt className={muted}>{t.subtotal}</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
          <div className="flex justify-between"><dt className={muted}>{t.delivery}</dt><dd className="tabular-nums">{fee === 0 ? t.free : money(fee)}</dd></div>
          <div className="flex justify-between text-lg font-bold"><dt>{t.total}</dt><dd className="tabular-nums" style={{ color: dark ? accent.bg : accent.strong }}>{money(subtotal + fee)}</dd></div>
        </dl>
        <p className={`mt-3 flex items-start gap-2 text-sm ${muted}`}><Truck aria-hidden className="mt-0.5 size-4 shrink-0" /> {t.cod}</p>
      </section>

      <section className={`${panel} space-y-4`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="co-name" className={label}>{t.name}</label>
            <input id="co-name" name="name" required minLength={2} maxLength={120} autoComplete="name" className="input" />
          </div>
          <div>
            <label htmlFor="co-phone" className={label}>{t.phone}</label>
            <input id="co-phone" name="phone" required type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="20 123 456" className="input" />
          </div>
          <div>
            <label htmlFor="co-region" className={label}>{governorates ? t.region : t.regionOther}</label>
            {governorates ? (
              <select id="co-region" name="region" required defaultValue="" className="input">
                <option value="" disabled>{t.choose}</option>
                {governorates.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            ) : (
              <input id="co-region" name="region" required minLength={2} maxLength={60} className="input" />
            )}
          </div>
          <div>
            <label htmlFor="co-city" className={label}>{t.city}</label>
            <input id="co-city" name="city" maxLength={80} autoComplete="address-level2" className="input" />
          </div>
        </div>
        <div>
          <label htmlFor="co-address" className={label}>{t.address}</label>
          <textarea id="co-address" name="address" required minLength={5} maxLength={300} rows={2} autoComplete="street-address" className="input" />
        </div>
        <div>
          <label htmlFor="co-note" className={label}>{t.note}</label>
          <textarea id="co-note" name="note" maxLength={300} rows={2} placeholder={t.notePlaceholder} className="input" />
        </div>
        {/* Trap for robots: invisible to people (and to screen readers), so only bots fill it in */}
        <div aria-hidden className="absolute -start-[9999px] h-0 overflow-hidden">
          <label htmlFor="co-website">Website</label>
          <input id="co-website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
        {state.error && (
          <p role="alert" className="flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: 'color-mix(in srgb, var(--danger) 14%, transparent)', color: dark ? '#fecaca' : 'var(--danger)' }}>
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {state.error}
          </p>
        )}
        <SubmitButton className="font-bold" style={{ background: accent.bg, color: accent.ink }}>{t.place}</SubmitButton>
      </section>
    </form>
  );
}
