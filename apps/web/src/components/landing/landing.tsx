import { ArrowRight, Camera, FileCheck2, LayoutDashboard, Link2, MessageCircle, Plus, Users, Wrench } from 'lucide-react';
import Link from 'next/link';
import { getDict, type Locale } from '@/lib/i18n';
import { LANDING, type FeatureIcon } from '@/lib/landing-copy';
import { LiveTicketDemo } from '../live-ticket-demo';
import { LocaleSwitcher } from '../locale-switcher';
import { Float, Reveal } from './reveal';

const INK = '#070b24';
const AMBER = '#ffb547';

const ICONS: Record<FeatureIcon, typeof Link2> = { link: Link2, quote: FileCheck2, whatsapp: MessageCircle, camera: Camera, board: LayoutDashboard, team: Users };

function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-lg font-bold">
      <span className="grid size-10 place-items-center rounded-xl text-white" style={{ background: 'var(--grad)', boxShadow: 'var(--glow)' }}>
        <Wrench aria-hidden className="size-5" />
      </span>
      <span className="font-display tracking-tight">RepairDesk</span>
    </span>
  );
}

/** The one warm accent of the page (the bench lamp): used for the main calls to action on dark backgrounds. */
const amberBtn = 'btn text-[#1a1200] font-bold hover:brightness-105 hover:-translate-y-0.5';
const amberStyle = { background: AMBER, boxShadow: '0 12px 34px -10px rgb(255 181 71 / 0.7), inset 0 1px 0 rgb(255 255 255 / 0.45)' } as const;

function Arrow() {
  return <ArrowRight aria-hidden className="size-5 rtl:rotate-180" />;
}

