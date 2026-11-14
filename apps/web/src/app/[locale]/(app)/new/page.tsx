import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createRepairAction } from '@/app/actions/tickets';
import { PageHeader } from '@/components/page-header';
import { RepairForm } from '@/components/repair-form';
import { api, type Assignee, type Me } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';
import { getRepairSettings } from '@/lib/shop';

export const metadata: Metadata = { title: 'New repair' };

export default async function NewRepairPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ phone?: string; name?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const sp = await searchParams;
  // Prefill from the customer page ("New repair for this customer"); values are validated, never trusted.
  const initial: Record<string, string> = {};
  if (sp.phone && /^[+0-9 ]{6,20}$/.test(sp.phone)) initial.phone = sp.phone;
  if (sp.name) initial.name = sp.name.slice(0, 120);
  const t = getDict(locale);
  const [me, assignees, repairs] = await Promise.all([api<Me>('/auth/me'), api<Assignee[]>('/tickets/assignees').catch(() => [] as Assignee[]), getRepairSettings()]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow={me.shop.name} title={t.repair.title} />
      <RepairForm action={createRepairAction.bind(null, locale)} t={t.repair} common={t.common} currency={me.shop.currency} locale={locale} initial={initial} assignees={assignees} shopIssues={repairs.issues} />
    </div>
  );
}
