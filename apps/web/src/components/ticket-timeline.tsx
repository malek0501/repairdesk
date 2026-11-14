import type { TicketEvent } from '@/lib/api';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { buildTimeline, formatDuration } from '@/lib/timeline';
import { StatusBadge } from './status-badge';

/**
 * The life of a repair: when it was created, who did what, and how long it stayed in each stage. A bar shows where
 * the time went; each step of the list says how long the previous stage lasted.
 */
export function TicketTimeline({ events, locale, t, timeZone, now }: { events: TicketEvent[]; locale: Locale; t: Dict; timeZone: string; now: string }) {
  const tl = buildTimeline(events, new Date(now));
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const when = (iso: string) => fmt.format(new Date(iso));
  const dur = (ms: number) => formatDuration(ms, locale);
  const total = tl.stages.reduce((n, s) => n + s.ms, 0) || 1;

  const text = (e: TicketEvent) =>
    e.type === 'created' ? t.detail.evCreated
      : e.type === 'status_changed' ? fill(t.detail.evMoved, { status: t.status[e.to_status ?? ''] ?? '' })
      : e.type === 'assigned' ? (e.note ? fill(t.detail.evAssigned, { name: e.note }) : t.detail.evUnassigned)
      : e.type === 'whatsapp_opened' ? fill(t.wa.history, { event: t.wa.events[e.note as keyof typeof t.wa.events] ?? '' })
      : e.type === 'part_used' ? fill(t.detail.evPartUsed, { name: e.note ?? '' })
      : e.type === 'part_waiting' ? fill(t.detail.evPartWaiting, { name: e.note ?? '' })
      : e.type === 'part_removed' ? fill(t.detail.evPartRemoved, { name: e.note ?? '' })
      : e.type in t.wa.eventsLog ? t.wa.eventsLog[e.type as keyof typeof t.wa.eventsLog]
      : t.detail.evUpdated;

  return (
    <div>
      <p className="font-display text-lg font-semibold tracking-tight">
        {fill(tl.closed ? t.detail.totalTime : t.detail.inShop, { time: dur(tl.totalMs) })}
      </p>

      {tl.stages.length > 0 && (
        <div className="mt-4">
          <p className="eyebrow mb-2">{t.detail.timeInStages}</p>
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={tl.stages.map((s) => `${t.status[s.status]}: ${dur(s.ms)}`).join(', ')}>
            {tl.stages.map((s) => (
              <span key={s.status} className="h-full" style={{ width: `${Math.max(4, (s.ms / total) * 100)}%`, background: `var(--st-${s.status}-fg)`, opacity: s.ongoing ? 1 : 0.7 }} />
            ))}
          </div>
          <ul className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {tl.stages.map((s) => (
              <li key={s.status} className="flex items-center justify-between gap-3 text-sm">
                <StatusBadge status={s.status} label={t.status[s.status]} />
                <span className="font-semibold tabular-nums">
                  {dur(s.ms)}
                  {s.ongoing && <span className="ms-1.5 text-xs font-medium text-muted">· {t.detail.stageNow}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol className="relative mt-6 space-y-5 ps-6 before:absolute before:inset-y-1 before:start-[0.4rem] before:w-px before:bg-[var(--border-strong)]">
        {[...events].reverse().map((e) => {
          const after = tl.afterByEvent.get(e.id);
          return (
            <li key={e.id} className="relative">
              <span className="absolute -start-6 top-1.5 size-3 rounded-full ring-4" style={{ background: e.to_status ? `var(--st-${e.to_status}-fg)` : 'var(--muted)', ['--tw-ring-color' as string]: 'var(--bg)' }} />
              <p className="text-sm font-semibold">
                {text(e)}
                {after !== undefined && <span className="ms-2 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums" style={{ background: 'var(--surface-2)' }}>{fill(t.detail.after, { time: dur(after) })}</span>}
              </p>
              <p className="text-xs text-muted">
                <time dateTime={e.created_at}>{when(e.created_at)}</time>
                {e.actor_name ? ` · ${fill(t.detail.by, { name: e.actor_name })}` : ''}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