/** Public sales page: what RepairDesk does, shown with real workshop photos, ending on "request access". */
export function Landing({ locale, contact }: { locale: Locale; contact: string }) {
  const c = LANDING[locale];
  const t = getDict(locale);

  return (
    <div className="overflow-x-clip">
      {/* ------------------------------------------------------------------ hero */}
      <section className="relative isolate text-white" style={{ background: INK }}>
        <div aria-hidden className="drift pointer-events-none absolute -top-40 end-[-8rem] -z-10 size-[44rem] rounded-full opacity-50 blur-3xl" style={{ background: `radial-gradient(circle, ${AMBER}, transparent 62%)` }} />
        <div aria-hidden className="drift pointer-events-none absolute -bottom-52 -start-40 -z-10 size-[40rem] rounded-full opacity-60 blur-3xl [animation-delay:-7s]" style={{ background: 'radial-gradient(circle,#3552ff,transparent 62%)' }} />

        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <header className="flex items-center justify-between py-5">
            <Logo />
            <div className="flex items-center gap-2 sm:gap-3">
              <LocaleSwitcher current={locale} compact />
              <Link href={`/${locale}/login`} className="hidden min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-white/80 transition hover:text-white sm:inline-flex">
                {c.nav.login}
              </Link>
              <a href="#acces" className="btn btn-sm hidden bg-white/10 text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20 sm:inline-flex">
                {c.nav.cta}
              </a>
            </div>
          </header>

          <div className="grid items-center gap-14 pt-10 pb-24 lg:grid-cols-[1.08fr_0.92fr] lg:pt-16 lg:pb-32">
            <div>
              <Reveal>
                <p className="text-xs font-bold tracking-[0.16em] uppercase" style={{ color: AMBER }}>{c.hero.eyebrow}</p>
              </Reveal>
              <Reveal delay={0.08}>
                <h1 className="font-display mt-5 text-[2.6rem] leading-[1.08] font-semibold tracking-tight text-balance sm:text-6xl lg:text-[4.2rem]">
                  {c.hero.a}
                  <br />
                  <span style={{ background: `linear-gradient(90deg, ${AMBER}, #ffe2a8)`, WebkitBackgroundClip: 'text', color: 'transparent' }}>{c.hero.b}</span>
                </h1>
              </Reveal>
              <Reveal delay={0.16}>
                <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/72">{c.hero.sub}</p>
              </Reveal>
              <Reveal delay={0.24} className="mt-9 flex flex-wrap items-center gap-3">
                <a href="#acces" className={amberBtn} style={amberStyle}>
                  {c.hero.cta} <Arrow />
                </a>
                <Link href={`/${locale}/register`} className="btn bg-white/10 text-white ring-1 ring-white/25 backdrop-blur hover:bg-white/20">
                  {c.hero.code}
                </Link>
              </Reveal>
              <Reveal delay={0.32}>
                <p className="mt-6 text-sm text-white/55">{c.hero.note}</p>
              </Reveal>
            </div>

            <Reveal delay={0.2} className="relative mb-20 lg:mb-0">
              <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] ring-1 ring-white/15" style={{ boxShadow: '0 40px 90px -30px rgb(0 0 0 / 0.8)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/photos/bench-lamp.jpg" alt={c.alt.lamp} width={1100} height={1467} className="size-full object-cover" fetchPriority="high" />
                <div aria-hidden className="absolute inset-0" style={{ background: `radial-gradient(60% 40% at 48% 34%, rgb(255 181 71 / 0.28), transparent 70%), linear-gradient(to top, ${INK} 0%, transparent 38%)` }} />
              </div>
              <Float className="absolute -bottom-14 start-3 w-[92%] max-w-md sm:start-[-2rem] lg:start-[-4.5rem]">
                <LiveTicketDemo locale={locale} t={t} />
              </Float>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ pain: what customers actually say */}
      <section className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="grid items-center gap-14 lg:grid-cols-[0.8fr_1.2fr]">
          <Reveal className="relative">
            <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem]" style={{ boxShadow: 'var(--sh-lg)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/photos/board-hands.jpg" alt={c.alt.board} width={1000} height={1777} loading="lazy" decoding="async" className="size-full object-cover" />
            </div>
          </Reveal>
          <div>
            <Reveal>
              <h2 className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-[2.7rem]">{c.pain.title}</h2>
              <p className="mt-4 max-w-xl text-lg text-muted">{c.pain.sub}</p>
            </Reveal>
            <ul className="mt-10 space-y-4">
              {c.pain.items.map((p, i) => (
                <Reveal as="li" key={p.t} delay={i * 0.08} className="glass-solid p-6">
                  <p className="font-display text-xl font-semibold tracking-tight sm:text-2xl" style={{ color: 'var(--primary)' }}>{p.t}</p>
                  <p className="mt-2 text-muted">{p.d}</p>
                </Reveal>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ features */}
      <section className="mx-auto max-w-7xl px-5 pb-24 sm:px-8 lg:pb-32">
        <Reveal className="max-w-2xl">
          <p className="eyebrow" style={{ color: 'var(--primary)' }}>{c.features.eyebrow}</p>
          <h2 className="font-display mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-[2.7rem]">{c.features.title}</h2>
        </Reveal>
        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {c.features.items.map((f, i) => {
            const Icon = ICONS[f.icon];
            const hero = f.icon === 'whatsapp';
            return (
              <Reveal
                as="li"
                key={f.t}
                delay={(i % 3) * 0.08}
                className={`rounded-3xl p-7 ${hero ? 'bg-[linear-gradient(150deg,#0b1240,#17267f)] text-white shadow-[0_30px_60px_-24px_rgb(11_18_64_/_0.7)]' : 'glass-solid'}`}
              >
                <span className="grid size-12 place-items-center rounded-2xl" style={hero ? { background: AMBER, color: '#1a1200' } : { background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                  <Icon aria-hidden className="size-6" />
                </span>
                <h3 className="font-display mt-5 text-xl font-semibold tracking-tight">{f.t}</h3>
                <p className={`mt-2 leading-relaxed ${hero ? 'text-white/75' : 'text-muted'}`}>{f.d}</p>
              </Reveal>
            );
          })}
        </ul>
      </section>

      {/* ------------------------------------------------------------------ steps over the workbench photo */}
      <section className="relative isolate overflow-hidden text-white" style={{ background: INK }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/photos/bench-microscope.jpg" alt={c.alt.bench} width={1500} height={1000} loading="lazy" decoding="async" className="absolute inset-0 -z-20 size-full object-cover opacity-55" />
        <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `linear-gradient(180deg, ${INK} 0%, rgb(7 11 36 / 0.5) 45%, ${INK} 100%)` }} />
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
          <Reveal className="max-w-2xl">
            <p className="text-xs font-bold tracking-[0.16em] uppercase" style={{ color: AMBER }}>{c.steps.eyebrow}</p>
            <h2 className="font-display mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-[2.7rem]">{c.steps.title}</h2>
          </Reveal>
          <ol className="mt-14 grid gap-5 lg:grid-cols-3">
            {c.steps.items.map((s, i) => (
              <Reveal as="li" key={s.t} delay={i * 0.1} className="rounded-3xl bg-white/[0.07] p-7 ring-1 ring-white/15 backdrop-blur-md">
                <span className="font-display text-5xl font-semibold tabular-nums" style={{ color: AMBER }}>{i + 1}</span>
                <h3 className="font-display mt-4 text-xl font-semibold tracking-tight">{s.t}</h3>
                <p className="mt-2 leading-relaxed text-white/70">{s.d}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------------------ FAQ */}
      <section className="mx-auto max-w-3xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal>
          <h2 className="font-display text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{c.faq.title}</h2>
        </Reveal>
        <div className="mt-10 divide-y" style={{ borderColor: 'var(--border)' }}>
          {c.faq.items.map((q) => (
            <details key={q.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                {q.q}
                <Plus aria-hidden className="size-5 shrink-0 text-muted transition-transform duration-300 group-open:rotate-45" />
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-muted">{q.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ request access */}
      <section id="acces" className="scroll-mt-8 px-5 pb-20 sm:px-8">
        <Reveal className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-[2.25rem] px-6 py-16 text-center text-white sm:px-14 sm:py-24" >
          <div aria-hidden className="absolute inset-0 -z-20" style={{ background: 'linear-gradient(150deg,#0b1240 0%,#14206f 55%,#0a2a63 100%)' }} />
          <div aria-hidden className="drift absolute -top-32 start-1/2 -z-10 size-[30rem] -translate-x-1/2 rounded-full opacity-45 blur-3xl" style={{ background: `radial-gradient(circle, ${AMBER}, transparent 65%)` }} />
          <h2 className="font-display mx-auto max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">{c.final.title}</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-white/72">{c.final.sub}</p>
          {contact && (
            <p className="mx-auto mt-8 inline-block max-w-full rounded-2xl bg-white/10 px-5 py-3 text-base ring-1 ring-white/20 [overflow-wrap:anywhere]">
              <span className="text-white/65">{c.final.contact} </span>
              <span className="font-semibold" dir="ltr">{contact}</span>
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href={`/${locale}/register`} className={amberBtn} style={amberStyle}>
              {c.final.code} <Arrow />
            </Link>
            <Link href={`/${locale}/login`} className="btn bg-white/10 text-white ring-1 ring-white/25 hover:bg-white/20">
              {c.nav.login}
            </Link>
          </div>
        </Reveal>
      </section>

      <footer className="mx-auto max-w-7xl px-5 pb-10 text-sm text-muted sm:px-8">{c.footer}</footer>
    </div>
  );
}
