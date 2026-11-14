'use client';

import { canTransition, TICKET_STATUSES, type TicketStatus } from '@repairdesk/shared';
import { AlertCircle, AlertTriangle, ArrowRight, BellRing, CalendarClock, Hourglass, Package, CheckCircle2, Clock, Phone, Plus, Search, Wrench } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { moveTicket } from '@/app/actions/tickets';
import type { Board, TicketCard } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { dayOf, daysBetween, dueState, pickupReminder } from '@/lib/dates';

/** What needs attention on a card: late / due today (promised date), or a ready device to remind the customer about. */
type Flag = 'late' | 'today' | 'remind' | 'stuck' | null;
const FLAGS = ['late', 'today', 'remind', 'stuck'] as const;
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { StatusBadge } from './status-badge';

type Cols = Board['columns'];

const COLUMNS = TICKET_STATUSES.filter((s) => s !== 'picked_up' && s !== 'cancelled');
// The single most likely next step for each stage: one tap instead of a menu.
const NEXT: Record<string, string> = {
  received: 'diagnosed',
  diagnosed: 'repairing',
  awaiting_approval: 'repairing',
  awaiting_parts: 'repairing',
  repairing: 'ready',
  ready: 'picked_up',
};
// How far along the repair is, for the card's progress strip.
const PROGRESS: Record<string, number> = { received: 0, diagnosed: 1, awaiting_approval: 1, awaiting_parts: 2, repairing: 2, ready: 3 };

/** Moves a card between columns in local state. Used for the instant (optimistic) update. */
function applyMove(cols: Cols, ticket: TicketCard, to: string): Cols {
  const from = ticket.status;
  const out: Cols = { ...cols };
  out[from] = { count: Math.max(0, (cols[from]?.count ?? 1) - 1), items: (cols[from]?.items ?? []).filter((i) => i.id !== ticket.id) };
  if (COLUMNS.includes(to as (typeof COLUMNS)[number])) {
    const now = new Date().toISOString();
    const moved = { ...ticket, status: to, updated_at: now, status_at: now, ...(to === 'ready' ? { ready_at: now, reminders_sent: 0 } : {}) };
    out[to] = { count: (cols[to]?.count ?? 0) + 1, items: [moved, ...(cols[to]?.items ?? [])] };
  }
  return out;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

function Progress({ status }: { status: string }) {
  const at = PROGRESS[status] ?? 0;
  return (
    <div className="flex gap-1" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--surface-2)' }}>
          <motion.span
            className="block h-full rounded-full"
            style={{ background: status === 'ready' ? 'linear-gradient(90deg,#34d399,#10b981)' : 'var(--grad)', originX: 0 }}
            initial={false}
            animate={{ scaleX: i <= at ? 1 : 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          />
        </span>
      ))}
    </div>
  );
}

function TimeAgo({ iso, locale }: { iso: string; locale: Locale }) {
  const [text, setText] = useState('');
  useEffect(() => {
    const diff = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
    const abs = Math.abs(diff);
    setText(abs < 60 ? rtf.format(diff, 'minute') : abs < 1440 ? rtf.format(Math.round(diff / 60), 'hour') : rtf.format(Math.round(diff / 1440), 'day'));
  }, [iso, locale]);
  return <time dateTime={iso} className="text-xs text-muted">{text}</time>;
}

const QUOTE_TONE: Record<string, React.CSSProperties> = {
  pending: { background: 'var(--st-awaiting_approval-bg)', color: 'var(--st-awaiting_approval-fg)' },
  accepted: { background: 'var(--st-ready-bg)', color: 'var(--st-ready-fg)' },
  declined: { background: 'var(--st-cancelled-bg)', color: 'var(--st-cancelled-fg)' },
  expired: { background: 'var(--surface-2)', color: 'var(--muted)' },
};

const FLAG_TONE: Record<Exclude<Flag, null>, React.CSSProperties> = {
  late: { background: 'color-mix(in srgb, var(--danger) 14%, transparent)', color: 'var(--danger)' },
  today: { background: 'var(--st-awaiting_approval-bg)', color: 'var(--st-awaiting_approval-fg)' },
  remind: { background: 'var(--primary-soft)', color: 'var(--primary)' },
  stuck: { background: 'var(--surface-2)', color: 'var(--fg)' },
};
const FLAG_ICON = { late: AlertTriangle, today: CalendarClock, remind: BellRing, stuck: Hourglass } as const;

