import { notFound, redirect } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { api, ApiError, type Me, type OrderSummary } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';
import { hasSession } from '@/lib/session';
import { getModules } from '@/lib/shop';

export default async function AppLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (!(await hasSession())) redirect(`/${locale}/login`);

  let me: Me;
  try {
    me = await api<Me>('/auth/me');
  } catch (err) {
    // Expired/invalid session: the logout route clears cookies so we cannot loop back here.
    if (err instanceof ApiError && err.status === 401) redirect(`/${locale}/logout`);
    throw err;
  }
  // A new owner first confirms their email with the code we sent; the app stays locked until then.
  if (!me.user.emailVerified) redirect(`/${locale}/verify-email`);
  const modules = await getModules();
  // New online orders waiting for an answer: a badge in the menu (a failure only hides the badge).
  const newOrders = modules.orders ? await api<OrderSummary>('/orders/summary').then((s) => s.new).catch(() => 0) : 0;

  return (
    <AppShell locale={locale} t={getDict(locale)} shopName={me.shop.name} userName={me.user.name} isOwner={me.user.role === 'owner'} canReports={me.user.role === 'owner' || me.user.role === 'manager'} subscription={me.subscription} showStock={modules.stock} showOrders={modules.orders} newOrders={newOrders}>
      {children}
    </AppShell>
  );
}
