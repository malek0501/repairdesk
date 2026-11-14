'use client';

import { Check, Package, Plus, ShoppingBag } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { PublicProduct } from '@/lib/api';
import { cartCount, onCartChange, readCart, writeCart, type Cart } from '@/lib/cart';
import { formatMoney } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { Reveal } from './landing/reveal';

const INK = '#070b24';

/**
 * The shop's products on its page, in the shop's style: light cards (atelier), framed light cards (lumière) or a dark
 * storefront (vitrine), with the shop's accent colour. "Add" fills a cart kept in this browser; the floating button
 * leads to the order form.
 */
export function ShopProducts({ products, slug, locale, currency, dark, framed, accent, freeFrom, t }: {
  products: PublicProduct[];
  slug: string;
  locale: Locale;
  currency: string;
  dark: boolean;
  framed: boolean;
  accent: { bg: string; ink: string; strong: string };
  freeFrom: number | null;
  t: Dict['shopOrder'];
}) {
  const [cart, setCart] = useState<Cart>({});
  useEffect(() => {
    setCart(readCart(slug));
    return onCartChange(slug, () => setCart(readCart(slug)));
  }, [slug]);
  const add = (id: string) => writeCart(slug, { ...readCart(slug), [id]: Math.min(20, (readCart(slug)[id] ?? 0) + 1) });
  const count = cartCount(cart);
  const money = (m: number) => formatMoney(m, currency, locale);

  const card = dark ? 'bg-white/[0.06] ring-1 ring-white/12' : framed ? 'glass-solid p-2' : 'glass-solid';
  return (
    <section id="boutique" className={`scroll-mt-8 ${dark ? 'mt-20 text-white' : ''}`} style={dark ? { background: INK } : undefined}>
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal className="max-w-2xl">
          <p className={dark ? 'text-xs font-bold tracking-[0.16em] uppercase' : 'eyebrow'} style={{ color: dark ? accent.bg : accent.strong }}>{t.eyebrow}</p>
          <h2 className="font-display mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-[2.7rem]">{t.title}</h2>
          {freeFrom !== null && <p className={`mt-3 ${dark ? 'text-white/70' : 'text-muted'}`}>{fill(t.freeFrom, { amount: money(freeFrom) })}</p>}
        </Reveal>
        <ul className="mt-12 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
          {products.map((p, i) => {
            const inCart = (cart[p.id] ?? 0) > 0;
            return (
              <Reveal as="li" key={p.id} delay={(i % 4) * 0.05} className={`flex flex-col overflow-hidden rounded-3xl ${card}`}>
                <div className={`relative aspect-square overflow-hidden ${framed ? 'rounded-2xl' : ''}`} style={{ background: dark ? 'rgb(255 255 255 / 0.05)' : `color-mix(in srgb, ${accent.bg} 14%, var(--surface))` }}>
                  {p.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/${locale}/s/${slug}/p/${p.id}/photo?v=${p.photo}`} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                  ) : (
                    <span className="grid size-full place-items-center" aria-hidden><Package className="size-10" style={{ color: dark ? accent.bg : accent.strong }} /></span>
                  )}
                  {!p.inStock && <span className="absolute start-2 top-2 rounded-full bg-black/70 px-2.5 py-1 text-xs font-bold text-white">{t.outOfStock}</span>}
                </div>
                <div className={`flex flex-1 flex-col ${framed ? 'p-3' : 'p-4 sm:p-5'}`}>
                  <h3 className="font-display font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-lg">{p.name}</h3>
                  {p.description && <p className={`mt-1 line-clamp-2 text-sm ${dark ? 'text-white/65' : 'text-muted'}`}>{p.description}</p>}
                  <p className="font-display mt-2 text-xl font-semibold tabular-nums" style={{ color: dark ? accent.bg : accent.strong }}>{money(p.price)}</p>
                  <button
                    type="button"
                    disabled={!p.inStock}
                    onClick={() => add(p.id)}
                    className="btn btn-sm mt-3 w-full font-bold disabled:opacity-40"
                    style={inCart ? { background: 'transparent', color: dark ? '#fff' : accent.strong, boxShadow: `inset 0 0 0 2px ${dark ? accent.bg : accent.strong}` } : { background: accent.bg, color: accent.ink }}
                  >
                    {inCart ? <Check aria-hidden className="size-4" /> : <Plus aria-hidden className="size-4" />}
                    {inCart ? `${t.added} · ${cart[p.id]}` : t.add}
                  </button>
                </div>
              </Reveal>
            );
          })}
        </ul>
      </div>

      {/* The way to the order form, always at hand once something is in the cart (above the phone action bar) */}
      <AnimatePresence>
        {count > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            className="fixed inset-x-3 bottom-[5.5rem] z-40 flex justify-center sm:inset-x-auto sm:end-6 sm:bottom-6"
          >
            <Link href={`/${locale}/s/${slug}/commande`} className="btn min-h-12 px-6 font-bold shadow-2xl" style={{ background: accent.bg, color: accent.ink }}>
              <ShoppingBag aria-hidden className="size-5" /> {fill(t.viewCart, { n: count })}
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
