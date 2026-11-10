'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LOCALES, LOCALE_LABEL, type Locale } from '@/lib/i18n';

const SHORT: Record<Locale, string> = { fr: 'FR', ar: 'ع', en: 'EN' };

/** Segmented language control. `compact` uses short codes so it fits the phone top bar. */
export function LocaleSwitcher({ current, compact = false }: { current: Locale; compact?: boolean }) {
  const pathname = usePathname();
  const rest = pathname.split('/').slice(2).join('/');
  return (
    <nav aria-label="Language" className="flex items-center gap-0.5 rounded-2xl p-1" style={{ background: 'var(--surface-2)' }}>
      {LOCALES.map((l) => {
        const active = l === current;
        return (
          <Link
            key={l}
            href={`/${l}${rest ? `/${rest}` : ''}`}
            hrefLang={l}
            lang={l}
            aria-label={LOCALE_LABEL[l]}
            aria-current={active ? 'true' : undefined}
            className={`inline-flex items-center justify-center rounded-xl text-sm font-semibold transition-all duration-200 ${
              compact ? 'min-h-10 min-w-10 px-1.5' : 'min-h-10 px-3'
            } ${active ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'}`}
          >
            {compact ? SHORT[l] : LOCALE_LABEL[l]}
          </Link>
        );
      })}
    </nav>
  );
}
