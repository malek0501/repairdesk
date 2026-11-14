import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { StockView } from '@/components/stock-view';
import { api, type Me, type Part, type ShopProfile } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';
import { getModules } from '@/lib/shop';

export const metadata: Metadata = { title: 'Stock' };

export default async function StockPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const [me, modules] = await Promise.all([api<Me>('/auth/me'), getModules()]);

  if (!modules.stock) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow={me.shop.name} title={t.stock.title} />
        <p className="glass p-6 text-sm text-muted">{t.stock.moduleOff}</p>
      </div>
    );
  }
  const [parts, slug] = await Promise.all([
    api<Part[]>('/parts'),
    // The page address, only to preview product photos (a failure just hides the preview).
    modules.orders ? api<ShopProfile>('/shop/profile').then((p) => p.slug).catch(() => null) : null,
  ]);
  const canManage = me.user.role === 'owner' || me.user.role === 'manager';

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={me.shop.name} title={t.stock.title} />
      <p className="-mt-2 mb-5 text-sm text-muted">{t.stock.intro}</p>
      <StockView parts={parts} locale={locale} t={t} currency={me.shop.currency} shopName={me.shop.name} canManage={canManage} selling={modules.orders} slug={slug} />
    </div>
  );
}
