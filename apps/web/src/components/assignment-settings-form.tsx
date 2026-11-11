'use client';

import { AlertCircle, Check } from 'lucide-react';
import { useActionState } from 'react';
import { saveAssignmentSettings, type SettingsState } from '@/app/actions/settings';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** Owner only: also assign new repairs to the owner/managers who register them (technicians always are). */
export function AssignmentSettingsForm({ autoCreator, locale, t }: { autoCreator: boolean; locale: Locale; t: Dict }) {
  const a = t.settings.assignment;
  const [state, action] = useActionState(saveAssignmentSettings.bind(null, locale), {} as SettingsState);
  return (
    <form action={action} className="space-y-5">
      <p className="text-sm text-muted">{a.intro}</p>
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block font-semibold">{a.enable}</span>
          <span className="mt-0.5 block text-sm text-muted">{a.enableHint}</span>
        </span>
        <span className="relative mt-1 inline-flex h-8 w-14 shrink-0">
          <input type="checkbox" role="switch" name="autoCreator" defaultChecked={autoCreator} className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0" />
          <span className="absolute inset-0 rounded-full transition-colors peer-checked:bg-[var(--primary)] peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ring)]" style={{ background: 'var(--border-strong)' }} />
          <span className="absolute start-1 top-1 size-6 rounded-full bg-white shadow transition-transform peer-checked:translate-x-6 rtl:peer-checked:-translate-x-6" />
        </span>
      </label>
      {state.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}>
          <Check aria-hidden className="size-4" /> {a.saved}
        </p>
      )}
      <div className="max-w-xs"><SubmitButton>{t.settings.notif.save}</SubmitButton></div>
    </form>
  );
}
