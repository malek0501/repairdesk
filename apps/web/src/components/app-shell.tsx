'use client';

import { BarChart3, CreditCard, History, LayoutGrid, LogOut, Package, Plus, Menu, Settings, ShoppingBag, TriangleAlert, Users, Wrench, X, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import type { Subscription } from '@/lib/api';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { LocaleSwitcher } from './locale-switcher';

interface Props {
  locale: Locale;
  t: Dict;
  shopName: string;
  userName: string;
  isOwner: boolean;
  /** Owner or manager: may see the team performance page. */
  canReports: boolean;
  subscription: Subscription;
  /** The stock module is on: show the Stock screen in the menu. */
  showStock?: boolean;
  /** The online orders module is on, and how many new orders wait for an answer. */
  showOrders?: boolean;
  newOrders?: number;
  children: React.ReactNode;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

function Avatar({ name, size = 'size-10' }: { name: string; size?: string }) {
  return (
    <span className={`${size} grid shrink-0 place-items-center rounded-xl text-sm font-bold text-white`} style={{ background: 'var(--grad)' }} aria-hidden>
      {initials(name) || '?'}
    </span>
  );
}

export function AppShell({ locale, t, shopName, userName, isOwner, canReports, subscription, showStock = false, showOrders = false, newOrders = 0, children }: Props) {
  const pathname = usePathname();
  const uid = useId();
  const active = (href: string) => pathname === href || pathname.startsWith(href + '/');

  const nav: Array<NavItem> = [
    { href: `/${locale}/board`, label: t.nav.board, Icon: LayoutGrid },
    { href: `/${locale}/history`, label: t.nav.history, Icon: History },
    { href: `/${locale}/customers`, label: t.nav.customers, Icon: Users },
    ...(canReports ? [{ href: `/${locale}/performance`, label: t.nav.performance, short: t.nav.performanceShort, Icon: BarChart3 }] : []),
    ...(showOrders ? [{ href: `/${locale}/orders`, label: t.nav.orders, Icon: ShoppingBag, badge: newOrders }] : []),
    ...(showStock ? [{ href: `/${locale}/stock`, label: t.nav.stock, Icon: Package }] : []),
    { href: `/${locale}/settings`, label: t.nav.settings, Icon: Settings },
    ...(isOwner ? [{ href: `/${locale}/billing`, label: t.billing.nav, Icon: CreditCard }] : []),
  ];
  const newHref = `/${locale}/new`;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[18.5rem_1fr]">
      {/* ───────── Desktop: floating glass sidebar (on the start side, so it mirrors in Arabic) ───────── */}
      <aside className="sticky top-0 hidden h-dvh p-4 lg:block">
        <div className="glass flex h-full flex-col p-4">
          <div className="flex items-center gap-2.5 px-2 pt-1 text-lg font-bold">
            <span className="grid size-10 place-items-center rounded-xl text-white" style={{ background: 'var(--grad)', boxShadow: 'var(--glow)' }}>
              <Wrench aria-hidden className="size-5" />
            </span>
            <span className="font-display tracking-tight">{t.appName}</span>
          </div>

          <Link href={newHref} className="btn btn-primary mt-7 w-full">
            <Plus aria-hidden className="size-5" strokeWidth={2.6} /> {t.nav.newRepair}
          </Link>

          <nav aria-label="Main" className="mt-6 flex flex-col gap-1">
            {nav.map(({ href, label, Icon, badge }) => (
              <Link
                key={href}
                href={href}
                aria-current={active(href) ? 'page' : undefined}
                className={`relative flex min-h-12 items-center gap-3 rounded-2xl px-4 font-semibold transition-colors ${active(href) ? 'text-primary' : 'text-muted hover:text-fg'}`}
              >
                {active(href) && (
                  <motion.span layoutId={`${uid}-pill`} className="absolute inset-0 rounded-2xl bg-primary-soft" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
                )}
                <Icon aria-hidden className="relative size-5" />
                <span className="relative">{label}</span>
                {badge ? <span className="relative ms-auto rounded-full px-2 py-0.5 text-xs font-bold text-white tabular-nums" style={{ background: 'var(--danger)' }}>{badge}</span> : null}
              </Link>
            ))}
          </nav>

          <div className="mt-auto space-y-3 pt-4">
            <LocaleSwitcher current={locale} />
            <div className="flex items-center gap-3 rounded-2xl p-2" style={{ background: 'var(--surface-2)' }}>
              <Avatar name={shopName} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{shopName}</p>
                <p className="truncate text-xs text-muted">{userName}</p>
              </div>
              <a href={`/${locale}/logout`} aria-label={t.nav.logout} title={t.nav.logout} className="grid size-10 place-items-center rounded-xl text-muted transition-colors hover:bg-surface hover:text-fg">
                <LogOut aria-hidden className="size-5 rtl:-scale-x-100" />
              </a>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col pb-32 lg:pb-0">
        {/* ───────── Mobile top bar ───────── */}
        <header className="glass sticky top-3 z-20 mx-3 mt-3 flex items-center justify-between gap-2 py-2 ps-3 pe-2 lg:hidden" style={{ borderRadius: '1.25rem' }}>
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={shopName} size="size-10" />
            <p className="truncate font-display text-sm font-semibold max-[359px]:hidden">{shopName}</p>
          </div>
          {/* Only the screens used all day stay in the bar; the rest is one tap away in the menu (every target 44 px). */}
          <div className="flex shrink-0 items-center gap-1">
            {showOrders && (
              <Link href={`/${locale}/orders`} aria-label={newOrders ? `${t.nav.orders} (${newOrders})` : t.nav.orders} aria-current={active(`/${locale}/orders`) ? 'page' : undefined} className="relative grid size-11 place-items-center rounded-xl text-muted hover:text-fg aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary">
                <ShoppingBag aria-hidden className="size-5" />
                {newOrders > 0 && <span aria-hidden className="absolute end-0.5 top-0.5 grid min-w-5 place-items-center rounded-full px-1 text-[0.65rem] font-bold text-white" style={{ background: 'var(--danger)' }}>{newOrders}</span>}
              </Link>
            )}
            {showStock && (
              <Link href={`/${locale}/stock`} aria-label={t.nav.stock} aria-current={active(`/${locale}/stock`) ? 'page' : undefined} className="grid size-11 place-items-center rounded-xl text-muted hover:text-fg aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary">
                <Package aria-hidden className="size-5" />
              </Link>
            )}
            <MobileMenu locale={locale} t={t} userName={userName} isOwner={isOwner} />
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 pt-5 sm:px-6 lg:px-8 lg:pt-8">
          <SubscriptionBanner locale={locale} t={t} sub={subscription} isOwner={isOwner} />
          {children}
        </main>
      </div>

      {/* ───────── Mobile: floating dock, thumb-reachable, with the main action lifted in the middle ───────── */}
      <nav aria-label="Main" className="glass fixed inset-x-4 bottom-4 z-30 grid h-[4.25rem] grid-cols-5 items-center px-1 lg:hidden" style={{ borderRadius: '1.75rem' }}>
        <DockLink item={nav[0]} isActive={active(nav[0].href)} uid={uid} />
        <DockLink item={nav[1]} isActive={active(nav[1].href)} uid={uid} />
        <Link
          href={newHref}
          aria-label={t.nav.newRepair}
          aria-current={active(newHref) ? 'page' : undefined}
          className="btn btn-primary mx-auto -mt-9 size-16 min-h-0 rounded-full p-0"
          style={{ boxShadow: `0 0 0 6px var(--bg), var(--glow)` }}
        >
          <Plus aria-hidden className="size-8" strokeWidth={2.6} />
        </Link>
        <DockLink item={nav[2]} isActive={active(nav[2].href)} uid={uid} />
        <DockLink item={nav[3]} isActive={active(nav[3].href)} uid={uid} />
      </nav>
    </div>
  );
}

/** Phone: language, subscription, settings and log out behind one button, as full-width 44 px rows. */
function MobileMenu({ locale, t, userName, isOwner }: { locale: Locale; t: Dict; userName: string; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const row = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold hover:bg-[var(--surface-2)]';
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={t.nav.menu} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} className="grid size-11 place-items-center rounded-xl text-muted hover:text-fg" style={open ? { background: 'var(--surface-2)' } : undefined}>
        {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
      </button>
      {open && (
        <div role="menu" className="absolute end-0 top-14 z-40 w-64 rounded-2xl border p-2 shadow-2xl" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
          <p className="truncate px-3 pt-1 pb-2 text-xs text-muted">{userName}</p>
          <div className="px-1 pb-2"><LocaleSwitcher current={locale} /></div>
          {isOwner && (
            <Link role="menuitem" href={`/${locale}/billing`} className={row}><CreditCard aria-hidden className="size-5 text-muted" /> {t.billing.nav}</Link>
          )}
          <Link role="menuitem" href={`/${locale}/settings`} className={row}><Settings aria-hidden className="size-5 text-muted" /> {t.nav.settings}</Link>
          <a role="menuitem" href={`/${locale}/logout`} className={row} style={{ color: 'var(--danger)' }}><LogOut aria-hidden className="size-5 rtl:-scale-x-100" /> {t.nav.logout}</a>
        </div>
      )}
    </div>
  );
}

interface NavItem {
  href: string;
  label: string;
  /** Shorter label for the narrow mobile dock (the full one stays as the accessible name). */
  short?: string;
  Icon: LucideIcon;
  /** A count shown next to the label (new orders). */
  badge?: number;
}

function DockLink({ item, isActive, uid }: { item: NavItem; isActive: boolean; uid: string }) {
  const { href, label, short, Icon } = item;
  return (
    <Link href={href} aria-label={short ? label : undefined} aria-current={isActive ? 'page' : undefined} className={`relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold ${isActive ? 'text-primary' : 'text-muted'}`}>
      {isActive && <motion.span layoutId={`${uid}-dock`} className="absolute inset-x-2 inset-y-1 rounded-2xl bg-primary-soft" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
      <Icon aria-hidden className="relative size-6" strokeWidth={isActive ? 2.4 : 2} />
      <span className="relative max-w-full truncate px-1" aria-hidden={short ? true : undefined}>{short ?? label}</span>
    </Link>
  );
}

/** Tells the shop, in plain words, where it stands. Silent while everything is fine (and for a trial with plenty of time left). */
function SubscriptionBanner({ locale, t, sub, isOwner }: { locale: Locale; t: Dict; sub: Subscription; isOwner: boolean }) {
  const b = t.billing.banner;
  const date = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso)) : '');
  let text: string | null = null;
  if (sub.state === 'trial' && sub.daysLeft <= 7) text = fill(b.trialEnding, { n: Math.max(sub.daysLeft, 0) });
  else if (sub.state === 'past_due') text = fill(b.pastDue, { date: date(sub.graceEnds) });
  else if (sub.state === 'read_only') text = b.readOnly;
  else if (sub.state === 'suspended') text = b.suspended;
  if (!text) return null;
  const hard = sub.readOnly;
  return (
    <div role={hard ? 'alert' : 'status'} className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-4 py-3 text-sm font-semibold" style={{ background: hard ? 'rgb(200 30 60 / 0.1)' : 'rgb(217 119 6 / 0.12)', color: hard ? 'var(--danger)' : '#92400e' }}>
      <TriangleAlert aria-hidden className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      {isOwner ? (
        <Link href={`/${locale}/billing`} className="underline underline-offset-4">{b.manage}</Link>
      ) : (
        <span className="font-medium opacity-80">{b.ownerHint}</span>
      )}
    </div>
  );
}
