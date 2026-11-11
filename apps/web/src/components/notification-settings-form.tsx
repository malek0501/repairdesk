'use client';

import { AlertCircle, Check } from 'lucide-react';
import { useActionState } from 'react';
import { saveNotificationSettings, type SettingsState } from '@/app/actions/settings';
import type { NotifSettings } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

const orderOf = (c: NotifSettings['channels']) => (c.length === 1 ? (c[0] === 'whatsapp' ? 'wa' : 'sms') : c[0] === 'whatsapp' ? 'wa_sms' : 'sms_wa');

export function NotificationSettingsForm({ settings, locale, t, disabled }: { settings: NotifSettings; locale: Locale; t: Dict; disabled: boolean }) {
  const n = t.settings.notif;
  const [state, action] = useActionState(saveNotificationSettings.bind(null, locale), {} as SettingsState);

  return (
    <form action={action} className="space-y-6">
      {!settings.enabled && <p className="rounded-2xl p-3.5 text-sm font-medium" style={{ background: 'var(--primary-soft)' }}>{t.wa.manual}</p>}
      <fieldset disabled={disabled} className="space-y-6 disabled:opacity-60">
        <label className="flex cursor-pointer items-start justify-between gap-4">
          <span>
            <span className="block font-semibold">{n.enable}</span>
            <span className="mt-0.5 block text-sm text-muted">{n.enableHint}</span>
          </span>
          {/* Accessible switch: a real checkbox styled as a toggle, so keyboard and screen readers just work */}
          <span className="relative mt-1 inline-flex h-8 w-14 shrink-0">
            <input type="checkbox" role="switch" name="enabled" defaultChecked={settings.enabled} className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0" />
            <span className="absolute inset-0 rounded-full transition-colors peer-checked:bg-[var(--primary)] peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ring)]" style={{ background: 'var(--border-strong)' }} />
            <span className="absolute start-1 top-1 size-6 rounded-full bg-white shadow transition-transform peer-checked:translate-x-6 rtl:peer-checked:-translate-x-6" />
          </span>
        </label>

        <div>
          <p className="label">{n.channelsTitle}</p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(['wa_sms', 'sms_wa', 'wa', 'sms'] as const).map((key) => (
              <label key={key} className="relative flex cursor-pointer flex-col rounded-2xl border p-4 transition-colors has-[:checked]:border-[var(--primary)] has-[:checked]:bg-primary-soft" style={{ borderColor: 'var(--border-strong)' }}>
                <input type="radio" name="order" value={key} defaultChecked={orderOf(settings.channels) === key} className="peer sr-only" />
                <span className="font-semibold">{n.orders[key].label}</span>
                <span className="mt-0.5 text-sm text-muted">{n.orders[key].hint}</span>
                <Check aria-hidden className="absolute end-3 top-3 hidden size-5 text-primary peer-checked:block" />
              </label>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="dailyLimit" className="label">{n.dailyLimit}</label>
          <input id="dailyLimit" name="dailyLimit" type="number" min={1} max={10000} inputMode="numeric" defaultValue={settings.dailyLimit} className="input max-w-40" dir="ltr" aria-describedby="limit-hint" />
          <p id="limit-hint" className="hint">{n.dailyLimitHint}</p>
        </div>
      </fieldset>

      {state.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="size-4" /> {state.error}</p>
      )}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {n.saved}</p>
      )}
      {!disabled && <div className="max-w-xs"><SubmitButton>{n.save}</SubmitButton></div>}
    </form>
  );
}
