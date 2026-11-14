import { CheckCircle2, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BoardView } from '@/components/board-view';
import { PageHeader } from '@/components/page-header';
import { api, type Board, type Me } from '@/lib/api';
import { getRepairSettings } from '@/lib/shop';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Board' };

export default async function BoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { created } = await searchParams;
  const t = getDict(locale);

  const [board, me, repairs] = await Promise.all([
    api<Board>('/tickets/board'),
    api<Me>('/auth/me'),
    getRepairSettings(),
  ]);
  const createdNumber = created && /^\d{1,9}$/.test(created) ? Number(created) : null;

  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader
        eyebrow={me.shop.name}
        title={t.board.title}
        actions={
          <Link href={`/${locale}/new`} className="btn btn-primary btn-sm hidden lg:inline-flex">
            <Plus aria-hidden className="size-5" strokeWidth={2.6} /> {t.nav.newRepair}
          </Link>
        }
      />

      {createdNumber !== null && (
        <div role="status" className="mb-5 flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold" style={{ background: 'var(--st-ready-bg)', color: 'var(--st-ready-fg)' }}>
          <CheckCircle2 aria-hidden className="size-5" /> {fill(t.board.created, { n: createdNumber })}
        </div>
      )}

      <BoardView board={board} locale={locale} t={t} currency={me.shop.currency} reminderDays={repairs.reminderDays} stuckDays={repairs.stuckDays} />
    </div>
  );
}
