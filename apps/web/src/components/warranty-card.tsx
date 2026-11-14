'use client';

import { Check, Pencil, ShieldCheck, ShieldOff } from 'lucide-react';
import { useActionState, useEffect, useState } from 'react';
import { updateWarrantyAction, type WarrantyState } from '@/app/actions/ticket-detail';
import { warrantyEnd } from '@/lib/dates';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/**
 * Warranty of a repair: before hand-back "N days after hand-back", after it "under warranty until …" or "ended on …".
 * Settles "you repaired it last month, it is broken again" in seconds.
 */
export function WarrantyCard({ ticketId, days, pickedUpAt, status, timeZone, locale, t, editable }: {
  ticketId: string; days: number | null; pickedUpAt: string | null; status: string; timeZone: string; locale: Locale; t: Dict; editable: boolean;
}) {
  const d = t.detail;
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState(async (prev: WarrantyState, form: FormData) => {
    const r = await updateWarrantyAction(locale, ticketId, prev, form);
    if (r.ok) setEditing(false);
    return r;
  }, {} as WarrantyState);

  // "Now" is read after mounting so the server and browser render the same HTML.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);

  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone });
  const end = status === 'picked_up' ? warrantyEnd(pickedUpAt, days) : null;
  const active = end !== null && now !== null && end.getTime() > now;
  const left = end && now ? Math.ceil((end.getTime() - now) / 86_400_000) : 0;

  let line: React.ReactNode;
  if (days === null) line = <p className="text-sm text-muted">{d.warrantyNone}</p>;
  else if (days === 0) line = <p className="flex items-center gap-2 text-sm text-muted"><ShieldOff aria-hidden className="size-4" /> {d.warrantyZero}</p>;
  else if (!end) line = <p className="font-semibold">{fill(d.warrantyPending, { n: days })}</p>;
  else
    line = (
      <div className="rounded-2xl p-3.5" style={{ background: active ? 'var(--st-ready-bg)' : 'var(--surface-2)', color: active ? 'var(--st-ready-fg)' : undefined }}>
        <p className="flex items-center gap-2 font-semibold">
          {active ? <ShieldCheck aria-hidden className="size-5" /> : <ShieldOff aria-hidden className="size-5" />}
          {fill(active ? d.warrantyActive : d.warrantyExpired, { date: fmt.format(end) })}
        </p>
        {active && <p className="mt-1 text-sm">{fill(d.warrantyLeft, { n: left })}</p>}
      </div>
    );

  return (
    <div>
      {line}
      {state.ok && !editing && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {d.warrantySaved}</p>
      )}
      {editable && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost btn-sm mt-3 w-full">
          <Pencil aria-hidden className="size-4" /> {d.editWarranty}
        </button>
      )}
      {editing && (
        <form action={action} className="mt-4 space-y-3">
          <label htmlFor="warrantyDays" className="label">{d.warrantyDays}</label>
          <input id="warrantyDays" name="warrantyDays" type="number" min={0} max={730} required inputMode="numeric" dir="ltr" defaultValue={days ?? ''} className="input max-w-40" aria-describedby="warranty-hint" />
          <p id="warranty-hint" className="hint">{d.warrantyHint}</p>
          {state.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{state.error}</p>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton>{d.saveWarranty}</SubmitButton>
            <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost">{t.common.cancel}</button>
          </div>
        </form>
      )}
    </div>
  );
}
