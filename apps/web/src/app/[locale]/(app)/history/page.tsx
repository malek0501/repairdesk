import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { HistoryView } from '@/components/history-view';
import { PageHeader } from '@/components/page-header';
import { api, type HistoryPage, type Me } from '@/lib/api';
import { filtersFrom, historyQuery } from '@/lib/history';
import { getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'History' };

export default async function HistoryPageRoute({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const filters = filtersFrom(await searchParams);
  const t = getDict(locale);
  const [me, first] = await Promise.all([api<Me>('/auth/me'), api<HistoryPage>(`/tickets?${historyQuery(filters)}`)]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow={me.shop.name} title={t.history.title} />
      <p className="-mt-3 mb-5 max-w-2xl text-muted">{t.history.intro}</p>
      {/* Keyed by the filters: a new search starts from a clean list */}
      <HistoryView key={JSON.stringify(filters)} first={first} filters={filters} locale={locale} t={t} currency={me.shop.currency} timeZone={me.shop.timezone} />
    </div>
  );
}
