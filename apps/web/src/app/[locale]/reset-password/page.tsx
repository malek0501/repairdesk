import { notFound, redirect } from 'next/navigation';
import { resetPasswordAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { ResetPasswordForm } from '@/components/auth-forms';
import { fill, getDict, isLocale } from '@/lib/i18n';

export default async function ResetPasswordPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ email?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { email = '' } = await searchParams;
  // Reached from the "forgot password" form, which passes the address the code was sent to.
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(email)) redirect(`/${locale}/forgot-password`);
  const t = getDict(locale).auth;
  return (
    <AuthShell locale={locale} title={t.resetTitle} subtitle={fill(t.resetSubtitle, { email })}>
      <ResetPasswordForm action={resetPasswordAction.bind(null, locale)} t={t} locale={locale} email={email} />
    </AuthShell>
  );
}
