'use client';

import { AlertCircle, Banknote, CalendarClock, FileText, KeyRound, Lightbulb, Phone, ScanBarcode, Smartphone, Tag, User, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useActionState, useCallback, useEffect, useState } from 'react';
import type { RepairState } from '@/app/actions/tickets';
import type { Assignee, PriceHint } from '@/lib/api';
import { formatMoney, toMinorUnits } from '@/lib/countries';
import { addDays, dayOf } from '@/lib/dates';
import { formatDuration } from '@/lib/timeline';
import { BRANDS, modelsFor } from '@/lib/device-models';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { ImeiScanner } from './imei-scanner';
import { SubmitButton } from './submit-button';

type Action = (prev: RepairState, form: FormData) => Promise<RepairState>;

/** Sets a form control's value the way typing would, so the form's `input` listener (live preview) sees it. */
function setFieldValue(id: string, value: string) {
  const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  if (!el) return null;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return el;
}

const chip = 'min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors hover:bg-primary-soft hover:text-primary';
const chipStyle = { borderColor: 'var(--border-strong)', background: 'var(--surface)' };
const chipOn = { borderColor: 'var(--primary)', background: 'var(--primary-soft)', color: 'var(--primary)' };

function Field({ id, label, Icon, error, hint, children, ltr = false }: { id: string; label: string; Icon?: LucideIcon; error?: string; hint?: string; children: React.ReactNode; ltr?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="relative" dir={ltr ? 'ltr' : undefined}>
        {Icon && <Icon aria-hidden className="pointer-events-none absolute start-4 top-[1.625rem] size-5 -translate-y-1/2 text-muted" />}
        {children}
      </div>
      {hint && !error && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {error && (
        <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} id={`${id}-err`} role="alert" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {error}
        </motion.p>
      )}
    </div>
  );
}

const describedBy = (id: string, hasHint: boolean, error?: string) => (error ? `${id}-err` : hasHint ? `${id}-hint` : undefined);

function Section({ title, Icon, children }: { title: string; Icon: LucideIcon; children: React.ReactNode }) {
  return (
    <fieldset className="glass space-y-5 p-5 sm:p-6">
      <legend className="sr-only">{title}</legend>
      <h2 className="font-display flex items-center gap-3 text-lg font-semibold tracking-tight">
        <span className="grid size-9 place-items-center rounded-xl bg-primary-soft text-primary"><Icon aria-hidden className="size-[1.15rem]" /></span>
        {title}
      </h2>
      {children}
    </fieldset>
  );
}

