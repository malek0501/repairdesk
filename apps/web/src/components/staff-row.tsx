'use client';

import { AlertCircle, Ban, Check, ChevronDown, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useActionState, useState, useTransition } from 'react';
import { resetStaffPasswordAction, updateStaffAction, type SettingsState } from '@/app/actions/settings';
import type { StaffMember } from '@/lib/api';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

const ROLES = ['manager', 'technician', 'cashier'] as const;

/** One team member. Owner and "you" are shown but never get a Manage panel (the API refuses them too). */
export function StaffRow({ member, isSelf, locale, t }: { member: StaffMember; isSelf: boolean; locale: Locale; t: Dict }) {
  const tm = t.settings.team;
  const manageable = member.role !== 'owner' && !isSelf;
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [role, setRole] = useState(member.role);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, pwAction] = useActionState(resetStaffPasswordAction.bind(null, locale, member.id), {} as SettingsState);
  const disabled = member.status === 'disabled';

  const run = (change: { role?: string; status?: 'active' | 'disabled' }, okText: string) =>
    start(async () => {
      setMsg(null);
      const r = await updateStaffAction(locale, member.id, change);
      setMsg({ ok: r.ok, text: r.ok ? okText : tm.updateError });
    });

  const initials = member.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

  return (
    <li className="rounded-2xl" style={{ background: 'var(--surface-2)', opacity: disabled && !open ? 0.75 : 1 }}>
      <div className="flex items-center gap-3.5 p-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold text-white" style={{ background: disabled ? 'var(--muted)' : 'var(--grad)' }} aria-hidden>{initials}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {member.name}
            {isSelf && <span className="ms-2 text-xs font-bold text-primary">{tm.you}</span>}
          </p>
          <p className="truncate text-sm text-muted" dir="ltr">{member.email}</p>
        </div>
        <div className="shrink-0 text-end">
          <p className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>{t.settings.roles[member.role]}</p>
          {disabled && <p className="mt-1 flex items-center justify-end gap-1 text-xs font-semibold" style={{ color: 'var(--danger)' }}><Ban aria-hidden className="size-3" /> {tm.disabled}</p>}
        </div>
        {manageable && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="btn btn-ghost btn-sm shrink-0 !px-3">
            <span className="hidden sm:inline">{open ? tm.closePanel : tm.manage}</span>
            <ChevronDown aria-hidden className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
            <span className="sr-only sm:hidden">{tm.manage}</span>
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && manageable && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-6 border-t p-4 sm:p-5" style={{ borderColor: 'var(--border-strong)' }}>
              {/* role */}
              <fieldset>
                <legend className="label">{tm.changeRole}</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {ROLES.map((r) => (
                    <label key={r} className="flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 text-sm transition-colors has-[:checked]:border-[var(--primary)] has-[:checked]:bg-primary-soft" style={{ borderColor: 'var(--border-strong)', background: 'var(--surface)' }}>
                      <input type="radio" name={`role-${member.id}`} value={r} checked={role === r} onChange={() => setRole(r)} className="mt-1 size-4 accent-[var(--primary)]" />
                      <span><span className="block font-semibold">{t.settings.roles[r]}</span><span className="text-muted">{tm.roleHints[r]}</span></span>
                    </label>
                  ))}
                </div>
                <p className="hint">{tm.roleNote}</p>
                <button type="button" disabled={pending || role === member.role} onClick={() => run({ role }, tm.roleSaved)} className="btn btn-primary btn-sm mt-3">
                  {pending && <Loader2 aria-hidden className="size-4 animate-spin" />} {tm.saveRole}
                </button>
              </fieldset>

              {/* access */}
              <div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (!disabled && !window.confirm(fill(tm.confirmDisable, { name: member.name }))) return;
                    run({ status: disabled ? 'active' : 'disabled' }, disabled ? tm.enabledDone : tm.disabledDone);
                  }}
                  className="btn btn-ghost btn-sm"
                  style={disabled ? undefined : { color: 'var(--danger)' }}
                >
                  {disabled ? <ShieldCheck aria-hidden className="size-4" /> : <Ban aria-hidden className="size-4" />}
                  {disabled ? tm.enable : tm.disable}
                </button>
              </div>

              {/* password */}
              <form action={pwAction}>
                <p className="label flex items-center gap-2"><KeyRound aria-hidden className="size-4 text-muted" /> {tm.resetTitle}</p>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" dir="ltr" aria-label={tm.resetNew} placeholder={tm.resetNew} className="input sm:flex-1" />
                  <div className="sm:w-56"><SubmitButton className="btn-ghost">{tm.resetSubmit}</SubmitButton></div>
                </div>
                <p className="hint">{tm.passwordHint}</p>
                {pw.ok && <p role="status" className="mt-2 flex items-start gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="mt-0.5 size-4 shrink-0" /> {fill(tm.resetDone, { name: member.name })}</p>}
                {pw.error && <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {pw.error}</p>}
              </form>

              {msg && (
                <p role={msg.ok ? 'status' : 'alert'} className="flex items-center gap-1.5 text-sm font-medium" style={{ color: msg.ok ? 'var(--success)' : 'var(--danger)' }}>
                  {msg.ok ? <Check aria-hidden className="size-4" /> : <AlertCircle aria-hidden className="size-4" />} {msg.text}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}