function FlagBadge({ flag, t }: { flag: Flag; t: Dict }) {
  if (!flag) return null;
  const Icon = FLAG_ICON[flag];
  return (
    <p className="mt-2 me-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold" style={FLAG_TONE[flag]}>
      <Icon aria-hidden className="size-3.5" /> {flag === 'late' ? t.board.late : flag === 'today' ? t.board.dueToday : flag === 'remind' ? t.board.remind : t.board.stuck}
    </p>
  );
}

function Card({ ticket, flag, waitingDays, locale, t, currency, onAdvance, onDragging }: { ticket: TicketCard; flag: Flag; waitingDays: number | null; locale: Locale; t: Dict; currency: string; onAdvance: (t: TicketCard) => void; onDragging: (t: TicketCard | null) => void }) {
  const next = NEXT[ticket.status];
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const start = (e: DragEvent) => {
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', ticket.id); // Firefox only starts a drag when some data is set
      }
      // Next tick: the browser takes its drag picture first, then the other columns light up
      setTimeout(() => onDragging(ticket), 0);
    };
    const end = () => onDragging(null);
    el.setAttribute('draggable', 'true');
    el.addEventListener('dragstart', start);
    el.addEventListener('dragend', end);
    return () => {
      el.removeEventListener('dragstart', start);
      el.removeEventListener('dragend', end);
    };
  }, [ticket, onDragging]);
  const ready = ticket.status === 'ready';
  return (
    <motion.li
      ref={ref}
      layout="position"
      layoutId={ticket.id}
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.16 } }}
      whileHover={{ y: -3 }}
      className="glass group relative p-4 lg:cursor-grab lg:active:cursor-grabbing"
      style={{ borderRadius: '1.25rem' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded-lg px-2 py-0.5 text-xs font-bold tabular-nums" style={{ background: 'var(--surface-2)' }}>#{ticket.number}</span>
            <TimeAgo iso={ticket.updated_at} locale={locale} />
          </div>
          <Link href={`/${locale}/tickets/${ticket.id}`} draggable={false} className="font-display mt-2 block truncate text-[1.05rem] leading-snug font-semibold tracking-tight after:absolute after:inset-0 after:content-[''] hover:text-primary">
            {ticket.brand} {ticket.model}
          </Link>
        </div>
        {ticket.estimate_amount !== null && (
          <p className="shrink-0 rounded-xl px-2.5 py-1 text-sm font-bold tabular-nums" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
            {formatMoney(ticket.estimate_amount, currency, locale)}
          </p>
        )}
      </div>

      <FlagBadge flag={flag} t={t} />
      {ticket.parts_waiting > 0 && (
        <p className="mt-2 me-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--st-awaiting_parts-bg)', color: 'var(--st-awaiting_parts-fg)' }}>
          <Package aria-hidden className="size-3.5" /> {t.board.partAwaited}
        </p>
      )}
      {waitingDays !== null && waitingDays > 0 && (
        <p className="mt-2 me-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--surface-2)' }}>
          <Clock aria-hidden className="size-3.5" /> {fill(t.board.waitingDays, { n: waitingDays })}
        </p>
      )}
      {ticket.quote_status && ticket.quote_status !== 'withdrawn' && (
        <p className="mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-bold" style={QUOTE_TONE[ticket.quote_status]}>{t.quote.badge[ticket.quote_status]}</p>
      )}
      <p className="mt-2 line-clamp-2 text-sm text-muted">{ticket.problem}</p>
      {ticket.assigned_name && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted">
          <Wrench aria-hidden className="size-3.5" /> <span className="truncate">{ticket.assigned_name}</span>
        </p>
      )}
      <div className="mt-3"><Progress status={ticket.status} /></div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold" style={{ background: 'var(--surface-2)' }} aria-hidden>
            {initials(ticket.customer_name)}
          </span>
          <span className="truncate text-sm font-semibold">{ticket.customer_name}</span>
        </div>
        <a
          href={`tel:${ticket.customer_phone}`}
          draggable={false}
          aria-label={`${ticket.customer_name} ${ticket.customer_phone}`}
          className="relative z-10 grid size-11 shrink-0 place-items-center rounded-full text-primary transition-colors hover:bg-primary-soft"
        >
          <Phone aria-hidden className="size-[1.15rem]" />
        </a>
      </div>

      {next && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => onAdvance(ticket)}
          className={`btn btn-sm relative z-10 mt-3 w-full ${ready ? '' : 'btn-primary'}`}
          style={ready ? { background: 'linear-gradient(135deg,#10b981,#059669)', color: '#fff', boxShadow: '0 10px 24px -8px rgb(16 185 129 / .6)' } : undefined}
        >
          {t.actions[ticket.status]}
          <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
        </motion.button>
      )}
    </motion.li>
  );
}

