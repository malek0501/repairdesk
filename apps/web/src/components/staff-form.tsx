'use client';

import { AlertCircle, Check } from 'lucide-react';
import { useActionState } from 'react';
import { addStaffAction, type SettingsState } from '@/app/actions/settings';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

const ROLES = ['manager', 'technician', 'cashier'] as const;

export function StaffForm({ locale, t }: { locale: Locale; t: Dict }) {
  const tm = t.settings.team;
  const [state, action] = useActionState(addStaffAction.bind(null, locale), {} as SettingsState);
  const v = state.values ?? {};

  return (
    <form action={action} className="space-y-4">
      <h3 className="font-display font-semibold tracking-tight">{tm.add}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="s-name" className="label">{tm.name}</label>
          <input id="s-name" name="name" required minLength={2} maxLength={100} autoComplete="off" defaultValue={v.name} className="input" />
        </div>
        <div>
          <label htmlFor="s-email" className="label">{tm.email}</label>
          <input id="s-email" name="email" type="email" required autoComplete="off" dir="ltr" defaultValue={v.email} className="input" />
        </div>
        <div>
          <label htmlFor="s-pass" className="label">{tm.password}</label>
          <input id="s-pass" name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" dir="ltr" aria-describedby="s-pass-hint" className="input" />
          <p id="s-pass-hint" className="hint">{tm.passwordHint}</p>
        </div>
        <fieldset>
          <legend className="label">{tm.role}</legend>
          <div className="space-y-2">
            {ROLES.map((r) => (
              <label key={r} className="flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors has-[:checked]:border-[var(--primary)] has-[:checked]:bg-primary-soft" style={{ borderColor: 'var(--border-strong)' }}>
                <input type="radio" name="role" value={r} required defaultChecked={(v.role ?? 'technician') === r} className="mt-1 size-4 accent-[var(--primary)]" />
                <span className="text-sm">
                  <span className="block font-semibold">{t.settings.roles[r]}</span>
                  <span className="text-muted">{tm.roleHints[r]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {state.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="size-4" /> {state.error}</p>
      )}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {tm.created}</p>
      )}
      <div className="max-w-xs"><SubmitButton>{tm.create}</SubmitButton></div>
    </form>
  );
}
