'use client';

import { AlertCircle, Check } from 'lucide-react';
import { useActionState } from 'react';
import { saveRepairSettings, type SettingsState } from '@/app/actions/settings';
import type { RepairSettings } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** Owner: default warranty for new repairs, and after how many days a ready device not collected should be reminded. */
export function RepairSettingsForm({ settings, locale, t }: { settings: RepairSettings; locale: Locale; t: Dict }) {
  const r = t.settings.repairs;
  const [state, action] = useActionState(saveRepairSettings.bind(null, locale), {} as SettingsState);
  return (
    <form action={action} className="space-y-6">
      <div>
        <label htmlFor="warrantyDays" className="label">{r.warranty}</label>
        <input id="warrantyDays" name="warrantyDays" type="number" min={0} max={730} required inputMode="numeric" dir="ltr" defaultValue={settings.warrantyDays} className="input max-w-40" aria-describedby="warranty-hint" />
        <p id="warranty-hint" className="hint">{r.warrantyHint}</p>
      </div>

      <fieldset>
        <legend className="label">{r.reminders}</legend>
        <div className="grid max-w-md grid-cols-2 gap-3">
          {[0, 1].map((i) => (
            <div key={i}>
              <label htmlFor={`reminder${i}`} className="mb-1 block text-sm text-muted">{i === 0 ? r.first : r.second}</label>
              <input id={`reminder${i}`} name={`reminder${i}`} type="number" min={1} max={90} inputMode="numeric" dir="ltr" defaultValue={settings.reminderDays[i] ?? ''} className="input" />
            </div>
          ))}
        </div>
        <p className="hint">{r.remindersHint}</p>
      </fieldset>

      {state.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}>
          <Check aria-hidden className="size-4" /> {r.saved}
        </p>
      )}
      <div className="max-w-xs"><SubmitButton>{t.settings.notif.save}</SubmitButton></div>
    </form>
  );
}