function EmptyColumn({ t, searching }: { t: Dict; searching: boolean }) {
  if (searching) return <p className="px-2 py-3 text-center text-sm text-muted" aria-hidden>—</p>;
  return (
    <div className="rounded-2xl border border-dashed px-4 py-4 text-center" style={{ borderColor: 'var(--border-strong)' }}>
      <p className="text-sm font-semibold">{t.board.empty}</p>
      <p className="mt-0.5 text-xs text-muted">{t.board.emptyHint}</p>
    </div>
  );
}

// Accent- and case-insensitive: "ecran" finds "Écran", "karim" finds "Karim Trabelsi", "#12" or "12" finds repair 12.
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const haystack = (tk: TicketCard) => norm(`#${tk.number} ${tk.brand} ${tk.model} ${tk.problem} ${tk.customer_name} ${tk.customer_phone}`);

function Stat({ label, value, Icon, tone }: { label: string; value: number; Icon: typeof Wrench; tone: string }) {
  return (
    <div className="glass flex flex-col items-start gap-2.5 p-3.5 sm:flex-row sm:items-center sm:gap-3 sm:p-4" style={{ borderRadius: '1.25rem' }}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl sm:size-10" style={{ background: `var(--st-${tone}-bg)`, color: `var(--st-${tone}-fg)` }}>
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0">
        <motion.p key={value} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="font-display text-2xl leading-none font-semibold tabular-nums">{value}</motion.p>
        <p className="mt-1 text-xs leading-tight font-medium text-muted">{label}</p>
      </div>
    </div>
  );
}

