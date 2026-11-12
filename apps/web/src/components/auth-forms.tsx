'use client';

import { AlertCircle, CheckCircle2, Eye, EyeOff, Globe2, KeyRound, Lock, Mail, Phone, Store, Ticket, User, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import type { AuthState } from '@/app/actions/auth';
import { COUNTRIES } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';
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

function NoticeBanner({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div role="status" className="flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: 'color-mix(in srgb, var(--success) 14%, transparent)', color: 'var(--success)' }}>
      <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
      {message}
    </div>
  );
}

/** Input with a leading icon. The icon sits on the start side, so it flips automatically in Arabic. */
function Field({ id, label, Icon, children, hint, error, ltr = false }: { id: string; label: string; Icon: LucideIcon; children: React.ReactNode; hint?: string; error?: string; ltr?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="relative" dir={ltr ? 'ltr' : undefined}>
        <Icon aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted" />
        {children}
      </div>
      {error ? <p id={`${id}-error`} role="alert" className="hint font-medium" style={{ color: 'var(--danger)' }}>{error}</p> : hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
    </div>
  );
}

function PasswordInput({ id, t, autoComplete, minLength, hintId, name = 'password' }: { id: string; t: Dict['auth']; autoComplete: string; minLength?: number; hintId?: string; name?: string }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <input
        id={id}
        name={name}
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

export function LoginForm({ action, t, locale, notice }: { action: Action; t: Dict['auth']; locale: Locale; notice?: string }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      {!state.error && <NoticeBanner message={notice} />}
      <ErrorBanner message={state.error} />
      <Field id="email" label={t.email} Icon={Mail} ltr>
        <input id="email" name="email" type="email" required autoComplete="email" inputMode="email" defaultValue={state.values?.email} className="input input-icon" dir="ltr" />
      </Field>
      <Field id="password" label={t.password} Icon={Lock} ltr>
        <PasswordInput id="password" t={t} autoComplete="current-password" />
      </Field>
      <div className="-mt-3 text-end">
        <Link href={`/${locale}/forgot-password`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline">{t.forgotLink}</Link>
      </div>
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
      <Field id="ownerPhone" label={t.phone} Icon={Phone} hint={t.phoneHint} error={state.fields?.ownerPhone} ltr>
        <input id="ownerPhone" name="ownerPhone" type="tel" required autoComplete="tel" inputMode="tel" maxLength={20} placeholder="98 123 456" defaultValue={state.values?.ownerPhone} aria-describedby={state.fields?.ownerPhone ? 'ownerPhone-error' : 'ownerPhone-hint'} aria-invalid={state.fields?.ownerPhone ? true : undefined} className="input input-icon" dir="ltr" />
      </Field>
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

/** The 6-digit code field: numeric keypad on phones, and iOS/Android can offer the code straight from the email. */
function CodeInput() {
  return (
    <input
      id="code"
      name="code"
      required
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9 ]{6,7}"
      maxLength={7}
      autoFocus
      placeholder="000000"
      aria-describedby="code-hint"
      className="input input-icon font-mono text-xl tracking-[0.4em] placeholder:tracking-[0.4em]"
      dir="ltr"
    />
  );
}

export function VerifyEmailForm({ verify, resend, t, locale, resendAfter }: { verify: Action; resend: Action; t: Dict['auth']; locale: Locale; resendAfter: number }) {
  const [state, verifyAction] = useActionState(verify, {});
  const [again, resendAction] = useActionState(resend, {});
  const [wait, setWait] = useState(resendAfter);
  // Each successful resend starts the 60-second countdown again.
  useEffect(() => {
    if (again.notice) setWait(60);
  }, [again]);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  return (
    <div className="space-y-5">
      <form action={verifyAction} className="space-y-5">
        <ErrorBanner message={state.error ?? again.error} />
        {!state.error && !again.error && <NoticeBanner message={again.notice} />}
        <Field id="code" label={t.code} Icon={KeyRound} hint={t.codeHint} ltr>
          <CodeInput />
        </Field>
        <SubmitButton>{t.verifySubmit}</SubmitButton>
      </form>
      <form action={resendAction}>
        <button type="submit" disabled={wait > 0} className="btn btn-ghost w-full disabled:opacity-60">
          {wait > 0 ? fill(t.resendIn, { s: wait }) : t.resend}
        </button>
      </form>
      <p className="text-center text-sm text-muted">
        {t.wrongEmail}{' '}
        <a href={`/${locale}/logout`} className="font-semibold text-primary underline-offset-4 hover:underline">{t.signOut}</a>
      </p>
    </div>
  );
}

export function ForgotPasswordForm({ action, t, locale }: { action: Action; t: Dict['auth']; locale: Locale }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      <ErrorBanner message={state.error} />
      <Field id="email" label={t.email} Icon={Mail} ltr>
        <input id="email" name="email" type="email" required autoFocus autoComplete="email" inputMode="email" defaultValue={state.values?.email} className="input input-icon" dir="ltr" />
      </Field>
      <SubmitButton>{t.sendCode}</SubmitButton>
      <p className="text-center text-sm">
        <Link href={`/${locale}/login`} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">{t.backToLogin}</Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm({ action, t, locale, email }: { action: Action; t: Dict['auth']; locale: Locale; email: string }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-5">
      <ErrorBanner message={state.error} />
      <input type="hidden" name="email" value={state.values?.email ?? email} />
      <Field id="code" label={t.code} Icon={KeyRound} hint={t.codeHint} ltr>
        <CodeInput />
      </Field>
      <Field id="password" label={t.newPassword} Icon={Lock} hint={t.passwordHint} ltr>
        <PasswordInput id="password" t={t} autoComplete="new-password" minLength={10} hintId="password-hint" />
      </Field>
      <Field id="confirm" label={t.confirmPassword} Icon={Lock} error={state.fields?.confirm} ltr>
        <PasswordInput id="confirm" name="confirm" t={t} autoComplete="new-password" minLength={10} />
      </Field>
      <SubmitButton>{t.resetSubmit}</SubmitButton>
      <p className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-center text-sm">
        <Link href={`/${locale}/forgot-password`} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">{t.askAgain}</Link>
        <Link href={`/${locale}/login`} className="inline-flex min-h-11 items-center font-semibold text-muted underline-offset-4 hover:underline">{t.backToLogin}</Link>
      </p>
    </form>
  );
}
