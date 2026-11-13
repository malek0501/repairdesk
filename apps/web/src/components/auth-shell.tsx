import { ChevronLeft, Wrench } from 'lucide-react';
import Link from 'next/link';
import { getDict, type Locale } from '@/lib/i18n';
import { LiveTicketDemo } from './live-ticket-demo';
import { LocaleSwitcher } from './locale-switcher';

const HOME: Record<Locale, string> = { fr: 'Accueil', en: 'Home', ar: 'الرئيسية' };

const HEADLINE: Record<Locale, { a: string; b: string; sub: string }> = {
  fr: { a: 'Chaque réparation,', b: 'sous contrôle.', sub: 'Du dépôt à la remise, vos clients sont prévenus automatiquement et vous gardez la main sur tout l’atelier.' },
  en: { a: 'Every repair,', b: 'under control.', sub: 'From drop-off to pick-up, customers are updated automatically and you see the whole workshop at a glance.' },
  ar: { a: 'كل إصلاح،', b: 'تحت السيطرة.', sub: 'من الاستلام حتى التسليم، يصل عملاءك تحديث تلقائي وتتابع كل ورشتك بنظرة واحدة.' },
};

function Logo({ light = false }: { light?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 text-lg font-bold ${light ? 'text-white' : ''}`}>
      <span className="grid size-10 place-items-center rounded-xl text-white shadow-lg" style={{ background: 'var(--grad)', boxShadow: 'var(--glow)' }}>
        <Wrench aria-hidden className="size-5" />
      </span>
      <span className="font-display tracking-tight">RepairDesk</span>
    </div>
  );
}

/** Brand hero (large screens) + glass form card. On phones the form leads and the hero is dropped. */
export function AuthShell({ locale, title, subtitle, children }: { locale: Locale; title: string; subtitle: string; children: React.ReactNode }) {
  const h = HEADLINE[locale];
  const t = getDict(locale);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative isolate hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-14" style={{ background: '#070b24' }}>
        {/* the same workshop photo as the sales page, dimmed so the text stays readable */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/photos/bench-lamp.jpg" alt="" aria-hidden width={1100} height={1467} className="absolute inset-0 -z-20 size-full object-cover opacity-45" />
        <div aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(160deg, rgb(7 11 36 / 0.88) 0%, rgb(11 18 64 / 0.72) 55%, rgb(7 11 36 / 0.9) 100%)' }} />
        {/* ambient glow orbs */}
        <div aria-hidden className="drift pointer-events-none absolute -top-32 -start-24 size-[34rem] rounded-full opacity-60 blur-3xl" style={{ background: 'radial-gradient(circle,#4f6bff,transparent 65%)' }} />
        <div aria-hidden className="drift pointer-events-none absolute -bottom-40 end-0 size-[32rem] rounded-full opacity-40 blur-3xl [animation-delay:-6s]" style={{ background: 'radial-gradient(circle,#ffb547,transparent 65%)' }} />

        <div className="relative"><Logo light /></div>

        <div className="relative">
          <h2 className="font-display max-w-xl text-5xl leading-[1.08] font-semibold tracking-tight text-balance text-white">
            {h.a}
            <br />
            <span style={{ background: 'linear-gradient(90deg,#93c5fd,#c4b5fd)', WebkitBackgroundClip: 'text', color: 'transparent' }}>{h.b}</span>
          </h2>
          <p className="mt-5 max-w-lg text-lg text-white/70">{h.sub}</p>
          <div className="mt-12"><LiveTicketDemo locale={locale} t={t} /></div>
        </div>

        <p className="relative text-sm text-white/50">© RepairDesk</p>
      </aside>

      <main className="flex min-w-0 flex-col px-5 py-5 sm:px-10">
        {/* Phones: logo (links home) + short language codes, like the app's top bar. Must fit 320 px without zooming. */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <Link href={`/${locale}`} aria-label={HOME[locale]} className="rounded-xl lg:invisible"><Logo /></Link>
            <Link href={`/${locale}`} className="hidden min-h-11 items-center gap-1 rounded-xl pe-2 text-sm font-semibold text-muted transition-colors hover:text-fg sm:inline-flex lg:-ms-2">
              <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" /> {HOME[locale]}
            </Link>
          </div>
          <div className="shrink-0 sm:hidden"><LocaleSwitcher current={locale} compact /></div>
          <div className="hidden shrink-0 sm:block"><LocaleSwitcher current={locale} /></div>
        </div>
        <div className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center py-8">
          <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-tight text-balance sm:text-3xl">{title}</h1>
          <p className="mt-2 text-muted">{subtitle}</p>
          <div className="glass mt-7 p-6 sm:p-7">{children}</div>
        </div>
      </main>
    </div>
  );
}
