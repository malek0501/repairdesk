import { notFound, redirect } from 'next/navigation';
import { resendVerificationAction, verifyEmailAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { VerifyEmailForm } from '@/components/auth-forms';
import { api, type Me } from '@/lib/api';
import { fill, getDict, isLocale } from '@/lib/i18n';
import { hasSession } from '@/lib/session';

export default async function VerifyEmailPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!(await hasSession())) redirect(`/${locale}/login`);
  const me = await api<Me>('/auth/me');
  if (me.user.emailVerified) redirect(`/${locale}/board`);
  const t = getDict(locale).auth;
  return (
    <AuthShell locale={locale} title={t.verifyTitle} subtitle={fill(t.verifySubtitle, { email: me.user.email })}>
      <VerifyEmailForm verify={verifyEmailAction.bind(null, locale)} resend={resendVerificationAction.bind(null, locale)} t={t} locale={locale} resendAfter={45} />
    </AuthShell>
  );
}
