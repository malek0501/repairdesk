import { ChevronRight, Search, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { api, type CustomerItem, type Me } from '@/lib/api';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Customers' };

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

export default async function CustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; cursor?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { q = '', cursor } = await searchParams;
  const t = getDict(locale);
  const c = t.customersPage;

  const query = new URLSearchParams({ limit: '30' });
  if (q.trim()) query.set('q', q.trim().slice(0, 100));
  if (cursor && /^[0-9a-f-]{36}$/i.test(cursor)) query.set('cursor', cursor);
  const [list, me] = await Promise.all([api<{ items: CustomerItem[]; nextCursor: string | null }>(`/customers?${query}`), api<Me>('/auth/me')]);

  const moreHref = list.nextCursor ? `/${locale}/customers?${new URLSearchParams({ ...(q ? { q } : {}), cursor: list.nextCursor })}` : null;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow={me.shop.name} title={c.title} />

      <form action={`/${locale}/customers`} role="search" className="mb-5 flex gap-2.5">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={q} placeholder={c.search} aria-label={c.search} className="input input-icon" autoComplete="off" />
        </div>
        <button type="submit" className="btn btn-primary">{c.searchButton}</button>
      </form>

      {list.items.length === 0 ? (
        <div className="glass p-9 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl" style={{ background: 'var(--surface-2)' }}><Users aria-hidden className="size-6 text-muted" /></span>
          <p className="font-display mt-4 text-lg font-semibold">{q ? fill(c.noResults, { q }) : c.empty}</p>
          {!q && <p className="mt-1 text-sm text-muted">{c.emptyHint}</p>}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {list.items.map((cu) => (
            <li key={cu.id}>
              <Link href={`/${locale}/customers/${cu.id}`} className="glass flex items-center gap-3.5 p-3.5 transition-transform hover:-translate-y-0.5" style={{ borderRadius: '1.25rem' }}>
                <span className="grid size-11 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }} aria-hidden>{initials(cu.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{cu.name}</span>
                  <span className="block truncate text-sm text-muted" dir="ltr"><bdi className="tabular-nums">{cu.phone}</bdi></span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted rtl:rotate-180" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {moreHref && (
        <div className="mt-5 text-center">
          <Link href={moreHref} className="btn btn-ghost">{c.more}</Link>
        </div>
      )}
    </div>
  );
}
