'use client';

import { Copy, ExternalLink, Lightbulb, MessageSquareReply, ShieldAlert } from 'lucide-react';
import { useState, useTransition } from 'react';
import { aiDiagnoseAction, aiReplyAction, type AiResult } from '@/app/actions/work';
import { fill, type Dict, type Locale } from '@/lib/i18n';

/**
 * AI assistant on a repair (ai module): probable causes for the technician, and a draft reply to a customer's message.
 * Nothing is ever sent by itself: staff read the draft, copy it or open it in their own WhatsApp.
 */
export function AiPanel({ ticketId, customerPhone, usage, locale, t }: {
  ticketId: string; customerPhone: string; usage: { used: number; limit: number }; locale: Locale; t: Dict;
}) {
  const a = t.ai;
  const [diag, setDiag] = useState<AiResult>({});
  const [reply, setReply] = useState<AiResult>({});
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<'diag' | 'reply' | null>(null);
  const [, start] = useTransition();

  const runDiag = () => {
    setBusy('diag');
    start(async () => {
      setDiag(await aiDiagnoseAction(locale, ticketId));
      setBusy(null);
    });
  };
  const runReply = () => {
    setBusy('reply');
    start(async () => {
      const r = await aiReplyAction(locale, ticketId, message);
      setReply(r);
      setDraft(r.text ?? '');
      setCopied(false);
      setBusy(null);
    });
  };
  const copy = async () => {
    await navigator.clipboard.writeText(draft).catch(() => undefined);
    setCopied(true);
  };
  const wa = /^\+\d{7,15}$/.test(customerPhone) ? `https://wa.me/${customerPhone.slice(1)}?text=${encodeURIComponent(draft)}` : null;

  return (
    <div className="space-y-5">
      <p className="flex items-start gap-2 rounded-2xl p-3 text-xs text-muted" style={{ background: 'var(--surface-2)' }}>
        <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {a.privacy}
      </p>

      <section className="space-y-2">
        <button type="button" disabled={busy !== null} onClick={runDiag} className="btn btn-ghost btn-sm w-full">
          <Lightbulb aria-hidden className="size-4" /> {busy === 'diag' ? a.working : a.diagnose}
        </button>
        <p className="text-xs text-muted">{a.diagnoseHint}</p>
        {diag.text && <div className="rounded-2xl p-3.5 text-sm leading-relaxed whitespace-pre-line" style={{ background: 'var(--primary-soft)' }}>{diag.text}</div>}
        {diag.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{diag.error}</p>}
      </section>

      <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
        <p className="font-semibold">{a.reply}</p>
        <label htmlFor={`ai-msg-${ticketId}`} className="label">{a.replyLabel}</label>
        <textarea id={`ai-msg-${ticketId}`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} rows={3} placeholder={a.replyPlaceholder} className="input" />
        <button type="button" disabled={busy !== null || !message.trim()} onClick={runReply} className="btn btn-primary btn-sm w-full">
          <MessageSquareReply aria-hidden className="size-4" /> {busy === 'reply' ? a.working : a.draftBtn}
        </button>
        {reply.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{reply.error}</p>}
        {reply.text !== undefined && (
          <div className="space-y-2">
            <textarea aria-label={a.draftBtn} value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} className="input" />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={copy} className="btn btn-ghost btn-sm"><Copy aria-hidden className="size-4" /> {copied ? a.copied : a.copy}</button>
              {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm"><ExternalLink aria-hidden className="size-4" /> {a.openWa}</a>}
            </div>
          </div>
        )}
      </section>
      <p className="text-xs text-muted">{fill(a.usage, { used: usage.used, limit: usage.limit })}</p>
    </div>
  );
}