export function BoardView({ board, locale, t, currency, reminderDays = [], stuckDays = 0 }: { board: Board; locale: Locale; t: Dict; currency: string; reminderDays?: number[]; stuckDays?: number }) {
  const uid = useId();
  const [cols, setCols] = useState<Cols>(board.columns);
  const [toast, setToast] = useState<{ id: number; text: string; error?: boolean } | null>(null);

  // Server data is the source of truth: whenever it refreshes, adopt it.
  useEffect(() => setCols(board.columns), [board]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  const count = (s: string) => cols[s]?.count ?? 0;
  const total = COLUMNS.reduce((n, s) => n + count(s), 0);
  const firstWithItems = COLUMNS.find((s) => count(s) > 0) ?? 'received';
  const [selected, setSelected] = useState<string>(firstWithItems);
  const [q, setQ] = useState('');
  const words = useMemo(() => norm(q).split(/\s+/).filter(Boolean), [q]);

  // Late / due-today flags use the device clock, read after mounting (server and browser render the same HTML).
  const [today, setToday] = useState('');
  useEffect(() => setToday(dayOf(new Date())), []);
  const waitingOf = useCallback((tk: TicketCard) => (today ? pickupReminder(tk, reminderDays, today) : null), [today, reminderDays]);
  // One flag per card, most urgent first: late, due today, to remind, then stuck (no move for `stuckDays` days).
  const dueOf = useCallback(
    (tk: TicketCard): Flag => {
      if (!today) return null;
      const due = dueState(tk.promised_at, tk.status, today);
      if (due) return due;
      if (waitingOf(tk)?.due) return 'remind';
      if (stuckDays > 0 && tk.status !== 'ready' && tk.status_at && daysBetween(dayOf(tk.status_at), today) >= stuckDays) return 'stuck';
      return null;
    },
    [today, waitingOf, stuckDays],
  );
  const [dueFilter, setDueFilter] = useState<Flag>(null);
  const dueCounts = useMemo(() => {
    const n = { late: 0, today: 0, remind: 0, stuck: 0 };
    for (const s of COLUMNS) for (const tk of cols[s]?.items ?? []) {
      const d = dueOf(tk);
      if (d) n[d]++;
    }
    return n;
  }, [cols, dueOf]);
  // The filter switches itself off once nothing is left in it (e.g. the last late repair was marked ready).
  useEffect(() => {
    if (dueFilter && dueCounts[dueFilter] === 0) setDueFilter(null);
  }, [dueFilter, dueCounts]);

  const searching = words.length > 0 || dueFilter !== null;
  const matches = useCallback(
    (tk: TicketCard) => (!dueFilter || dueOf(tk) === dueFilter) && words.every((w) => haystack(tk).includes(w)),
    [dueFilter, dueOf, words],
  );
  const hits = useMemo(() => COLUMNS.reduce((n, s) => n + (cols[s]?.items ?? []).filter(matches).length, 0), [cols, matches]);

  const stats = useMemo(
    () => ({ open: total, ready: count('ready'), waiting: count('awaiting_approval') + count('awaiting_parts') }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cols],
  );

  const [dragging, setDragging] = useState<TicketCard | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const canDrop = useCallback((to: string) => dragging !== null && dragging.status !== to && canTransition(dragging.status as TicketStatus, to as TicketStatus), [dragging]);

  const moveTo = useCallback(
    async (ticket: TicketCard, to: string) => {
      const before = cols;
      setCols(applyMove(before, ticket, to)); // instant: no waiting for the server
      setToast({ id: Date.now(), text: `#${ticket.number} → ${t.status[to]}` });
      const res = await moveTicket(locale, ticket.id, to);
      if (!res.ok) {
        setCols(before); // roll back and tell the user
        setToast({ id: Date.now(), text: res.error ?? t.board.moveFailed, error: true });
      }
    },
    [cols, locale, t],
  );
  const advance = useCallback((ticket: TicketCard) => (NEXT[ticket.status] ? moveTo(ticket, NEXT[ticket.status]) : undefined), [moveTo]);

  if (total === 0) {
    return (
      <div className="glass mx-auto mt-4 max-w-lg p-9 text-center">
        <motion.div
          className="mx-auto grid size-20 place-items-center rounded-3xl text-white"
          style={{ background: 'var(--grad)', boxShadow: 'var(--glow)' }}
          animate={{ y: [0, -6, 0], rotate: [0, -3, 3, 0] }}
          transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Wrench aria-hidden className="size-9" />
        </motion.div>
        <h2 className="font-display mt-6 text-xl font-semibold tracking-tight">{t.board.allEmpty}</h2>
        <p className="mx-auto mt-2 max-w-xs text-muted">{t.board.allEmptyHint}</p>
        <Link href={`/${locale}/new`} className="btn btn-primary mt-7">
          <Plus aria-hidden className="size-5" strokeWidth={2.6} /> {t.nav.newRepair}
        </Link>
      </div>
    );
  }

  return (
    <LayoutGroup id={uid}>
      <div className="mb-6 grid grid-cols-3 gap-2.5 sm:gap-4 lg:max-w-2xl">
        <Stat label={t.board.stats.open} value={stats.open} Icon={Wrench} tone="repairing" />
        <Stat label={t.board.stats.ready} value={stats.ready} Icon={CheckCircle2} tone="ready" />
        <Stat label={t.board.stats.waiting} value={stats.waiting} Icon={Clock} tone="awaiting_approval" />
      </div>

      <div className="relative mb-4 max-w-md">
        <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.board.search}
          aria-label={t.board.search}
          className="input ps-11"
        />
      </div>
      {FLAGS.some((d) => dueCounts[d] > 0) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {FLAGS.map((d) => {
            if (dueCounts[d] === 0) return null;
            const Icon = FLAG_ICON[d];
            const label = d === 'late' ? t.board.lateFilter : d === 'today' ? t.board.todayFilter : d === 'remind' ? t.board.remindFilter : t.board.stuckFilter;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={dueFilter === d}
                onClick={() => setDueFilter(dueFilter === d ? null : d)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition-shadow"
                style={{ ...FLAG_TONE[d], boxShadow: dueFilter === d ? '0 0 0 2px currentColor inset' : undefined }}
              >
                <Icon aria-hidden className="size-4" />
                {fill(label, { n: dueCounts[d] })}
              </button>
            );
          })}
          {dueFilter && (
            <button type="button" onClick={() => setDueFilter(null)} className="btn btn-ghost btn-sm min-h-11">{t.board.showAll}</button>
          )}
        </div>
      )}
      <p className="mb-4 hidden text-xs text-muted lg:block">{t.board.dragHint}</p>
      {words.length > 0 && hits === 0 && <p className="mb-4 text-sm font-medium text-muted" aria-live="polite">{fill(t.board.noMatch, { q })}</p>}

      {/* Phones: pick a stage with big chips. Desktop: every column is visible at once. */}
      <div role="tablist" aria-label={t.board.title} className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] lg:hidden">
        {COLUMNS.map((s) => (
          <button
            key={s}
            role="tab"
            type="button"
            aria-selected={selected === s}
            onClick={() => setSelected(s)}
            className="relative flex min-h-12 shrink-0 items-center gap-2 rounded-2xl px-3 text-sm font-semibold"
          >
            {selected === s && (
              <motion.span layoutId={`${uid}-chip`} className="glass-solid absolute inset-0" style={{ borderRadius: '1rem', boxShadow: 'var(--sh-md)' }} transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
            )}
            <span className="relative flex items-center gap-2">
              <StatusBadge status={s} label={t.status[s]} />
              <span className="tabular-nums">{searching ? (cols[s]?.items ?? []).filter(matches).length : count(s)}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="lg:flex lg:gap-5 lg:overflow-x-auto lg:pb-6">
        {COLUMNS.map((s) => {
          const raw = cols[s] ?? { count: 0, items: [] };
          const col = searching ? { count: raw.items.filter(matches).length, items: raw.items.filter(matches) } : raw;
          return (
            <section
              key={s}
              aria-label={t.status[s]}
              onDragOver={(e) => {
                if (!canDrop(s)) return;
                e.preventDefault(); // this is what allows a drop here
                e.dataTransfer.dropEffect = 'move';
                if (over !== s) setOver(s);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((cur) => (cur === s ? null : cur));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const card = dragging;
                setDragging(null);
                setOver(null);
                if (card && canDrop(s)) void moveTo(card, s);
              }}
              className={`${selected === s ? 'block' : 'hidden'} rounded-3xl transition-[opacity,box-shadow,background-color] duration-200 lg:block lg:w-80 lg:shrink-0 ${
                dragging ? (canDrop(s) ? 'lg:min-h-64 lg:p-2 lg:-m-2' : 'lg:opacity-40') : ''
              }`}
              style={dragging && canDrop(s) ? { background: over === s ? 'var(--primary-soft)' : 'transparent', boxShadow: `0 0 0 2px ${over === s ? 'var(--primary)' : 'var(--border-strong)'} inset` } : undefined}
            >
              <h2 className="mb-3 hidden items-center justify-between lg:flex">
                <StatusBadge status={s} label={t.status[s]} />
                <span className="rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums" style={{ background: 'var(--surface-2)' }}>{col.count}</span>
              </h2>
              {col.items.length === 0 ? (
                <EmptyColumn t={t} searching={searching} />
              ) : (
                <ul className="space-y-3">
                  <AnimatePresence initial={false}>
                    {col.items.map((tk) => (
                      <Card key={tk.id} ticket={tk} flag={dueOf(tk)} waitingDays={waitingOf(tk)?.waitingDays ?? null} locale={locale} t={t} currency={currency} onAdvance={advance} onDragging={setDragging} />
                    ))}
                  </AnimatePresence>
                  {col.count > col.items.length && (
                    <li className="py-1 text-center text-sm text-muted">{fill(t.board.moreCount, { n: col.count - col.items.length })}</li>
                  )}
                </ul>
              )}
              {dragging && canDrop(s) && (
                <p className="mt-3 hidden rounded-2xl border border-dashed py-4 text-center text-sm font-semibold text-primary lg:block" style={{ borderColor: 'var(--primary)' }}>{t.board.dropHere}</p>
              )}
            </section>
          );
        })}
      </div>

      {/* Confirmation toast, floats above the mobile dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-28 z-40 flex justify-center px-4 lg:bottom-8" aria-live="polite">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 24, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              className="pointer-events-auto flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-2xl"
              style={{ background: toast.error ? '#b91c1c' : '#0d1230', boxShadow: 'var(--sh-lg)' }}
            >
              {toast.error ? <AlertCircle aria-hidden className="size-5" /> : <CheckCircle2 aria-hidden className="size-5 text-emerald-400" />}
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}
