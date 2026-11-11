import type { TicketEvent } from './api';

const CLOSED = ['picked_up', 'cancelled'];

export interface StageTime {
  status: string;
  ms: number;
  ongoing: boolean;
}

export interface Timeline {
  /** Time spent in each stage, in the order the repair first reached it (a stage visited twice is summed). */
  stages: StageTime[];
  /** Time spent in the stage a status change LEFT, keyed by that event's id ("after 2 h"). */
  afterByEvent: Map<string, number>;
  /** Drop-off to now, or drop-off to the day it was closed. */
  totalMs: number;
  closed: boolean;
}

/** Works out how long a repair stayed in each stage, from its history (the events are oldest first). */
export function buildTimeline(events: TicketEvent[], now: Date): Timeline {
  const afterByEvent = new Map<string, number>();
  const sums = new Map<string, StageTime>();
  const add = (status: string, ms: number, ongoing: boolean) => {
    const cur = sums.get(status);
    sums.set(status, { status, ms: (cur?.ms ?? 0) + Math.max(0, ms), ongoing: ongoing || (cur?.ongoing ?? false) });
  };

  const created = events.find((e) => e.type === 'created');
  if (!created) return { stages: [], afterByEvent, totalMs: 0, closed: false };
  let status = created.to_status ?? 'received';
  let since = new Date(created.created_at).getTime();
  let end: number | null = null;

  for (const e of events) {
    if (e.type !== 'status_changed' || !e.to_status) continue;
    const at = new Date(e.created_at).getTime();
    afterByEvent.set(e.id, at - since);
    add(status, at - since, false);
    status = e.to_status;
    since = at;
    end = CLOSED.includes(status) ? at : null;
  }
  const closed = CLOSED.includes(status);
  if (!closed) add(status, now.getTime() - since, true);
  const startMs = new Date(created.created_at).getTime();
  return { stages: [...sums.values()], afterByEvent, totalMs: (closed ? (end ?? since) : now.getTime()) - startMs, closed };
}

/** "3 d 4 h", "2 h 10 min", "5 min" in the reader's language (the two most significant units). */
export function formatDuration(ms: number, locale: string): string {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const unit = (v: number, u: 'day' | 'hour' | 'minute') => new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(v);
  const parts = d ? [unit(d, 'day'), ...(h ? [unit(h, 'hour')] : [])] : h ? [unit(h, 'hour'), ...(m ? [unit(m, 'minute')] : [])] : [unit(m, 'minute')];
  return parts.join(' ');
}
