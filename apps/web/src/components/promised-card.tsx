'use client';

import { AlertTriangle, CalendarClock, Check, Pencil } from 'lucide-react';
import { useActionState, useEffect, useState } from 'react';
import { updatePromisedAction, type PromisedState } from '@/app/actions/ticket-detail';
import { dayOf, dueState } from '@/lib/dates';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** The "ready by" date promised to the customer: shown, flagged when late, and editable by staff. */
export function PromisedCard({ ticketId, promisedAt, status, timeZone, locale, t, editable }: {
  ticketId: string; promisedAt: string | null; status: string; timeZone: string; locale: Locale; t: Dict; editable: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState(async (prev: PromisedState, form: FormData) => {
    const r = await updatePromisedAction(locale, ticketId, prev, form);
    if (r.ok) setEditing(false);
    return r;
  }, {} as PromisedState);

  const [today, setToday] = useState('');
  useEffect(() => setToday(dayOf(new Date(), timeZone)), [timeZone]);
  const due = today ? dueState(promisedAt, status, today, timeZone) : null;
  const day = promisedAt ? dayOf(promisedAt, timeZone) : '';
  const label = promisedAt ? new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone }).format(new Date(promisedAt)) : null;

  return (
    <div>
      {label ? (
        <div className="rounded-2xl p-3.5" style={{ background: due === 'late' ? 'color-mix(in srgb, var(--danger) 12%, transparent)' : 'var(--surface-2)' }}>
          <p className="font-display text-lg font-semibold">{label}</p>
          {due && (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-bold" style={{ color: due === 'late' ? 'var(--danger)' : 'var(--st-awaiting_approval-fg)' }}>
              {due === 'late' ? <AlertTriangle aria-hidden className="size-4" /> : <CalendarClock aria-hidden className="size-4" />}
              {due === 'late' ? t.board.late : t.board.dueToday}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">{t.detail.promisedNone}</p>
      )}

      {state.ok && !editing && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {t.detail.promisedSaved}</p>
      )}

      {editable && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost btn-sm mt-3 w-full">
          <Pencil aria-hidden className="size-4" /> {promisedAt ? t.detail.editPromised : t.detail.setPromised}
        </button>
      )}

      {editing && (
        <form action={action} className="mt-4 space-y-3">
          <label htmlFor="promised" className="label">{t.detail.promised}</label>
          <input id="promised" name="promised" type="date" required defaultValue={day} className="input" />
          {state.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{state.error}</p>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton>{t.detail.savePromised}</SubmitButton>
            <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost">{t.common.cancel}</button>
          </div>
        </form>
      )}
      {editing && promisedAt && (
        <form action={action} className="mt-2">
          <input type="hidden" name="promised" value="" />
          <button type="submit" className="btn btn-ghost btn-sm w-full" style={{ color: 'var(--danger)' }}>{t.detail.clearPromised}</button>
        </form>
      )}
    </div>
  );
}
