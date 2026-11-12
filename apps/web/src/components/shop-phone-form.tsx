'use client';

import { AlertCircle, Check, Phone } from 'lucide-react';
import { useActionState } from 'react';
import { saveShopPhone, type SettingsState } from '@/app/actions/settings';
import { formatPhone } from '@/lib/countries';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** Owner only: the number RepairDesk uses to reach the shop about its subscription. */
export function ShopPhoneForm({ phone, locale, t }: { phone: string | null; locale: Locale; t: Dict }) {
  const s = t.settings;
  const [state, action] = useActionState(saveShopPhone.bind(null, locale), {} as SettingsState);
  return (
    <form action={action} className="space-y-3">
      {!phone && !state.ok && (
        <p role="status" className="rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: 'var(--st-awaiting_approval-bg)', color: 'var(--st-awaiting_approval-fg)' }}>
          {s.phoneMissing}
        </p>
      )}
      <label htmlFor="shop-phone" className="label">{s.phone}</label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1" dir="ltr">
          <Phone aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input
            id="shop-phone"
            name="phone"
            type="tel"
            required
            inputMode="tel"
            autoComplete="tel"
            maxLength={20}
            placeholder="98 123 456"
            defaultValue={state.values?.phone ?? (phone ? formatPhone(phone) : '')}
            aria-describedby="shop-phone-hint"
            className="input input-icon"
            dir="ltr"
          />
        </div>
        <div className="sm:w-56"><SubmitButton>{s.phoneSave}</SubmitButton></div>
      </div>
      <p id="shop-phone-hint" className="hint">{s.phoneHint}</p>
      {state.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}>
          <Check aria-hidden className="size-4" /> {s.phoneSaved}
        </p>
      )}
    </form>
  );
}
