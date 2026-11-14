import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TN_GOVERNORATES } from '@repairdesk/shared';
import { CheckoutForm } from '@/components/checkout-form';
import { ShopFrame } from '@/components/shop-site';
import { publicGet, type PublicShop } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';
import { ACCENTS } from '@/lib/site-look';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Commande', robots: { index: false, follow: false } };

/** The order form of a shop, in its own style (cash on delivery). */
export default async function CheckoutPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isLocale(locale) || !/^[a-z0-9-]{3,40}$/i.test(slug)) notFound();
  const shop = await publicGet<PublicShop>(`/public/shops/${slug.toLowerCase()}`);
  if (!shop || !shop.orders) notFound();
  const t = getDict(locale).shopOrder;
  const template = shop.profile.template ?? 'atelier';
  const dark = template !== 'lumiere';
  const settings = { deliveryFee: 7000, freeDeliveryFrom: null as number | null, ...shop.orderSettings };

  return (
    <ShopFrame name={shop.name} slug={shop.slug} locale={locale} template={template} accent={shop.profile.accent}>
      <h1 className="font-display mt-4 mb-6 text-3xl font-semibold tracking-tight sm:text-4xl">{t.checkoutTitle}</h1>
      <CheckoutForm
        slug={shop.slug}
        locale={locale}
        products={shop.products}
        currency={shop.currency.trim()}
        deliveryFee={settings.deliveryFee}
        freeFrom={settings.freeDeliveryFrom}
        governorates={shop.country?.trim() === 'TN' ? TN_GOVERNORATES : null}
        dark={dark}
        accent={ACCENTS[shop.profile.accent ?? 'amber'] ?? ACCENTS.amber}
        t={t}
      />
    </ShopFrame>
  );
}
