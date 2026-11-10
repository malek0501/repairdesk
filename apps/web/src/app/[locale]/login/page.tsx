import { notFound, redirect } from 'next/navigation';
import { loginAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { LoginForm } from '@/components/auth-forms';
import { getDict, isLocale } from '@/lib/i18n';
import { hasSession } from '@/lib/session';

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (await hasSession()) redirect(`/${locale}/board`);
  const t = getDict(locale).auth;
  return (
    <AuthShell locale={locale} title={t.loginTitle} subtitle={t.loginSubtitle}>
      <LoginForm action={loginAction.bind(null, locale)} t={t} locale={locale} />
    </AuthShell>
  );
}
