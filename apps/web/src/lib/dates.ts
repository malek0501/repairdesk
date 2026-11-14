/** Calendar-day helpers for the shop's time zone (no date library: Intl does the zone math). */

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds the zone is ahead of UTC at that instant (e.g. +3_600_000 for Africa/Tunis). */
function zoneOffset(utcMs: number, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(utcMs))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}

/** "2026-11-14" + 18 h in Africa/Tunis → the ISO instant. Null for an impossible date like 2026-02-31. */
export function zonedDayToIso(ymd: string, hour: number, timeZone: string): string | null {
  const m = YMD.exec(ymd);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const wall = Date.UTC(y, mo - 1, d, hour);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  let t = wall - zoneOffset(wall, timeZone);
  const again = wall - zoneOffset(t, timeZone); // second pass handles a DST change between the guess and the answer
  if (again !== t) t = again;
  return new Date(t).toISOString();
}

/** The calendar day ("YYYY-MM-DD") of an instant, in a time zone (the viewer's own when omitted). */
export function dayOf(iso: string | Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/** `days` after the given day ("YYYY-MM-DD"), as "YYYY-MM-DD". */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Promised repairs are kept for the end of the working day, so "today" is not late at 10 am. */
export const PROMISE_HOUR = 18;

/** Whole calendar days from one "YYYY-MM-DD" to another. */
export function daysBetween(from: string, to: string): number {
  const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/**
 * A ready device not collected: how many days it has been waiting, and whether the next reminder is due.
 * With reminder days [3, 7]: the 1st reminder is due from day 3, the 2nd from day 7, then none.
 */
export function pickupReminder(
  tk: { status: string; ready_at: string | null; reminders_sent: number },
  reminderDays: number[],
  today: string,
  timeZone?: string,
): { waitingDays: number; due: boolean } | null {
  if (tk.status !== 'ready' || !tk.ready_at) return null;
  const waitingDays = daysBetween(dayOf(tk.ready_at, timeZone), today);
  const next = reminderDays[tk.reminders_sent];
  return { waitingDays, due: next !== undefined && waitingDays >= next };
}

/** End of the warranty (null when none applies or the device was not handed back yet). */
export function warrantyEnd(pickedUpAt: string | null, days: number | null): Date | null {
  if (!pickedUpAt || !days) return null;
  return new Date(new Date(pickedUpAt).getTime() + days * 86_400_000);
}

export type Due = 'late' | 'today' | null;

/** Late = promised for a day before today and not ready yet; ready, collected or cancelled repairs are never late. */
export function dueState(promisedAt: string | null, status: string, today: string, timeZone?: string): Due {
  if (!promisedAt || ['ready', 'picked_up', 'cancelled'].includes(status)) return null;
  const day = dayOf(promisedAt, timeZone);
  return day < today ? 'late' : day === today ? 'today' : null;
}
