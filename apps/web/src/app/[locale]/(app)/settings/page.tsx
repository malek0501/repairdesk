import { Bell, Lock, MessageSquareText, Store, UserCog, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ChangePasswordForm } from '@/components/change-password-form';
import { AssignmentSettingsForm } from '@/components/assignment-settings-form';
import { NotificationSettingsForm } from '@/components/notification-settings-form';
import { PageHeader } from '@/components/page-header';
import { ShopPhoneForm } from '@/components/shop-phone-form';
import { StaffForm } from '@/components/staff-form';
import { StaffRow } from '@/components/staff-row';
import { TemplateEditor } from '@/components/template-editor';
import { api, type Me, type NotifSettings, type StaffMember, type TemplateItem } from '@/lib/api';
import { countryByCode, formatMoney, formatPhone } from '@/lib/countries';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Settings' };

function Section({ title, intro, Icon, children }: { title: string; intro?: string; Icon: typeof Store; children: React.ReactNode }) {
  return (
    <section className="glass p-5 sm:p-7">
      <div className="mb-5 flex items-start gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><Icon aria-hidden className="size-5" /></span>
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>
          {intro && <p className="mt-0.5 text-sm text-muted">{intro}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const s = t.settings;

  const me = await api<Me>('/auth/me');
  const isOwner = me.user.role === 'owner';
  const canMessages = isOwner || me.user.role === 'manager'; // mirrors the API's notifications:manage permission

  const [settings, templates, staff, assignment] = await Promise.all([
    canMessages ? api<NotifSettings>('/notifications/settings') : null,
    canMessages ? api<TemplateItem[]>('/notifications/templates') : null,
    isOwner ? api<StaffMember[]>('/users') : null,
    isOwner ? api<{ autoCreator: boolean }>('/tickets/assignment-settings') : null,
  ]);

  const country = countryByCode(me.shop.country);
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: me.shop.timezone });
  // Sample data for the live preview, so staff see roughly what a customer will read.
  const sample: Record<string, string> = {
    customer_name: locale === 'ar' ? 'كريم' : 'Karim',
    ticket_number: '1042',
    device: 'iPhone 13',
    shop_name: me.shop.name,
    estimate: formatMoney(120000, me.shop.currency, locale),
    tracking_url: 'https://…/t/AbC123',
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow={me.shop.name} title={s.title} />

      <Section title={s.shop} Icon={Store}>
        <dl className="grid gap-3 sm:grid-cols-2">
          {[
            [s.shop, me.shop.name],
            [s.country, country?.name[locale] ?? me.shop.country],
            [s.currency, me.shop.currency],
            [s.account, `${me.user.name} · ${s.roles[me.user.role]}`],
            ...(isOwner ? [] : [[s.phone, me.shop.phone ? formatPhone(me.shop.phone) : s.phoneNone]]),
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
              <dt className="eyebrow">{k}</dt>
              <dd className="mt-1 font-semibold [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        {isOwner && (
          <div className="mt-6 border-t pt-6" style={{ borderColor: 'var(--border)' }}>
            <ShopPhoneForm phone={me.shop.phone} locale={locale} t={t} />
          </div>
        )}
        <div className="mt-6 border-t pt-6" style={{ borderColor: 'var(--border)' }}>
          <ChangePasswordForm locale={locale} t={t} />
        </div>
      </Section>

      {!canMessages && (
        <p className="glass flex items-center gap-3 p-5 text-sm font-medium text-muted"><Lock aria-hidden className="size-5 shrink-0" /> {s.restricted}</p>
      )}

      {settings && (
        <Section title={s.notif.title} intro={s.notif.intro} Icon={Bell}>
          <NotificationSettingsForm settings={settings} locale={locale} t={t} disabled={false} />
        </Section>
      )}

      {templates && (
        <Section title={s.templates.title} intro={s.templates.intro} Icon={MessageSquareText}>
          <div className="space-y-8 divide-y" style={{ ['--tw-divide-color' as string]: 'var(--border)' }}>
            {templates.map((item) => (
              <div key={item.event} className="pt-8 first:pt-0">
                <TemplateEditor item={item} locale={locale} t={t} sample={sample} disabled={false} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {assignment && (
        <Section title={s.assignment.title} Icon={UserCog}>
          <AssignmentSettingsForm autoCreator={assignment.autoCreator} locale={locale} t={t} />
        </Section>
      )}

      <Section title={s.team.title} intro={isOwner ? s.team.intro : s.team.ownerOnly} Icon={Users}>
        {staff ? (
          <>
            <ul className="mb-7 space-y-2.5">
              {staff.map((m) => (
                <StaffRow key={m.id} member={m} isSelf={m.id === me.user.id} locale={locale} t={t} />
              ))}
            </ul>
            <div className="border-t pt-6" style={{ borderColor: 'var(--border)' }}>
              <StaffForm locale={locale} t={t} />
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">{fill(s.team.ownerOnly, {})}</p>
        )}
      </Section>
    </div>
  );
}
