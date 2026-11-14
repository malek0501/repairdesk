import { ArrowRight, BatteryCharging, Camera, Clock, Cpu, Droplets, FileCheck2, MapPin, MessageCircle, Navigation, Phone, PlugZap, ShieldCheck, Smartphone, Star, Volume2, Wrench, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { PublicShop } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { fill, getDict, type Dict, type Locale } from '@/lib/i18n';
import { ACCENTS, siteImage, type SiteImage } from '@/lib/site-look';
import { LiveTicketDemo } from './live-ticket-demo';
import { Float, Reveal } from './landing/reveal';
import { LocaleSwitcher } from './locale-switcher';
import { ShopProducts } from './shop-products';

/*
 * A shop's public page, in the style the owner picked:
 *   atelier  dark and warm (the look of the RepairDesk sales page), price cards
 *   lumiere  light and airy, picture in a frame, price list, steps on a line
 *   vitrine  full-width picture on top, price board with dotted leaders, like a shop window
 * Every word and number comes from the shop; the accent colour and the two pictures are the owner's choice.
 */

const INK = '#070b24';

/** An icon for each service from its name (fr / ar / en), so a plain price list reads like a menu. */
const SERVICE_ICONS: Array<[RegExp, LucideIcon]> = [
  [/batter|بطار/i, BatteryCharging],
  [/charg|connect|port|شحن/i, PlugZap],
  [/cam|كامير/i, Camera],
  [/eau|water|liquid|oxyd|ماء/i, Droplets],
  [/son|haut-parleur|speaker|micro|écouteur|سماع|ميكروفون/i, Volume2],
  [/logiciel|software|débloc|unlock|flash|برمج|فتح/i, Cpu],
  [/écran|ecran|screen|vitre|glass|lcd|شاش|زجاج/i, Smartphone],
];
const iconFor = (label: string) => SERVICE_ICONS.find(([re]) => re.test(label))?.[1] ?? Wrench;

interface Ctx {
  shop: PublicShop;
  locale: Locale;
  t: Dict;
  s: Dict['shopPage'];
  a: (typeof ACCENTS)[keyof typeof ACCENTS];
  wa: string | null;
  hello: string | null;
  quote: (item: string) => string | null;
  maps: string | null;
  hero: SiteImage;
  place: SiteImage;
  rating: number | null;
  trust: Array<{ Icon: LucideIcon; t: string; d: string }>;
  money: (minor: number) => string;
}

function context(shop: PublicShop, locale: Locale): Ctx {
  const t = getDict(locale);
  const s = t.shopPage;
  const p = shop.profile;
  const wa = p.whatsapp && /^\+\d{7,15}$/.test(p.whatsapp) ? p.whatsapp : null;
  const waLink = (text: string) => (wa ? `https://wa.me/${wa.slice(1)}?text=${encodeURIComponent(text)}` : null);
  const repairs = shop.repairsDone >= 20 ? Math.floor(shop.repairsDone / 10) * 10 : null;
  const legacyCover = (p as { cover?: 'lamp' | 'bench' | 'board' }).cover; // pages saved before the image choices existed
  const imgOpts = { locale, slug: shop.slug, uploads: p.uploads };
  return {
    shop,
    locale,
    t,
    s,
    a: ACCENTS[p.accent ?? 'amber'] ?? ACCENTS.amber,
    wa,
    hello: waLink(fill(s.helloMsg, { shop: shop.name })),
    quote: (item) => waLink(fill(s.quoteMsg, { shop: shop.name, item })),
    maps: p.mapsUrl && /^https:\/\//.test(p.mapsUrl) ? p.mapsUrl : null,
    hero: siteImage(p.heroImage ?? legacyCover, 'hero', { ...imgOpts, fallback: 'lamp' }),
    place: siteImage(p.shopImage, 'shop', { ...imgOpts, fallback: 'board' }),
    rating: shop.rating !== null && shop.reviewsCount > 0 ? Number(shop.rating) : null,
    trust: [
      shop.warrantyDays > 0 && { Icon: ShieldCheck, t: fill(s.trustWarranty, { n: shop.warrantyDays }), d: s.trustWarrantyHint },
      { Icon: FileCheck2, t: s.trustQuote, d: s.trustQuoteHint },
      { Icon: MessageCircle, t: s.trustTracking, d: s.trustTrackingHint },
      repairs !== null && { Icon: Wrench, t: fill(s.trustRepairs, { n: repairs }), d: s.trustRepairsHint },
    ].filter(Boolean) as Ctx['trust'],
    money: (minor) => formatMoney(minor, shop.currency.trim(), locale),
  };
}

export function ShopSite({ shop, locale }: { shop: PublicShop; locale: Locale }) {
  const c = context(shop, locale);
  const tpl = shop.profile.template ?? 'atelier';
  return (
    <div className="overflow-x-clip pb-24 sm:pb-0">
      {tpl === 'lumiere' ? <LumiereHero c={c} /> : tpl === 'vitrine' ? <VitrineHero c={c} /> : <AtelierHero c={c} />}
      <Trust c={c} />
      {shop.orders && shop.products.length > 0 && (
        <ShopProducts
          products={shop.products}
          slug={shop.slug}
          locale={locale}
          currency={shop.currency.trim()}
          dark={tpl === 'vitrine'}
          framed={tpl === 'lumiere'}
          accent={c.a}
          freeFrom={shop.orderSettings.freeDeliveryFrom ?? null}
          t={c.t.shopOrder}
        />
      )}
      <Services c={c} variant={tpl === 'lumiere' ? 'list' : tpl === 'vitrine' ? 'board' : 'cards'} />
      {tpl === 'lumiere' ? <StepsLine c={c} /> : <StepsPhoto c={c} />}
      <Reviews c={c} />
      <Visit c={c} />
      <Final c={c} light={tpl === 'lumiere'} />
      <Footer c={c} />
      <MobileBar c={c} />
    </div>
  );
}

/**
 * The shop's frame around its other public pages (checkout, order tracking): same header, colours and light or dark
 * background as the style the owner picked, so the buyer stays "in the shop".
 */
export function ShopFrame({ name, slug, locale, template, accent, children }: {
  name: string; slug: string | null; locale: Locale; template?: PublicShop['profile']['template']; accent?: PublicShop['profile']['accent']; children: React.ReactNode;
}) {
  const dark = (template ?? 'atelier') !== 'lumiere';
  const a = ACCENTS[accent ?? 'amber'] ?? ACCENTS.amber;
  const s = getDict(locale).shopPage;
  return (
    <div className={`relative isolate min-h-dvh overflow-x-clip ${dark ? 'text-white' : ''}`} style={dark ? { background: INK } : undefined}>
      <div aria-hidden className="pointer-events-none absolute -top-40 end-[-8rem] -z-10 size-[36rem] rounded-full opacity-35 blur-3xl" style={{ background: `radial-gradient(circle, ${a.bg}, transparent 62%)` }} />
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <header className="flex items-center justify-between gap-3 py-5">
          {slug ? (
            <Link href={`/${locale}/s/${slug}`} className="flex min-w-0 items-center gap-2.5 text-lg font-bold">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl text-base font-bold" style={{ background: a.bg, color: a.ink }} aria-hidden>{name.trim().charAt(0).toUpperCase()}</span>
              <span className="font-display truncate tracking-tight">{name}</span>
            </Link>
          ) : (
            <span className="font-display truncate text-lg font-bold tracking-tight">{name}</span>
          )}
          <LocaleSwitcher current={locale} compact />
        </header>
        <main className="pb-16">{children}</main>
        <footer className={`pb-10 text-center text-sm ${dark ? 'text-white/50' : 'text-muted'}`}>
          <Link href={`/${locale}`} className="inline-flex min-h-11 items-center hover:underline">{s.poweredBy}</Link>
        </footer>
      </div>
    </div>
  );
}

/** Card surface on a shop frame: frosted on dark styles, the usual glass on light. */
export const framePanel = (dark: boolean) => (dark ? 'rounded-3xl bg-white/[0.07] p-5 ring-1 ring-white/15 backdrop-blur sm:p-7' : 'glass-solid p-5 sm:p-7');

// ---------------------------------------------------------------- small pieces

function Stars({ value, color, size = 'size-4' }: { value: number; color: string; size?: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={size} style={{ color, fill: n <= Math.round(value) ? color : 'transparent' }} />
      ))}
    </span>
  );
}

