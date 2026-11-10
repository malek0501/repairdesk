'use client';

import { Check, Clock, Phone, X } from 'lucide-react';
import { useActionState } from 'react';
import { decideQuoteByStaffAction, proposeQuoteAction, type QuoteState } from '@/app/actions/ticket-detail';
import type { Quote } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

const TONE: Record<string, { bg: string; fg: string }> = {
  pending: { bg: 'var(--st-awaiting_approval-bg)', fg: 'var(--st-awaiting_approval-fg)' },
  accepted: { bg: 'var(--st-ready-bg)', fg: 'var(--st-ready-fg)' },
  declined: { bg: 'var(--st-cancelled-bg)', fg: 'var(--st-cancelled-fg)' },
  expired: { bg: 'var(--surface-2)', fg: 'var(--muted)' },
  withdrawn: { bg: 'var(--surface-2)', fg: 'var(--muted)' },
};

const PROPOSABLE = ['diagnosed', 'awaiting_approval', 'awaiting_parts', 'repairing'];

export function QuotePanel({ ticketId, status, quotes, currency, timeZone, locale, t, canWrite }: {
  ticketId: string; status: string; quotes: Quote[]; currency: string; timeZone: string; locale: Locale; t: Dict; canWrite: boolean;
}) {
  const q = t.quote;
  const [propose, proposeAct] = useActionState(proposeQuoteAction.bind(null, locale, ticketId), {} as QuoteState);
  const [decide, decideAct] = useActionState(decideQuoteByStaffAction.bind(null, locale, ticketId), {} as QuoteState);
  const fmtDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const [latest, ...older] = quotes;
  const open = latest?.status === 'pending';
  const how = (x: Quote) =>
    x.decided_via === 'link' ? q.viaLink : x.decided_via === 'staff' ? fill(q.viaStaff, { name: x.decided_by_name ?? '' }) : '';

  const Chip = ({ s }: { s: string }) => (
    <span className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: TONE[s].bg, color: TONE[s].fg }}>{q.states[s as keyof typeof q.states]}</span>
  );

  return (
    <div className="space-y-5">
      {latest && (
        <div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-2xl font-semibold tabular-nums">{formatMoney(latest.amount, currency, locale)}</p>
            <Chip s={latest.status} />
          </div>
          {latest.previous_amount !== null && <p className="mt-0.5 text-sm text-muted">{fill(q.was, { old: formatMoney(latest.previous_amount, currency, locale) })}</p>}
          {latest.reason && <p className="mt-2 text-sm [overflow-wrap:anywhere]">{latest.reason}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
            {open && <><Clock aria-hidden className="size-3.5" /> {fill(q.validUntil, { date: fmtDate.format(new Date(latest.expires_at)) })}</>}
            {latest.decided_at && <>{fmtDate.format(new Date(latest.decided_at))}{how(latest) ? ` · ${how(latest)}` : ''}</>}
            {latest.decision_note && <> · {latest.decision_note}</>}
          </p>
        </div>
      )}

      {canWrite && open && status === 'awaiting_approval' && (
        <form action={decideAct} className="space-y-3">
          <h3 className="font-display flex items-center gap-2 font-semibold"><Phone aria-hidden className="size-4 text-muted" /> {q.phoneTitle}</h3>
          <input name="note" maxLength={200} placeholder={q.notePlaceholder} aria-label={q.notePlaceholder} className="input" />
          <div className="grid grid-cols-2 gap-2">
            <button type="submit" name="accept" value="true" className="btn btn-primary btn-sm"><Check aria-hidden className="size-4" /> {q.accepted}</button>
            <button type="submit" name="accept" value="false" className="btn btn-ghost btn-sm"><X aria-hidden className="size-4" /> {q.declined}</button>
          </div>
          {decide.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{decide.error}</p>}
          {decide.ok && <p role="status" className="text-sm font-medium" style={{ color: 'var(--success)' }}>{q.recorded}</p>}
        </form>
      )}

      {canWrite && PROPOSABLE.includes(status) && (
        <form action={proposeAct} className="space-y-3">
          <h3 className="font-display font-semibold">{q.propose}</h3>
          <div>
            <label htmlFor="quote-amount" className="label">{q.newPrice} ({currency})</label>
            <input id="quote-amount" name="amount" inputMode="decimal" dir="ltr" autoComplete="off" required defaultValue={propose.values?.amount} className="input" />
          </div>
          <div>
            <label htmlFor="quote-reason" className="label">{q.reason}</label>
            <input id="quote-reason" name="reason" maxLength={300} placeholder={q.reasonHint} defaultValue={propose.values?.reason} className="input" />
          </div>
          {propose.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{propose.error}</p>}
          {propose.ok && <p role="status" className="text-sm font-medium" style={{ color: 'var(--success)' }}>{q.sent}</p>}
          <SubmitButton>{q.send}</SubmitButton>
        </form>
      )}
      {canWrite && !PROPOSABLE.includes(status) && !latest && status === 'received' && <p className="text-sm text-muted">{q.needsDiagnosis}</p>}

      {older.length > 0 && (
        <div>
          <p className="eyebrow mb-2">{q.history}</p>
          <ul className="space-y-1.5 text-sm">
            {older.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="tabular-nums">{formatMoney(x.amount, currency, locale)} <span className="text-muted">· {fmtDate.format(new Date(x.created_at))}</span></span>
                <Chip s={x.status} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
