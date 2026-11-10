'use client';

import { Check, Pencil } from 'lucide-react';
import { useActionState, useState } from 'react';
import { updatePriceAction, type PriceState } from '@/app/actions/ticket-detail';
import { formatMoney } from '@/lib/countries';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

export function PriceCard({ ticketId, estimate, final, currency, locale, t, initialEstimate, initialFinal, editable }: {
  ticketId: string; estimate: number | null; final: number | null; currency: string; locale: Locale; t: Dict;
  initialEstimate: string; initialFinal: string; editable: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState(async (prev: PriceState, form: FormData) => {
    const r = await updatePriceAction(locale, ticketId, prev, form);
    if (r.ok) setEditing(false);
    return r;
  }, {} as PriceState);

  return (
    <div>
      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
          <dt className="eyebrow">{t.detail.estimate}</dt>
          <dd className="font-display mt-1 text-lg font-semibold tabular-nums">{formatMoney(estimate, currency, locale)}</dd>
        </div>
        <div className="rounded-2xl p-3.5" style={{ background: final !== null ? 'var(--primary-soft)' : 'var(--surface-2)' }}>
          <dt className="eyebrow">{t.detail.finalPrice}</dt>
          <dd className="font-display mt-1 text-lg font-semibold tabular-nums">{formatMoney(final, currency, locale)}</dd>
        </div>
      </dl>

      {state.ok && !editing && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {t.detail.priceSaved}</p>
      )}

      {editable && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost btn-sm mt-3 w-full">
          <Pencil aria-hidden className="size-4" /> {t.detail.editPrice}
        </button>
      )}

      {editing && (
        <form action={action} className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="estimate" className="label">{t.detail.estimate} ({currency})</label>
              <input id="estimate" name="estimate" inputMode="decimal" dir="ltr" autoComplete="off" defaultValue={state.values?.estimate ?? initialEstimate} className="input" />
            </div>
            <div>
              <label htmlFor="final" className="label">{t.detail.finalPrice} ({currency})</label>
              <input id="final" name="final" inputMode="decimal" dir="ltr" autoComplete="off" defaultValue={state.values?.final ?? initialFinal} className="input" />
            </div>
          </div>
          {state.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{state.error}</p>}
          <div className="flex gap-2">
            <SubmitButton>{t.detail.savePrice}</SubmitButton>
            <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost">{t.common.cancel}</button>
          </div>
        </form>
      )}
    </div>
  );
}
