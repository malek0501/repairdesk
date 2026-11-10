import { notFound, redirect } from 'next/navigation';
import { registerAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { RegisterForm } from '@/components/auth-forms';
import { publicGet } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';
import { hasSession } from '@/lib/session';

export default async function RegisterPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ invite?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (await hasSession()) redirect(`/${locale}/board`);
  const t = getDict(locale).auth;

  // The server decides: in invitation-only mode the form asks for a code, which the invitation link pre-fills.
  const reg = await publicGet<{ mode: 'open' | 'invite' }>('/auth/registration').catch(() => null);
  const inviteRequired = reg?.mode === 'invite';
  const { invite = '' } = await searchParams;
  const initialInvite = /^[A-Za-z0-9 -]{1,40}$/.test(invite) ? invite : '';

  return (
    <AuthShell locale={locale} title={t.registerTitle} subtitle={t.registerSubtitle}>
      <RegisterForm action={registerAction.bind(null, locale)} t={t} locale={locale} inviteRequired={inviteRequired} initialInvite={initialInvite} />
    </AuthShell>
  );
}
