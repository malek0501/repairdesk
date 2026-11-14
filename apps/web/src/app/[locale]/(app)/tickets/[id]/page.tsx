import { BadgeDollarSign, CalendarClock, Check, ChevronLeft, Clock, MessageCircle, Package, Phone, Printer, ShieldCheck, Sparkles, Tag, Timer, TrendingUp, User, Wrench, XCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, unstable_rethrow } from 'next/navigation';
import { AssignCard } from '@/components/assign-card';
import { CopyLink } from '@/components/copy-link';
import { PasscodeReveal } from '@/components/passcode-reveal';
import { PhotoGallery } from '@/components/photo-gallery';
import { PriceCard } from '@/components/price-form';
import { PromisedCard } from '@/components/promised-card';
import { WarrantyCard } from '@/components/warranty-card';
import { WhatsappPanel } from '@/components/whatsapp-panel';
import { QuotePanel } from '@/components/quote-panel';
import { StatusBadge } from '@/components/status-badge';
import { TicketActions } from '@/components/ticket-actions';
import { TicketTimeline } from '@/components/ticket-timeline';
import { AiPanel } from '@/components/ai-panel';
import { MarginCard } from '@/components/margin-card';
import { TicketParts } from '@/components/ticket-parts';
import { TimerCard } from '@/components/timer-card';
import { api, ApiError, type AiStatus, type Assignee, type Me, type NotificationItem, type PhotoItem, type TicketDetail, type TicketPart, type TimerInfo, type WhatsappLinks } from '@/lib/api';
import { fromMinorUnits } from '@/lib/countries';
import { dayOf, pickupReminder } from '@/lib/dates';
import { getModules, getRepairSettings } from '@/lib/shop';
import { fill, getDict, isLocale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Repair' };

const PROGRESS: Record<string, number> = { received: 0, diagnosed: 1, awaiting_approval: 1, awaiting_parts: 2, repairing: 2, ready: 3, picked_up: 3 };
const WRITE_ROLES = ['owner', 'manager', 'technician'];

function Card({ title, Icon, children, className = '' }: { title?: string; Icon?: typeof User; children: React.ReactNode; className?: string }) {
  return (
    <section className={`glass p-5 sm:p-6 ${className}`}>
      {title && (
        <h2 className="font-display mb-4 flex items-center gap-2.5 text-base font-semibold tracking-tight">
          {Icon && <span className="grid size-8 place-items-center rounded-xl bg-primary-soft text-primary"><Icon aria-hidden className="size-4" /></span>}
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

export default async function TicketPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);

  let ticket: TicketDetail;
  try {
    ticket = await api<TicketDetail>(`/tickets/${id}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const [me, photos, messages, whatsapp, assignees, repairs, modules] = await Promise.all([
    api<Me>('/auth/me'),
    api<PhotoItem[]>(`/tickets/${id}/photos`),
    api<{ items: NotificationItem[] }>(`/notifications?ticketId=${id}&limit=10`),
    api<WhatsappLinks>(`/notifications/whatsapp/${id}`),
    api<Assignee[]>('/tickets/assignees').catch(() => [] as Assignee[]),
    getRepairSettings(),
    getModules(),
  ]);
  const reminder = pickupReminder(ticket, repairs.reminderDays, dayOf(new Date(), me.shop.timezone), me.shop.timezone);
  // Optional modules: each block loads only when the shop switched it on (a failure hides the block, never the page).
  const optional = async <T,>(on: boolean, path: string): Promise<T | null> => {
    if (!on) return null;
    try {
      return await api<T>(path);
    } catch (err) {
      unstable_rethrow(err);
      return null;
    }
  };
  const [parts, timer, ai] = await Promise.all([
    optional<TicketPart[]>(modules.stock, `/tickets/${id}/parts`),
    optional<TimerInfo>(modules.timer, `/tickets/${id}/timer`),
    optional<AiStatus>(modules.ai, '/ai/status'),
  ]);
  const seesMargins = me.user.role === 'owner' || me.user.role === 'manager';

  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: me.shop.timezone });
  const when = (iso: string) => fmt.format(new Date(iso));
  const open = !['picked_up', 'cancelled'].includes(ticket.status);
  const canWrite = WRITE_ROLES.includes(me.user.role);
  const at = PROGRESS[ticket.status] ?? 0;

  const msgLabel: Record<string, string> = { sent: t.detail.msgSent, pending: t.detail.msgPending, sending: t.detail.msgPending, failed: t.detail.msgFailed, skipped: t.detail.msgSkipped };

  return (
    <div className="mx-auto max-w-6xl">
      <Link href={`/${locale}/board`} className="mb-4 inline-flex min-h-11 items-center gap-1 rounded-xl pe-3 text-sm font-semibold text-muted transition-colors hover:text-fg">
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" /> {t.detail.back}
      </Link>

      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem]">
        {/* ───────── main column ───────── */}
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <Card className="order-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums" style={{ background: 'var(--surface-2)' }}>#{ticket.number}</span>
              <StatusBadge status={ticket.status} label={t.status[ticket.status]} />
            </div>
            <h1 className="font-display mt-4 text-[1.75rem] leading-tight font-semibold tracking-tight text-balance sm:text-3xl">
              {ticket.brand} {ticket.model}
            </h1>
            {(ticket.imei || ticket.color) && (
              <p className="mt-1.5 text-sm text-muted">
                {ticket.color}{ticket.color && ticket.imei ? ' · ' : ''}{ticket.imei && <>{t.detail.imei} <bdi className="tabular-nums">{ticket.imei}</bdi></>}
              </p>
            )}
            <p className="mt-4 text-base leading-relaxed [overflow-wrap:anywhere]">{ticket.problem}</p>

            <ol className="mt-6 grid grid-cols-4 gap-1.5" aria-hidden>
              {(['received', 'diagnosed', 'repairing', 'ready'] as const).map((st, i) => {
                const done = i <= at && ticket.status !== 'cancelled';
                return (
                  <li key={st}>
                    <span className="block h-2 rounded-full" style={{ background: done ? (ticket.status === 'ready' || ticket.status === 'picked_up' ? 'linear-gradient(90deg,#34d399,#10b981)' : 'var(--grad)') : 'var(--surface-2)' }} />
                    <span className={`mt-2 block truncate text-xs font-semibold ${done ? '' : 'text-muted'}`}>{t.status[st]}</span>
                  </li>
                );
              })}
            </ol>

            {canWrite && (
              <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
                <TicketActions ticketId={ticket.id} status={ticket.status} locale={locale} t={t} />
              </div>
            )}
          </Card>

          {(open || ticket.quotes.length > 0) && (
            <Card title={t.quote.title} Icon={BadgeDollarSign} className="order-2">
              <QuotePanel ticketId={ticket.id} status={ticket.status} quotes={ticket.quotes} currency={me.shop.currency} timeZone={me.shop.timezone} locale={locale} t={t} canWrite={canWrite && open} />
            </Card>
          )}

          {canWrite && open && (
            <Card title={t.wa.title} Icon={MessageCircle} className="order-3">
              {reminder && reminder.waitingDays > 0 && (
                <p className="mb-4 flex items-center gap-2 rounded-2xl p-3.5 text-sm font-semibold" style={{ background: reminder.due ? 'var(--primary-soft)' : 'var(--surface-2)', color: reminder.due ? 'var(--primary)' : undefined }}>
                  <Clock aria-hidden className="size-4 shrink-0" /> {fill(t.detail.readyWaiting, { n: reminder.waitingDays })}
                  {ticket.reminders_sent > 0 && <span className="font-normal text-muted">· {fill(t.detail.remindersSent, { n: ticket.reminders_sent })}</span>}
                </p>
              )}
              <WhatsappPanel ticketId={ticket.id} status={ticket.status} data={whatsapp} locale={locale} t={t} reminderDue={reminder?.due ?? false} />
            </Card>
          )}

          {parts && (
            <Card title={t.parts.title} Icon={Package} className="order-3">
              <TicketParts ticketId={ticket.id} initial={parts} locale={locale} t={t} currency={me.shop.currency} editable={canWrite && open} canManageStock={seesMargins} />
            </Card>
          )}

          {ai?.enabled && canWrite && (
            <Card title={t.ai.title} Icon={Sparkles} className="order-4">
              <AiPanel ticketId={ticket.id} customerPhone={ticket.customer_phone} usage={{ used: ai.usedThisMonth, limit: ai.monthlyLimit }} locale={locale} t={t} />
            </Card>
          )}

          <Card title={t.detail.history} Icon={Clock} className="order-7">
            <TicketTimeline events={ticket.events} locale={locale} t={t} timeZone={me.shop.timezone} now={new Date().toISOString()} />
          </Card>

          <Card title={t.detail.messages} Icon={MessageCircle} className="order-8">
            {messages.items.length === 0 ? (
              <p className="text-sm text-muted">{t.detail.noMessages}</p>
            ) : (
              <ul className="space-y-3">
                {messages.items.map((m) => (
                  <li key={m.id} className="rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5" style={{ color: m.status === 'sent' ? 'var(--success)' : m.status === 'failed' ? 'var(--danger)' : 'var(--muted)' }}>
                        {m.status === 'sent' ? <Check aria-hidden className="size-3.5" /> : m.status === 'failed' || m.status === 'skipped' ? <XCircle aria-hidden className="size-3.5" /> : <Clock aria-hidden className="size-3.5" />}
                        {msgLabel[m.status] ?? m.status}{m.channel_used ? ` · ${m.channel_used}` : ''}
                      </span>
                      <time className="text-muted" dateTime={m.created_at}>{when(m.created_at)}</time>
                    </div>
                    <p className="text-sm leading-snug [overflow-wrap:anywhere]">{m.body}</p>
                    {m.last_error && m.status !== 'sent' && <p className="mt-1.5 text-xs text-muted [overflow-wrap:anywhere]">{m.last_error}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* ───────── side column ───────── */}
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <Card title={t.detail.customer} Icon={User} className="order-2">
            <Link href={`/${locale}/customers/${ticket.customer_id}`} className="font-display text-lg font-semibold tracking-tight hover:text-primary">{ticket.customer_name}</Link>
            <a href={`tel:${ticket.customer_phone}`} className="btn btn-ghost btn-sm mt-3 w-full">
              <Phone aria-hidden className="size-4" /> <bdi className="tabular-nums">{ticket.customer_phone}</bdi>
            </a>
          </Card>

          <Card title={t.detail.assignee} Icon={Wrench} className="order-2">
            <AssignCard ticketId={ticket.id} assignedTo={ticket.assigned_to} assignedName={ticket.assigned_name} assignees={assignees} editable={canWrite && open} locale={locale} t={t} />
          </Card>

          {(open || ticket.promised_at) && (
            <Card title={t.detail.promised} Icon={CalendarClock} className="order-2">
              <PromisedCard ticketId={ticket.id} promisedAt={ticket.promised_at} status={ticket.status} timeZone={me.shop.timezone} locale={locale} t={t} editable={canWrite && open} />
            </Card>
          )}

          {timer && (
            <Card title={t.timer.title} Icon={Timer} className="order-2">
              <TimerCard ticketId={ticket.id} initial={timer} locale={locale} t={t} editable={canWrite && open} />
            </Card>
          )}

          {modules.stock && seesMargins && ticket.parts_cost !== null && (
            <Card title={t.margin.title} Icon={TrendingUp} className="order-5">
              <MarginCard price={ticket.final_amount ?? ticket.estimate_amount} partsCost={ticket.parts_cost} minPct={repairs.minMarginPct} currency={me.shop.currency} locale={locale} t={t} />
            </Card>
          )}

          <Card title={t.detail.warranty} Icon={ShieldCheck} className="order-5">
            <WarrantyCard ticketId={ticket.id} days={ticket.warranty_days} pickedUpAt={ticket.picked_up_at} status={ticket.status} timeZone={me.shop.timezone} locale={locale} t={t} editable={canWrite && open} />
          </Card>

          <Card title={t.detail.photos} className="order-3">
            <PhotoGallery ticketId={ticket.id} photos={photos} locale={locale} t={t} canAdd={canWrite && open} />
          </Card>

          <Card title={t.detail.passcode} className="order-4">
            <PasscodeReveal ticketId={ticket.id} hasPasscode={ticket.has_passcode && open} t={t} />
          </Card>

          <Card title={t.detail.price} Icon={Tag} className="order-5">
            <PriceCard
              ticketId={ticket.id}
              estimate={ticket.estimate_amount}
              final={ticket.final_amount}
              currency={me.shop.currency}
              locale={locale}
              t={t}
              initialEstimate={fromMinorUnits(ticket.estimate_amount, me.shop.currency)}
              initialFinal={fromMinorUnits(ticket.final_amount, me.shop.currency)}
              editable={canWrite}
            />
          </Card>

          <Card title={t.detail.print} Icon={Printer} className="order-6">
            <div className="grid grid-cols-2 gap-2.5">
              <a href={`/${locale}/tickets/${ticket.id}/receipt`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">{t.detail.receipt}</a>
              <a href={`/${locale}/tickets/${ticket.id}/label`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">{t.detail.label}</a>
            </div>
            <p className="eyebrow mt-5 mb-2">{t.detail.tracking}</p>
            <CopyLink token={ticket.public_token} t={t} />
          </Card>
        </div>
      </div>
    </div>
  );
}
