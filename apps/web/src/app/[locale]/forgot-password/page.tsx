import { notFound } from 'next/navigation';
import { forgotPasswordAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { ForgotPasswordForm } from '@/components/auth-forms';
import { getDict, isLocale } from '@/lib/i18n';

export default async function ForgotPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale).auth;
  return (
    <AuthShell locale={locale} title={t.forgotTitle} subtitle={t.forgotSubtitle}>
      <ForgotPasswordForm action={forgotPasswordAction.bind(null, locale)} t={t} locale={locale} />
    </AuthShell>
  );
}
