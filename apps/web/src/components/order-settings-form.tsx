'use client';

import { AlertCircle, Check } from 'lucide-react';
import { useActionState } from 'react';
import { saveOrderSettingsAction, type OrderActionState } from '@/app/actions/orders';
import type { OrderSettings } from '@/lib/api';
import { fromMinorUnits } from '@/lib/countries';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** Owner: delivery fee and the optional "free delivery from" amount, shown to customers before they order. */
export function OrderSettingsForm({ settings, currency, locale, t }: { settings: OrderSettings; currency: string; locale: Locale; t: Dict }) {
  const s = t.orders.settings;
  const [state, action] = useActionState(saveOrderSettingsAction.bind(null, locale), {} as OrderActionState);
  return (
    <form action={action} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="deliveryFee" className="label">{s.fee} ({currency})</label>
          <input id="deliveryFee" name="deliveryFee" required inputMode="decimal" dir="ltr" defaultValue={fromMinorUnits(settings.deliveryFee, currency)} className="input" />
        </div>
        <div>
          <label htmlFor="freeDeliveryFrom" className="label">{s.freeFrom}</label>
          <input id="freeDeliveryFrom" name="freeDeliveryFrom" inputMode="decimal" dir="ltr" defaultValue={fromMinorUnits(settings.freeDeliveryFrom, currency)} className="input" aria-describedby="free-hint" />
          <p id="free-hint" className="hint">{s.freeHint}</p>
        </div>
      </div>
      {state.error && <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="size-4" /> {state.error}</p>}
      {state.ok && <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {s.saved}</p>}
      <div className="max-w-xs"><SubmitButton>{t.settings.notif.save}</SubmitButton></div>
    </form>
  );
}
