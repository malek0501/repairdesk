'use client';

import { AlertCircle, Check, KeyRound } from 'lucide-react';
import { useActionState } from 'react';
import { changePasswordAction, type SettingsState } from '@/app/actions/settings';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** Every signed-in user can change their own password. Other devices are signed out; this browser stays signed in. */
export function ChangePasswordForm({ locale, t }: { locale: Locale; t: Dict }) {
  const tm = t.settings.team;
  const [state, action] = useActionState(changePasswordAction.bind(null, locale), {} as SettingsState);

  return (
    <form action={action} className="space-y-4">
      <h3 className="font-display flex items-center gap-2 font-semibold tracking-tight"><KeyRound aria-hidden className="size-4 text-muted" /> {tm.pwTitle}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="pw-current" className="label">{tm.pwCurrent}</label>
          <input id="pw-current" name="current" type="password" required autoComplete="current-password" dir="ltr" className="input" />
        </div>
        <div>
          <label htmlFor="pw-next" className="label">{tm.pwNew}</label>
          <input id="pw-next" name="next" type="password" required minLength={10} maxLength={128} autoComplete="new-password" dir="ltr" aria-describedby="pw-next-hint" className="input" />
          <p id="pw-next-hint" className="hint">{tm.passwordHint}</p>
        </div>
      </div>
      {state.error && <p role="alert" className="flex items-start gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {state.error}</p>}
      {state.ok && <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {tm.pwDone}</p>}
      <div className="max-w-xs"><SubmitButton className="btn-ghost">{tm.pwSubmit}</SubmitButton></div>
    </form>
  );
}