const accentBtn = 'btn font-bold hover:brightness-105 hover:-translate-y-0.5';
const accentStyle = (c: Ctx) => ({ background: c.a.bg, color: c.a.ink, boxShadow: `0 12px 34px -12px ${c.a.bg}, inset 0 1px 0 rgb(255 255 255 / 0.45)` });
const glassDark = 'btn bg-white/10 text-white ring-1 ring-white/25 backdrop-blur hover:bg-white/20';

function Img({ img, className, priority }: { img: SiteImage; className?: string; priority?: boolean }) {
  if (!img) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={img.src} alt="" width={img.w} height={img.h} className={className} {...(priority ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const, decoding: 'async' as const })} />;
}

function Header({ c, dark }: { c: Ctx; dark: boolean }) {
  return (
    <header className="flex items-center justify-between gap-3 py-5">
      <span className={`flex min-w-0 items-center gap-2.5 text-lg font-bold ${dark ? 'text-white' : ''}`}>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl text-base font-bold" style={{ background: c.a.bg, color: c.a.ink }} aria-hidden>
          {c.shop.name.trim().charAt(0).toUpperCase()}
        </span>
        <span className="font-display truncate tracking-tight">{c.shop.name}</span>
      </span>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <LocaleSwitcher current={c.locale} compact />
        {c.hello && (
          <a href={c.hello} target="_blank" rel="noopener noreferrer" className={`btn btn-sm hidden sm:inline-flex ${dark ? 'bg-white/10 text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20' : 'btn-ghost'}`}>
            <MessageCircle aria-hidden className="size-4" /> {c.s.whatsapp}
          </a>
        )}
      </div>
    </header>
  );
}