/** Live preview: the same card staff will see on the board, filling in as they type. */
function Preview({ v, t, locale, currency }: { v: Record<string, string>; t: Dict['repair']; locale: Locale; currency: string }) {
  const device = [v.brand, v.model].filter(Boolean).join(' ');
  const minor = toMinorUnits(v.estimate ?? '', currency);
  const initials = (v.name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  const ph = 'text-muted/60';
  return (
    <div aria-hidden>
      <p className="eyebrow mb-3">{t.previewTitle}</p>
      <div className="glass p-5" style={{ borderRadius: '1.25rem' }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="rounded-lg px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--surface-2)' }}>#—</span>
            <p className={`font-display mt-2 truncate text-lg font-semibold tracking-tight ${device ? '' : ph}`}>{device || t.device}</p>
          </div>
          {minor !== null && !Number.isNaN(minor) && (
            <span className="shrink-0 rounded-xl px-2.5 py-1 text-sm font-bold tabular-nums" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
              {formatMoney(minor, currency, locale)}
            </span>
          )}
        </div>
        <p className={`mt-2 line-clamp-3 min-h-10 text-sm ${v.problem ? 'text-muted' : ph}`}>{v.problem || t.problemPlaceholder}</p>
        <div className="mt-3 flex gap-1">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="h-1.5 flex-1 rounded-full" style={{ background: i === 0 ? 'var(--grad)' : 'var(--surface-2)' }} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-full text-xs font-bold" style={{ background: 'var(--surface-2)' }}>{initials || <User className="size-4 text-muted" />}</span>
          <div className="min-w-0 text-sm">
            <p className={`truncate font-semibold ${v.name ? '' : ph}`}>{v.name || t.name}</p>
            <p className={`truncate text-xs tabular-nums ${v.phone ? 'text-muted' : ph}`} dir="ltr">{v.phone || '+216 …'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RepairForm({ action, t, currency, common, locale, initial, assignees = [], shopIssues = [] }: { action: Action; t: Dict['repair']; currency: string; common: Dict['common']; locale: Locale; initial?: Record<string, string>; assignees?: Assignee[]; shopIssues?: string[] }) {
  const issues = shopIssues.length ? shopIssues : t.issues;
  const [state, formAction] = useActionState(action, {});
  const f = state.fields ?? {};
  const v = state.values ?? initial ?? {};
  const [preview, setPreview] = useState<Record<string, string>>(v);
  useEffect(() => setPreview(state.values ?? {}), [state.values]);

  // Brand pills write into the real input and fire `input`, so the preview and form stay in sync.
  const pickBrand = (b: string) => {
    if (setFieldValue('brand', b)) document.getElementById('model')?.focus();
  };

  // Issue pills add to the description ("Cracked screen, Weak battery"); a second tap does not add it twice.
  const addIssue = (issue: string) => {
    const current = (document.getElementById('problem') as HTMLTextAreaElement | null)?.value.trim() ?? '';
    if (current.toLowerCase().includes(issue.toLowerCase())) return;
    setFieldValue('problem', current ? `${current.replace(/[,.\s]+$/, '')}, ${issue}` : issue);
  };

  // "Today" comes from the device clock, read after mounting so the server and browser render the same HTML.
  const [today, setToday] = useState('');
  useEffect(() => setToday(dayOf(new Date())), []);
  const quickDays = today ? [0, 1, 2, 3].map((n) => ({ n, day: addDays(today, n) })) : [];
  const dayLabel = (n: number) => (n === 0 ? t.today : n === 1 ? t.tomorrow : fill(t.inDays, { n }));
  const models = modelsFor(preview.brand ?? '');

  // Assisted quote: what the shop usually charged for this model and issue (first part of the description).
  const [hint, setHint] = useState<PriceHint | null>(null);
  const hintModel = (preview.model ?? '').trim();
  const hintIssue = (preview.problem ?? '').split(',')[0].trim().slice(0, 60);
  useEffect(() => {
    if (hintModel.length < 2) return setHint(null);
    // A cancellable GET (not a server action, which would queue in front of the form's submit). Failures just hide the hint.
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      const q = new URLSearchParams({ model: hintModel, issue: hintIssue });
      fetch(`/${locale}/new/hint?${q}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<PriceHint | null>) : null))
        .then((h) => setHint(h && h.count > 0 ? h : null))
        .catch(() => undefined);
    }, 600);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [hintModel, hintIssue, locale]);
  const money = (m: number | null) => formatMoney(m, currency, locale);
  const hours = (h: number) => formatDuration(h * 3_600_000, locale);
  const onImei = useCallback((imei: string) => void setFieldValue('imei', imei), []);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <form
        action={formAction}
        onInput={(e) => setPreview(Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>)}
        className="space-y-5"
      >
        {state.error && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: 'color-mix(in srgb, var(--danger) 12%, transparent)', color: 'var(--danger)' }}>
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {state.error}
          </div>
        )}

        <Section title={t.customer} Icon={User}>
          <Field id="phone" label={t.phone} Icon={Phone} hint={t.phoneHint} error={f.phone} ltr>
            <input id="phone" name="phone" required autoFocus type="tel" inputMode="tel" autoComplete="off" dir="ltr" placeholder="+216 20 123 456" aria-invalid={!!f.phone} aria-describedby={describedBy('phone', true, f.phone)} defaultValue={v.phone} className="input input-icon" />
          </Field>
          <Field id="name" label={t.name} Icon={User} error={f.name}>
            <input id="name" name="name" required maxLength={120} autoComplete="off" aria-invalid={!!f.name} defaultValue={v.name} className="input input-icon" />
          </Field>
        </Section>

        <Section title={t.device} Icon={Smartphone}>
          <div>
            <div role="group" aria-label={t.brand} className="flex flex-wrap gap-2">
              {BRANDS.map((b) => (
                <motion.button key={b} type="button" whileTap={{ scale: 0.94 }} onClick={() => pickBrand(b)} aria-pressed={preview.brand === b} className={chip} style={preview.brand === b ? chipOn : chipStyle}>
                  {b}
                </motion.button>
              ))}
            </div>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="brand" label={t.brand} Icon={Tag} error={f.brand}>
              <input id="brand" name="brand" required maxLength={60} placeholder={t.brandPlaceholder} autoComplete="off" aria-invalid={!!f.brand} defaultValue={v.brand} className="input input-icon" />
            </Field>
            <Field id="model" label={t.model} Icon={Smartphone} error={f.model}>
              <input id="model" name="model" required maxLength={100} placeholder={t.modelPlaceholder} autoComplete="off" list="model-suggestions" aria-invalid={!!f.model} defaultValue={v.model} className="input input-icon" />
              {/* Suggestions for the chosen brand while typing; any other model can still be typed */}
              <datalist id="model-suggestions">
                {models.map((m) => <option key={m} value={m} />)}
              </datalist>
            </Field>
          </div>
          <Field id="imei" label={`${t.imei} (${common.optional})`} Icon={ScanBarcode} hint={t.imeiHint} error={f.imei} ltr>
            <input id="imei" name="imei" inputMode="numeric" pattern="[0-9 ]*" maxLength={20} autoComplete="off" dir="ltr" aria-invalid={!!f.imei} aria-describedby={describedBy('imei', true, f.imei)} defaultValue={v.imei} className="input input-icon" />
          </Field>
          <ImeiScanner labels={{ scan: t.scan, title: t.scanTitle, hint: t.scanHint, unsupported: t.scanUnsupported, denied: t.scanDenied, close: common.cancel }} onCode={onImei} />
        </Section>

        <Section title={t.issue} Icon={FileText}>
          <div role="group" aria-label={t.commonIssues}>
            <p className="label">{t.commonIssues}</p>
            <div className="flex flex-wrap gap-2">
              {issues.map((issue) => (
                <motion.button key={issue} type="button" whileTap={{ scale: 0.94 }} onClick={() => addIssue(issue)} className={chip} style={(preview.problem ?? '').toLowerCase().includes(issue.toLowerCase()) ? chipOn : chipStyle}>
                  {issue}
                </motion.button>
              ))}
            </div>
          </div>
          <Field id="problem" label={t.problem} error={f.problem}>
            <textarea id="problem" name="problem" required minLength={2} maxLength={2000} placeholder={t.problemPlaceholder} aria-invalid={!!f.problem} defaultValue={v.problem} className="input" />
          </Field>
          <Field id="estimate" label={`${t.estimate} (${currency}, ${common.optional})`} Icon={Banknote} error={f.estimateAmount ?? f.estimate} ltr>
            <input id="estimate" name="estimate" inputMode="decimal" autoComplete="off" dir="ltr" placeholder="0" aria-invalid={!!(f.estimate ?? f.estimateAmount)} defaultValue={v.estimate} className="input input-icon" />
          </Field>
          {hint && hint.median !== null && (
            <p role="status" className="-mt-2 flex items-start gap-2 rounded-2xl p-3 text-sm" style={{ background: 'var(--primary-soft)' }}>
              <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                {fill(t.priceHint, { price: money(hint.median), n: hint.count, min: money(hint.min), max: money(hint.max) })}
                {hint.medianHours !== null && <> · {fill(t.priceHintTime, { time: hours(hint.medianHours) })}</>}
              </span>
            </p>
          )}

          <div>
            <label htmlFor="promised" className="label">{t.promised} ({common.optional})</label>
            {quickDays.length > 0 && (
              <div role="group" aria-label={t.promised} className="mb-3 flex flex-wrap gap-2">
                {quickDays.map(({ n, day }) => (
                  <motion.button key={n} type="button" whileTap={{ scale: 0.94 }} onClick={() => setFieldValue('promised', preview.promised === day ? '' : day)} aria-pressed={preview.promised === day} className={chip} style={preview.promised === day ? chipOn : chipStyle}>
                    {dayLabel(n)}
                  </motion.button>
                ))}
              </div>
            )}
            <div className="relative">
              <CalendarClock aria-hidden className="pointer-events-none absolute start-4 top-[1.625rem] size-5 -translate-y-1/2 text-muted" />
              <input id="promised" name="promised" type="date" min={today || undefined} aria-invalid={!!f.promised} aria-describedby={f.promised ? 'promised-err' : 'promised-hint'} defaultValue={v.promised} className="input input-icon" />
            </div>
            {f.promised ? (
              <p id="promised-err" role="alert" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="size-4" /> {f.promised}</p>
            ) : (
              <p id="promised-hint" className="hint">{t.promisedHint}</p>
            )}
          </div>

          {assignees.length > 0 && (
            <Field id="assignee" label={t.assignee} hint={t.assigneeHint}>
              <select id="assignee" name="assignee" defaultValue={v.assignee ?? ''} aria-describedby="assignee-hint" className="input">
                <option value="">{t.assigneeAuto}</option>
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </Field>
          )}
          <details open={!!v.passcode} className="group rounded-2xl border" style={{ borderColor: 'var(--border-strong)' }}>
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 font-semibold [&::-webkit-details-marker]:hidden">
              <KeyRound aria-hidden className="size-5 text-muted" /> {t.passcode} <span className="font-normal text-muted">({common.optional})</span>
            </summary>
            <div className="px-4 pb-4">
              <input id="passcode" name="passcode" maxLength={100} autoComplete="off" dir="ltr" aria-describedby="passcode-hint" defaultValue={v.passcode} className="input" />
              <p id="passcode-hint" className="hint">{t.passcodeHint}</p>
            </div>
          </details>
        </Section>

        {/* Sticks above the mobile dock so the main action is always under the thumb */}
        <div className="sticky bottom-28 z-10 lg:static">
          <SubmitButton>{t.submit}</SubmitButton>
        </div>
      </form>

      <aside className="sticky top-8 hidden lg:block">
        <Preview v={preview} t={t} locale={locale} currency={currency} />
      </aside>
    </div>
  );
}
