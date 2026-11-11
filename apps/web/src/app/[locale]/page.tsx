import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Landing } from '@/components/landing/landing';
import { isLocale } from '@/lib/i18n';
import { LANDING } from '@/lib/landing-copy';
import { hasSession } from '@/lib/session';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const c = LANDING[locale];
  return { title: { absolute: `RepairDesk · ${c.hero.a} ${c.hero.b}` }, description: c.hero.sub };
}

/** Visitors see the sales page; people who are already signed in go straight to their board. */
export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (await hasSession()) redirect(`/${locale}/board`);
  return <Landing locale={locale} contact={process.env.BILLING_CONTACT ?? ''} />;
}
