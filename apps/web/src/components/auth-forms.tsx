'use client';

import { AlertCircle, Eye, EyeOff, Globe2, Lock, Mail, Store, Ticket, User, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import type { AuthState } from '@/app/actions/auth';
import { COUNTRIES } from '@/lib/countries';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

type Action = (prev: AuthState, form: FormData) => Promise<AuthState>;

function ErrorBanner({ message }: { message?: string }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <motion.div
          key={message}
          role="alert"
          initial={{ opacity: 0, height: 0, x: 0 }}
          animate={{ opacity: 1, height: 'auto', x: [0, -6, 6, -4, 4, 0] }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.35 }}
          className="overflow-hidden"
        >
          <div className="flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: 'color-mix(in srgb, var(--danger) 12%, transparent)', color: 'var(--danger)' }}>
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
            {message}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Input with a leading icon. The icon sits on the start side, so it flips automatically in Arabic. */
function Field({ id, label, Icon, children, hint, ltr = false }: { id: string; label: string; Icon: LucideIcon; children: React.ReactNode; hint?: string; ltr?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="relative" dir={ltr ? 'ltr' : undefined}>
        <Icon aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted" />
        {children}
      </div>
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
    </div>
  );
}

function PasswordInput({ id, t, autoComplete, minLength, hintId }: { id: string; t: Dict['auth']; autoComplete: string; minLength?: number; hintId?: string }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <input
        id={id}
        name="password"
        type={show ? 'text' : 'password'}
        required
        minLength={minLength}
        maxLength={128}
        autoComplete={autoComplete}
        aria-describedby={hintId}
        className="input input-icon pe-14"
        dir="ltr"
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? t.hidePassword : t.showPassword}
        aria-pressed={show}
        className="absolute end-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted transition-colors hover:text-fg"
      >
        {show ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
      </button>
    </>
  );
}

export function LoginForm({ action, t, locale }: { action: Action; t: Dict['auth']; locale: Locale }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      <ErrorBanner message={state.error} />
      <Field id="email" label={t.email} Icon={Mail} ltr>
        <input id="email" name="email" type="email" required autoComplete="email" inputMode="email" defaultValue={state.values?.email} className="input input-icon" dir="ltr" />
      </Field>
      <Field id="password" label={t.password} Icon={Lock} ltr>
        <PasswordInput id="password" t={t} autoComplete="current-password" />
      </Field>
      <SubmitButton>{t.login}</SubmitButton>
      <p className="text-center text-sm text-muted">
        {t.noAccount}{' '}
        <Link href={`/${locale}/register`} className="font-semibold text-primary underline-offset-4 hover:underline">{t.register}</Link>
      </p>
    </form>
  );
}

export function RegisterForm({ action, t, locale, inviteRequired = false, initialInvite = '' }: { action: Action; t: Dict['auth']; locale: Locale; inviteRequired?: boolean; initialInvite?: string }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      <ErrorBanner message={state.error} />
      {inviteRequired && (
        <Field id="inviteCode" label={t.inviteCode} Icon={Ticket} hint={t.inviteHint} ltr>
          <input id="inviteCode" name="inviteCode" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} defaultValue={state.values?.inviteCode ?? initialInvite} aria-describedby="inviteCode-hint" className="input input-icon font-mono tracking-wider uppercase" dir="ltr" />
        </Field>
      )}
      <Field id="shopName" label={t.shopName} Icon={Store}>
        <input id="shopName" name="shopName" required minLength={2} maxLength={100} autoComplete="organization" defaultValue={state.values?.shopName} className="input input-icon" />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="ownerName" label={t.ownerName} Icon={User}>
          <input id="ownerName" name="ownerName" required minLength={2} maxLength={100} autoComplete="name" defaultValue={state.values?.ownerName} className="input input-icon" />
        </Field>
        <Field id="country" label={t.country} Icon={Globe2}>
          <select id="country" name="country" required defaultValue={state.values?.country ?? 'TN'} className="input input-icon">
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{c.name[locale]}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field id="email" label={t.email} Icon={Mail} ltr>
        <input id="email" name="email" type="email" required autoComplete="email" inputMode="email" defaultValue={state.values?.email} className="input input-icon" dir="ltr" />
      </Field>
      <Field id="password" label={t.password} Icon={Lock} hint={t.passwordHint} ltr>
        <PasswordInput id="password" t={t} autoComplete="new-password" minLength={10} hintId="password-hint" />
      </Field>
      <SubmitButton>{t.register}</SubmitButton>
      <p className="text-center text-sm text-muted">
        {t.haveAccount}{' '}
        <Link href={`/${locale}/login`} className="font-semibold text-primary underline-offset-4 hover:underline">{t.login}</Link>
      </p>
    </form>
  );
}
