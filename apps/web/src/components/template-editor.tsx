'use client';

import { AlertCircle, Check, Loader2, RotateCcw } from 'lucide-react';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { resetTemplate, saveTemplate, type SettingsState } from '@/app/actions/settings';
import type { TemplateItem } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

const VARS = ['customer_name', 'ticket_number', 'device', 'shop_name', 'estimate', 'tracking_url'] as const;

/** One message wording: textarea, "add detail" chips, and a live preview built from sample data. */
export function TemplateEditor({ item, locale, t, sample, disabled }: { item: TemplateItem; locale: Locale; t: Dict; sample: Record<string, string>; disabled: boolean }) {
  const tt = t.settings.templates;
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(item.body);
  // When the server wording changes (e.g. after "Restore default"), show it.
  useEffect(() => setText(item.body), [item.body]);
  const [state, action] = useActionState(saveTemplate.bind(null, locale, item.event), {} as SettingsState);
  const [resetting, startReset] = useTransition();
  const [resetOk, setResetOk] = useState(false);

  const insert = (key: string) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setRangeText(`{${key}}`, el.selectionStart, el.selectionEnd, 'end');
    setText(el.value);
  };

  // The message is written in the SHOP's language, which can differ from the language of the screen.
  const dir = item.locale === 'ar' ? 'rtl' : 'ltr';
  const preview = text.replace(/\{([a-z_]+)\}/g, (_m, k: string) => sample[k] ?? '').replace(/\s{2,}/g, ' ').trim();

  return (
    <form action={action} className="space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display font-semibold tracking-tight">{tt.events[item.event]}</h3>
        <span className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: item.custom ? 'var(--primary-soft)' : 'var(--surface-2)', color: item.custom ? 'var(--primary)' : 'var(--muted)' }}>
          {item.custom ? tt.custom : tt.default}
        </span>
      </div>

      <textarea
        ref={ref}
        name="body"
        required
        minLength={5}
        maxLength={600}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={disabled}
        aria-label={tt.events[item.event]}
        dir={dir}
        lang={item.locale}
        className="input"
        style={{ minHeight: '7rem' }}
      />

      {!disabled && (
        <div>
          <p className="mb-2 text-xs font-bold tracking-wide text-muted uppercase">{tt.insert}</p>
          <div className="flex flex-wrap gap-2">
            {VARS.map((v) => (
              <button key={v} type="button" onClick={() => insert(v)} className="min-h-10 rounded-full border px-3.5 text-sm font-semibold transition-colors hover:bg-primary-soft hover:text-primary" style={{ borderColor: 'var(--border-strong)' }}>
                + {tt.vars[v]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)' }} aria-live="polite">
        <p className="mb-1.5 text-xs font-bold tracking-wide text-muted uppercase">{tt.preview}</p>
        <p dir={dir} lang={item.locale} className="text-sm leading-relaxed [overflow-wrap:anywhere]">{preview || '…'}</p>
      </div>

      {state.error && (
        <p role="alert" className="flex items-start gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {state.error}</p>
      )}
      {(state.ok || resetOk) && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {resetOk ? tt.resetDone : tt.saved}</p>
      )}

      {!disabled && (
        <div className="flex flex-wrap gap-2.5">
          <div className="min-w-44 flex-1 sm:flex-none"><SubmitButton>{tt.save}</SubmitButton></div>
          {item.custom && (
            <button
              type="button"
              disabled={resetting}
              onClick={() =>
                startReset(async () => {
                  const r = await resetTemplate(locale, item.event);
                  if (r.ok) setResetOk(true);
                })
              }
              className="btn btn-ghost"
            >
              {resetting ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <RotateCcw aria-hidden className="size-4" />}
              {tt.reset}
            </button>
          )}
        </div>
      )}
    </form>
  );
}
