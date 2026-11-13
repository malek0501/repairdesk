import type { Metadata, Viewport } from 'next';
import { Cairo, Plus_Jakarta_Sans, Sora } from 'next/font/google';
import { notFound } from 'next/navigation';
import { MotionProvider } from '@/components/motion-provider';
import { dirOf, isLocale, LOCALES } from '@/lib/i18n';
import '../globals.css';

// Display: Sora (geometric, techy numerals). Body: Plus Jakarta Sans. Arabic: Cairo, which pairs with both.
const sora = Sora({ subsets: ['latin', 'latin-ext'], variable: '--font-sora', display: 'swap' });
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-jakarta', display: 'swap' });
const arabic = Cairo({ subsets: ['arabic', 'latin'], variable: '--font-arabic', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'RepairDesk', template: '%s · RepairDesk' },
  description: 'Manage phone repairs, customers and notifications in one place.',
  // Tab icon, home-screen icons (Android via the manifest, iPhone via apple-touch-icon). Source: public/icons/icon.svg
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
    ],
    apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180' },
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'RepairDesk', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f1f3fa' },
    { media: '(prefers-color-scheme: dark)', color: '#080c1c' },
  ],
};

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export default async function RootLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} dir={dirOf(locale)} className={`${sora.variable} ${jakarta.variable} ${arabic.variable}`}>
      <body>
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
