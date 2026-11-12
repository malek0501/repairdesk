import { notFound, redirect } from 'next/navigation';
import { loginAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth-shell';
import { LoginForm } from '@/components/auth-forms';
import { getDict, isLocale } from '@/lib/i18n';
import { hasSession } from '@/lib/session';

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ reset?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (await hasSession()) redirect(`/${locale}/board`);
  const t = getDict(locale).auth;
  const { reset } = await searchParams;
  return (
    <AuthShell locale={locale} title={t.loginTitle} subtitle={t.loginSubtitle}>
      <LoginForm action={loginAction.bind(null, locale)} t={t} locale={locale} notice={reset === '1' ? t.resetDone : undefined} />
    </AuthShell>
  );
}
