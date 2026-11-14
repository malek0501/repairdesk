import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ShopSite } from '@/components/shop-site';
import { publicGet, type PublicShop } from '@/lib/api';
import { fromMinorUnits } from '@/lib/countries';
import { getDict, isLocale } from '@/lib/i18n';

// Public, no login. Shown only while the shop has its page switched on (the API returns 404 otherwise).
export const dynamic = 'force-dynamic';

async function load(slug: string) {
  return /^[a-z0-9-]{3,40}$/i.test(slug) ? publicGet<PublicShop>(`/public/shops/${slug.toLowerCase()}`) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  const shop = isLocale(locale) ? await load(slug) : null;
  if (!shop || !isLocale(locale)) return { title: 'RepairDesk', robots: { index: false } };
  const s = getDict(locale).shopPage;
  const description = (shop.profile.about || s.heroSub).slice(0, 160);
  return {
    title: { absolute: `${shop.name} · ${s.eyebrow}` },
    description,
    openGraph: { title: shop.name, description, type: 'website', images: [{ url: '/photos/bench-lamp.jpg' }] },
    alternates: { languages: { fr: `/fr/s/${shop.slug}`, ar: `/ar/s/${shop.slug}`, en: `/en/s/${shop.slug}` } },
  };
}

export default async function ShopPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const shop = await load(slug);
  if (!shop) notFound();

  // What search engines read about the shop (a local business with its offers and rating). Only what the page shows.
  const p = shop.profile;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    additionalType: 'https://schema.org/ElectronicsStore',
    name: shop.name,
    ...(p.about ? { description: p.about } : {}),
    ...(p.address ? { address: p.address } : {}),
    ...(p.whatsapp ? { telephone: p.whatsapp } : {}),
    ...(p.hours ? { openingHours: p.hours } : {}),
    ...(p.mapsUrl ? { hasMap: p.mapsUrl } : {}),
    ...(shop.rating !== null && shop.reviewsCount > 0 ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(shop.rating), reviewCount: shop.reviewsCount } } : {}),
    ...(p.prices?.length
      ? { makesOffer: p.prices.map((x) => ({ '@type': 'Offer', name: x.label, priceCurrency: shop.currency.trim(), price: fromMinorUnits(x.price, shop.currency.trim()) })) }
      : {}),
  };

  return (
    <>
      {/* JSON is escaped so a "</script>" inside a shop's text can never break out */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <ShopSite shop={shop} locale={locale} />
    </>
  );
}