/** Call to action buttons of the hero: WhatsApp (accent), call, directions. */
function Ctas({ c, dark }: { c: Ctx; dark: boolean }) {
  const second = dark ? glassDark : 'btn btn-ghost';
  return (
    <>
      {c.hello && (
        <a href={c.hello} target="_blank" rel="noopener noreferrer" className={accentBtn} style={accentStyle(c)}>
          <MessageCircle aria-hidden className="size-5" /> {c.s.whatsapp}
        </a>
      )}
      {c.wa && <a href={`tel:${c.wa}`} className={second}><Phone aria-hidden className="size-5" /> {c.s.call}</a>}
      {c.maps && <a href={c.maps} target="_blank" rel="noopener noreferrer" className={second}><Navigation aria-hidden className="size-5" /> {c.s.directions}</a>}
    </>
  );
}

function Facts({ c, className }: { c: Ctx; className: string }) {
  const p = c.shop.profile;
  if (!p.address && !p.hours) return null;
  return (
    <p className={`flex flex-wrap gap-x-6 gap-y-2 text-sm ${className}`}>
      {p.address && <span className="inline-flex items-center gap-1.5"><MapPin aria-hidden className="size-4" /> {p.address.split('\n')[0]}</span>}
      {p.hours && <span className="inline-flex items-center gap-1.5"><Clock aria-hidden className="size-4" /> {p.hours.split('\n')[0]}</span>}
    </p>
  );
}

function RatingLine({ c, className }: { c: Ctx; className: string }) {
  if (c.rating === null) return null;
  return (
    <p className={`flex items-center gap-2 text-sm font-semibold ${className}`}>
      <Stars value={c.rating} color={c.a.bg} /> {fill(c.s.rating, { rating: c.rating.toFixed(1), n: c.shop.reviewsCount })}
    </p>
  );
}

// ---------------------------------------------------------------- heroes

/** Atelier: dark, warm glow, picture on the side with the live repair card floating over it. */
function AtelierHero({ c }: { c: Ctx }) {
  const p = c.shop.profile;
  return (
    <section className="relative isolate text-white" style={{ background: INK }}>
      <div aria-hidden className="drift pointer-events-none absolute -top-40 end-[-8rem] -z-10 size-[44rem] rounded-full opacity-50 blur-3xl" style={{ background: `radial-gradient(circle, ${c.a.bg}, transparent 62%)` }} />
      <div aria-hidden className="drift pointer-events-none absolute -bottom-52 -start-40 -z-10 size-[40rem] rounded-full opacity-60 blur-3xl [animation-delay:-7s]" style={{ background: 'radial-gradient(circle,#3552ff,transparent 62%)' }} />
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Header c={c} dark />
        <div className="grid items-center gap-14 pt-8 pb-24 lg:grid-cols-[1.08fr_0.92fr] lg:pt-14 lg:pb-32">
          <div>
            <Reveal><p className="text-xs font-bold tracking-[0.16em] uppercase" style={{ color: c.a.bg }}>{c.s.eyebrow}</p></Reveal>
            <Reveal delay={0.08}>
              <h1 className="font-display mt-5 text-[2.6rem] leading-[1.06] font-semibold tracking-tight text-balance [overflow-wrap:anywhere] sm:text-6xl lg:text-[4.2rem]">{c.shop.name}</h1>
            </Reveal>
            <Reveal delay={0.12}><RatingLine c={c} className="mt-4 text-white/85" /></Reveal>
            <Reveal delay={0.16}>
              <p className="mt-6 max-w-xl text-lg leading-relaxed whitespace-pre-line text-white/72 [overflow-wrap:anywhere]">{p.about || c.s.heroSub}</p>
            </Reveal>
            <Reveal delay={0.24} className="mt-9 flex flex-wrap items-center gap-3"><Ctas c={c} dark /></Reveal>
            <Reveal delay={0.32}><Facts c={c} className="mt-7 text-white/60" /></Reveal>
          </div>
          <Reveal delay={0.2} className={`relative ${c.hero ? 'mb-20 lg:mb-0' : ''}`}>
            {c.hero ? (
              <>
                <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] ring-1 ring-white/15" style={{ boxShadow: '0 40px 90px -30px rgb(0 0 0 / 0.8)' }}>
                  <Img img={c.hero} priority className="size-full object-cover" />
                  <div aria-hidden className="absolute inset-0" style={{ background: `linear-gradient(to top, ${INK} 0%, transparent 38%)` }} />
                </div>
                <Float className="absolute -bottom-14 start-3 w-[92%] max-w-md sm:start-[-2rem] lg:start-[-4.5rem]">
                  <p className="mb-2 text-xs font-bold tracking-[0.12em] text-white/80 uppercase">{c.s.demoCaption}</p>
                  <LiveTicketDemo locale={c.locale} t={c.t} />
                </Float>
              </>
            ) : (
              <div className="max-w-md">
                <p className="mb-2 text-xs font-bold tracking-[0.12em] text-white/80 uppercase">{c.s.demoCaption}</p>
                <LiveTicketDemo locale={c.locale} t={c.t} />
              </div>
            )}
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/** Lumière: light page, the picture in a soft frame, the live repair card underneath it. */
function LumiereHero({ c }: { c: Ctx }) {
  const p = c.shop.profile;
  return (
    <section className="relative isolate">
      <div aria-hidden className="pointer-events-none absolute -top-48 end-[-10rem] -z-10 size-[40rem] rounded-full opacity-35 blur-3xl" style={{ background: `radial-gradient(circle, ${c.a.bg}, transparent 65%)` }} />
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Header c={c} dark={false} />
        <div className="grid items-center gap-12 pt-8 pb-20 lg:grid-cols-[1fr_1fr] lg:gap-16 lg:pt-14 lg:pb-28">
          <div>
            <Reveal>
              <p className="inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-[0.12em] uppercase" style={{ background: `color-mix(in srgb, ${c.a.bg} 22%, transparent)`, color: c.a.strong }}>{c.s.eyebrow}</p>
            </Reveal>
            <Reveal delay={0.08}>
              <h1 className="font-display mt-5 text-[2.6rem] leading-[1.06] font-semibold tracking-tight text-balance [overflow-wrap:anywhere] sm:text-6xl">{c.shop.name}</h1>
            </Reveal>
            <Reveal delay={0.12}><RatingLine c={c} className="mt-4" /></Reveal>
            <Reveal delay={0.16}><p className="mt-6 max-w-xl text-lg leading-relaxed whitespace-pre-line text-muted [overflow-wrap:anywhere]">{p.about || c.s.heroSub}</p></Reveal>
            <Reveal delay={0.24} className="mt-9 flex flex-wrap items-center gap-3"><Ctas c={c} dark={false} /></Reveal>
            <Reveal delay={0.32}><Facts c={c} className="mt-7 text-muted" /></Reveal>
          </div>
          <Reveal delay={0.15} className="space-y-5">
            {c.hero && (
              <div className="relative aspect-[4/3] overflow-hidden rounded-[2.25rem] p-2 ring-1" style={{ background: 'var(--surface)', boxShadow: 'var(--sh-lg)', ['--tw-ring-color' as string]: 'var(--border)' }}>
                <Img img={c.hero} priority className="size-full rounded-[1.75rem] object-cover" />
              </div>
            )}
            <div className="max-w-md">
              <LiveTicketDemo locale={c.locale} t={c.t} light={{ accent: c.a.bg, strong: c.a.strong }} />
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/** Vitrine: the picture fills the top of the page like a shop window, the name over it. */
function VitrineHero({ c }: { c: Ctx }) {
  const p = c.shop.profile;
  return (
    <section className="relative isolate text-white" style={{ background: INK }}>
      {c.hero ? (
        <Img img={c.hero} priority className="absolute inset-0 -z-20 size-full object-cover" />
      ) : (
        <div aria-hidden className="absolute inset-0 -z-20" style={{ background: `radial-gradient(70% 60% at 50% 20%, color-mix(in srgb, ${c.a.bg} 45%, transparent), transparent 70%), ${INK}` }} />
      )}
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `linear-gradient(180deg, rgb(7 11 36 / 0.55) 0%, rgb(7 11 36 / 0.35) 40%, ${INK} 100%)` }} />
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Header c={c} dark />
        <div className="mx-auto flex min-h-[68vh] max-w-3xl flex-col items-center justify-center pt-10 pb-24 text-center lg:min-h-[74vh]">
          <Reveal><p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: c.a.bg }}>{c.s.eyebrow}</p></Reveal>
          <Reveal delay={0.08}>
            <h1 className="font-display mt-5 text-5xl leading-[1.02] font-semibold tracking-tight text-balance [overflow-wrap:anywhere] sm:text-7xl lg:text-[5.4rem]">{c.shop.name}</h1>
          </Reveal>
          <Reveal delay={0.12}><RatingLine c={c} className="mt-5 justify-center text-white/90" /></Reveal>
          <Reveal delay={0.16}><p className="mt-6 max-w-2xl text-lg leading-relaxed whitespace-pre-line text-white/80 [overflow-wrap:anywhere]">{p.about || c.s.heroSub}</p></Reveal>
          <Reveal delay={0.24} className="mt-9 flex flex-wrap items-center justify-center gap-3"><Ctas c={c} dark /></Reveal>
          <Reveal delay={0.32}><Facts c={c} className="mt-7 justify-center text-white/70" /></Reveal>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- sections

function Trust({ c }: { c: Ctx }) {
  return (
    <section className="mx-auto max-w-7xl px-5 pt-16 sm:px-8 lg:pt-24" aria-label={c.s.eyebrow}>
      <ul className={`grid gap-4 sm:grid-cols-2 ${c.trust.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {c.trust.map(({ Icon, t: title, d }, i) => (
          <Reveal as="li" key={title} delay={i * 0.06} className="glass-solid flex items-center gap-4 p-5">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl" style={{ background: `color-mix(in srgb, ${c.a.bg} 22%, transparent)`, color: c.a.strong }}>
              <Icon aria-hidden className="size-6" />
            </span>
            <span className="min-w-0">
              <span className="font-display block text-lg font-semibold tracking-tight">{title}</span>
              <span className="block text-sm text-muted">{d}</span>
            </span>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

function SectionTitle({ eyebrow, title, color, light = true }: { eyebrow: string; title: string; color: string; light?: boolean }) {
  return (
    <Reveal className="max-w-2xl">
      <p className={light ? 'eyebrow' : 'text-xs font-bold tracking-[0.16em] uppercase'} style={{ color }}>{eyebrow}</p>
      <h2 className="font-display mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-[2.7rem]">{title}</h2>
    </Reveal>
  );
}

function Services({ c, variant }: { c: Ctx; variant: 'cards' | 'list' | 'board' }) {
  const prices = c.shop.profile.prices ?? [];
  const dark = variant === 'board';
  const body = () => {
    if (prices.length === 0) {
      return (
        <Reveal className={`mt-10 flex flex-wrap items-center justify-between gap-4 p-7 ${dark ? 'rounded-3xl bg-white/[0.07] ring-1 ring-white/15' : 'glass-solid'}`}>
          <p className="max-w-xl text-lg">{c.s.noPrices}</p>
          {c.hello && <a href={c.hello} target="_blank" rel="noopener noreferrer" className={accentBtn} style={accentStyle(c)}><MessageCircle aria-hidden className="size-5" /> {c.s.whatsapp}</a>}
        </Reveal>
      );
    }
    if (variant === 'board') {
      // A price board, like the one hanging behind the counter: name, dotted leader, price.
      return (
        <ul className="mt-12 grid gap-x-14 gap-y-1 lg:grid-cols-2">
          {prices.map((x, i) => {
            const ask = c.quote(x.label);
            return (
              <Reveal as="li" key={x.label} delay={(i % 6) * 0.04} className="group">
                <a href={ask ?? undefined} target="_blank" rel="noopener noreferrer" className="flex items-baseline gap-3 py-4" title={ask ? c.s.askQuote : undefined}>
                  <span className="font-display text-lg font-semibold [overflow-wrap:anywhere] group-hover:underline">{x.label}</span>
                  <span aria-hidden className="mb-1.5 min-w-6 flex-1 border-b-2 border-dotted border-white/25" />
                  <span className="font-display shrink-0 text-xl font-semibold tabular-nums" style={{ color: c.a.bg }}>{c.money(x.price)}</span>
                </a>
              </Reveal>
            );
          })}
        </ul>
      );
    }
    if (variant === 'list') {
      return (
        <ul className="glass-solid mt-12 divide-y overflow-hidden" style={{ ['--tw-divide-color' as string]: 'var(--border)' }}>
          {prices.map((x, i) => {
            const Icon = iconFor(x.label);
            const ask = c.quote(x.label);
            return (
              <Reveal as="li" key={x.label} delay={(i % 6) * 0.04} className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl" style={{ background: `color-mix(in srgb, ${c.a.bg} 22%, transparent)`, color: c.a.strong }}><Icon aria-hidden className="size-5" /></span>
                <span className="font-display min-w-0 flex-1 text-lg font-semibold [overflow-wrap:anywhere]">{x.label}</span>
                <span className="font-display text-xl font-semibold tabular-nums" style={{ color: c.a.strong }}>{c.money(x.price)}</span>
                {ask && <a href={ask} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm w-full sm:w-auto">{c.s.askQuote}</a>}
              </Reveal>
            );
          })}
        </ul>
      );
    }
    return (
      <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {prices.map((x, i) => {
          const Icon = iconFor(x.label);
          const ask = c.quote(x.label);
          const hero = i === 0;
          return (
            <Reveal as="li" key={x.label} delay={(i % 3) * 0.08} className={`flex flex-col rounded-3xl p-7 ${hero ? 'bg-[linear-gradient(150deg,#0b1240,#17267f)] text-white shadow-[0_30px_60px_-24px_rgb(11_18_64_/_0.7)]' : 'glass-solid'}`}>
              <span className="grid size-12 place-items-center rounded-2xl" style={hero ? { background: c.a.bg, color: c.a.ink } : { background: `color-mix(in srgb, ${c.a.bg} 22%, transparent)`, color: c.a.strong }}>
                <Icon aria-hidden className="size-6" />
              </span>
              <h3 className="font-display mt-5 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{x.label}</h3>
              <p className="font-display mt-2 text-3xl font-semibold tabular-nums" style={{ color: hero ? c.a.bg : c.a.strong }}>{c.money(x.price)}</p>
              {ask && (
                <a href={ask} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex min-h-11 items-center gap-2 self-start text-sm font-bold" style={{ color: hero ? '#fff' : c.a.strong }}>
                  {c.s.askQuote} <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
                </a>
              )}
            </Reveal>
          );
        })}
      </ul>
    );
  };
  return (
    <section id="tarifs" className={`scroll-mt-8 ${dark ? 'mt-20 text-white' : ''}`} style={dark ? { background: INK } : undefined}>
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <SectionTitle eyebrow={c.s.servicesEyebrow} title={c.s.servicesTitle} color={dark ? c.a.bg : c.a.strong} light={!dark} />
        {body()}
        {prices.length > 0 && <p className={`mt-6 text-sm ${dark ? 'text-white/55' : 'text-muted'}`}>{c.s.pricesNote}</p>}
      </div>
    </section>
  );
}

const stepText = (c: Ctx, i: number, d: string) => (i === 2 && c.shop.warrantyDays > 0 ? `${d} (${fill(c.s.trustWarranty, { n: c.shop.warrantyDays })})` : d);

/** Steps over the workbench photo (atelier, vitrine). */
function StepsPhoto({ c }: { c: Ctx }) {
  return (
    <section className="relative isolate overflow-hidden text-white" style={{ background: INK }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/photos/bench-microscope.jpg" alt="" width={1500} height={1000} loading="lazy" decoding="async" className="absolute inset-0 -z-20 size-full object-cover opacity-55" />
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `linear-gradient(180deg, ${INK} 0%, rgb(7 11 36 / 0.5) 45%, ${INK} 100%)` }} />
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <SectionTitle eyebrow={c.s.stepsEyebrow} title={c.s.stepsTitle} color={c.a.bg} light={false} />
        <ol className="mt-14 grid gap-5 lg:grid-cols-3">
          {c.s.steps.map((step, i) => (
            <Reveal as="li" key={step.t} delay={i * 0.1} className="rounded-3xl bg-white/[0.07] p-7 ring-1 ring-white/15 backdrop-blur-md">
              <span className="font-display text-5xl font-semibold tabular-nums" style={{ color: c.a.bg }}>{i + 1}</span>
              <h3 className="font-display mt-4 text-xl font-semibold tracking-tight">{step.t}</h3>
              <p className="mt-2 leading-relaxed text-white/70">{stepText(c, i, step.d)}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Steps on a light line (lumière). */
function StepsLine({ c }: { c: Ctx }) {
  return (
    <section className="mx-auto max-w-7xl px-5 pb-24 sm:px-8 lg:pb-32">
      <SectionTitle eyebrow={c.s.stepsEyebrow} title={c.s.stepsTitle} color={c.a.strong} />
      <ol className="relative mt-14 grid gap-10 lg:grid-cols-3 lg:gap-8">
        <span aria-hidden className="absolute start-6 top-6 hidden h-0.5 w-[calc(100%-3rem)] lg:block" style={{ background: `linear-gradient(90deg, ${c.a.bg}, transparent)` }} />
        {c.s.steps.map((step, i) => (
          <Reveal as="li" key={step.t} delay={i * 0.1} className="relative">
            <span className="font-display relative grid size-12 place-items-center rounded-full text-xl font-semibold" style={{ background: c.a.bg, color: c.a.ink, boxShadow: '0 0 0 8px var(--bg)' }}>{i + 1}</span>
            <h3 className="font-display mt-5 text-xl font-semibold tracking-tight">{step.t}</h3>
            <p className="mt-2 leading-relaxed text-muted">{stepText(c, i, step.d)}</p>
          </Reveal>
        ))}
      </ol>
    </section>
  );
}

function Reviews({ c }: { c: Ctx }) {
  if (c.shop.reviews.length === 0) return null;
  const month = new Intl.DateTimeFormat(c.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <section className="mx-auto max-w-7xl px-5 pt-24 sm:px-8 lg:pt-32" aria-labelledby="reviews-h">
      <Reveal className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="eyebrow" style={{ color: c.a.strong }}>{c.s.reviewsEyebrow}</p>
          <h2 id="reviews-h" className="font-display mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">{c.s.reviewsTitle}</h2>
        </div>
        {c.rating !== null && (
          <p className="flex items-center gap-2 text-lg font-semibold">
            <span className="font-display text-4xl tabular-nums">{c.rating.toFixed(1)}</span>
            <span><Stars value={c.rating} color={c.a.bg} size="size-5" /><span className="block text-sm font-medium text-muted">{fill(c.s.rating, { rating: c.rating.toFixed(1), n: c.shop.reviewsCount })}</span></span>
          </p>
        )}
      </Reveal>
      <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {c.shop.reviews.slice(0, 9).map((r, i) => (
          <Reveal as="li" key={i} delay={(i % 3) * 0.06} className="glass-solid flex flex-col p-6">
            <span role="img" aria-label={fill(c.t.track.star, { n: r.rating })}><Stars value={r.rating} color={c.a.bg} /></span>
            {r.comment && <p className="mt-3 flex-1 leading-relaxed [overflow-wrap:anywhere]">“{r.comment}”</p>}
            <p className="mt-4 text-sm text-muted">{month.format(new Date(`${r.month}-01T00:00:00Z`))}</p>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

function Visit({ c }: { c: Ctx }) {
  const p = c.shop.profile;
  if (!p.address && !p.hours && !c.maps && !c.wa) return null;
  return (
    <section className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32" aria-labelledby="visit-h">
      <div className={`grid items-center gap-12 ${c.place ? 'lg:grid-cols-[1.1fr_0.9fr]' : ''}`}>
        <div>
          <Reveal>
            <p className="eyebrow" style={{ color: c.a.strong }}>{c.s.visitEyebrow}</p>
            <h2 id="visit-h" className="font-display mt-3 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">{c.s.visitTitle}</h2>
          </Reveal>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {p.address && (
              <Reveal className="glass-solid p-6">
                <h3 className="eyebrow flex items-center gap-1.5"><MapPin aria-hidden className="size-4" /> {c.s.address}</h3>
                <p className="mt-2 text-lg whitespace-pre-line [overflow-wrap:anywhere]">{p.address}</p>
              </Reveal>
            )}
            {p.hours && (
              <Reveal delay={0.06} className="glass-solid p-6">
                <h3 className="eyebrow flex items-center gap-1.5"><Clock aria-hidden className="size-4" /> {c.s.hours}</h3>
                <p className="mt-2 text-lg whitespace-pre-line [overflow-wrap:anywhere]">{p.hours}</p>
              </Reveal>
            )}
          </div>
          <Reveal delay={0.1} className="mt-6 flex flex-wrap gap-3">
            {c.maps && <a href={c.maps} target="_blank" rel="noopener noreferrer" className={accentBtn} style={accentStyle(c)}><Navigation aria-hidden className="size-5" /> {c.s.map}</a>}
            {c.wa && <a href={`tel:${c.wa}`} className="btn btn-ghost"><Phone aria-hidden className="size-5" /> <bdi dir="ltr">{c.wa}</bdi></a>}
          </Reveal>
        </div>
        {c.place && (
          <Reveal delay={0.1}>
            <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] lg:aspect-[4/5]" style={{ boxShadow: 'var(--sh-lg)' }}>
              <Img img={c.place} className="size-full object-cover" />
            </div>
          </Reveal>
        )}
      </div>
    </section>
  );
}

function Final({ c, light }: { c: Ctx; light: boolean }) {
  if (!c.hello) return null;
  return (
    <section className="px-5 pb-20 sm:px-8">
      <Reveal className={`relative isolate mx-auto max-w-6xl overflow-hidden rounded-[2.25rem] px-6 py-16 text-center sm:px-14 sm:py-24 ${light ? '' : 'text-white'}`}>
        {light ? (
          <div aria-hidden className="absolute inset-0 -z-20" style={{ background: `linear-gradient(150deg, ${c.a.bg}, color-mix(in srgb, ${c.a.bg} 55%, white))` }} />
        ) : (
          <>
            <div aria-hidden className="absolute inset-0 -z-20" style={{ background: 'linear-gradient(150deg,#0b1240 0%,#14206f 55%,#0a2a63 100%)' }} />
            <div aria-hidden className="drift absolute -top-32 start-1/2 -z-10 size-[30rem] -translate-x-1/2 rounded-full opacity-45 blur-3xl" style={{ background: `radial-gradient(circle, ${c.a.bg}, transparent 65%)` }} />
          </>
        )}
        <h2 className="font-display mx-auto max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl" style={light ? { color: c.a.ink } : undefined}>{c.s.finalTitle}</h2>
        <p className="mx-auto mt-5 max-w-xl text-lg" style={{ color: light ? c.a.ink : 'rgb(255 255 255 / 0.72)', opacity: light ? 0.85 : 1 }}>{c.s.finalSub}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <a href={c.hello} target="_blank" rel="noopener noreferrer" className={accentBtn} style={light ? { background: c.a.ink, color: '#fff' } : accentStyle(c)}>
            <MessageCircle aria-hidden className="size-5" /> {c.s.whatsapp} <ArrowRight aria-hidden className="size-5 rtl:rotate-180" />
          </a>
          {c.wa && (
            <a href={`tel:${c.wa}`} className={light ? 'btn bg-white/50 ring-1 ring-black/10 hover:bg-white/70' : glassDark} style={light ? { color: c.a.ink } : undefined}>
              <Phone aria-hidden className="size-5" /> {c.s.call}
            </a>
          )}
        </div>
      </Reveal>
    </section>
  );
}

function Footer({ c }: { c: Ctx }) {
  return (
    <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 pb-10 text-sm text-muted sm:px-8">
      <span>© {new Date().getFullYear()} {c.shop.name}</span>
      <Link href={`/${c.locale}`} className="inline-flex min-h-11 items-center hover:text-fg">{c.s.poweredBy}</Link>
    </footer>
  );
}

/** Phones: the two actions always under the thumb. */
function MobileBar({ c }: { c: Ctx }) {
  if (!c.wa) return null;
  return (
    <div className="glass fixed inset-x-3 bottom-3 z-30 grid grid-cols-2 gap-2 p-2 sm:hidden" style={{ borderRadius: '1.25rem', marginBottom: 'env(safe-area-inset-bottom)' }}>
      <a href={c.hello ?? '#'} target="_blank" rel="noopener noreferrer" className={`${accentBtn} min-h-12`} style={accentStyle(c)}>
        <MessageCircle aria-hidden className="size-5" /> {c.s.waShort}
      </a>
      <a href={`tel:${c.wa}`} className="btn btn-ghost min-h-12">
        <Phone aria-hidden className="size-5" /> {c.s.call}
      </a>
    </div>
  );
}
