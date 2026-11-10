'use client';

import { Check, X } from 'lucide-react';
import { useActionState } from 'react';
import { answerQuoteAction, type PublicQuoteState } from '@/app/actions/quote-public';
import type { PublicQuote } from '@/lib/api';
import { formatMoney } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';

/** The customer's side: see the new price, confirm with the last 4 digits of their phone, accept or decline. */
export function QuoteDecision({ token, quote, locale, t }: { token: string; quote: PublicQuote; locale: Locale; t: Dict }) {
  const p = t.quote.pub;
  const [state, action, pending] = useActionState(answerQuoteAction.bind(null, locale, token), {} as PublicQuoteState);
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: quote.timezone });
  const price = formatMoney(quote.amount, quote.currency, locale);
  const message = state.result && p[state.result === 'invalid_code' ? 'invalid' : state.result];
  const closed = state.result === 'locked' || state.result === 'expired' || state.result === 'none' || state.result === 'accepted' || state.result === 'declined';

  return (
    <section className="glass mb-5 p-6 sm:p-7" aria-labelledby="quote-h">
      <h2 id="quote-h" className="font-display text-lg font-semibold tracking-tight">{p.title}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        {quote.previousAmount !== null && (
          <div className="rounded-2xl p-3.5" style={{ background: 'var(--surface-2)' }}>
            <dt className="eyebrow">{p.before}</dt>
            <dd className="font-display mt-1 text-lg font-semibold tabular-nums line-through decoration-1 opacity-60">{formatMoney(quote.previousAmount, quote.currency, locale)}</dd>
          </div>
        )}
        <div className={`rounded-2xl p-3.5 ${quote.previousAmount === null ? 'col-span-2' : ''}`} style={{ background: 'var(--primary-soft)' }}>
          <dt className="eyebrow">{p.now}</dt>
          <dd className="font-display mt-1 text-2xl font-semibold tabular-nums">{price}</dd>
        </div>
      </dl>
      {quote.reason && (
        <p className="mt-4 text-sm leading-relaxed [overflow-wrap:anywhere]"><span className="font-semibold">{p.reason} : </span>{quote.reason}</p>
      )}
      <p className="mt-2 text-xs text-muted">{fill(p.valid, { date: fmt.format(new Date(quote.expiresAt)) })}</p>

      {quote.locked || state.result === 'locked' ? (
        <p role="alert" className="mt-5 text-sm font-semibold" style={{ color: 'var(--danger)' }}>{p.locked}</p>
      ) : closed ? (
        <p role="status" className="mt-5 text-sm font-semibold" style={{ color: state.result === 'accepted' ? 'var(--success)' : undefined }}>{message}</p>
      ) : (
        <form action={action} className="mt-5 space-y-4">
          <div>
            <label htmlFor="quote-code" className="label">{p.codeLabel}</label>
            <input id="quote-code" name="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} minLength={4} required autoComplete="off" dir="ltr" className="input text-center text-xl tracking-[0.4em]" />
            <p className="hint">{p.codeHint}</p>
          </div>
          {message && <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--danger)' }}>{message}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="submit" name="accept" value="true" disabled={pending} className="btn btn-primary"><Check aria-hidden className="size-5" /> {p.accept}</button>
            <button type="submit" name="accept" value="false" disabled={pending} className="btn btn-ghost"><X aria-hidden className="size-5" /> {p.decline}</button>
          </div>
        </form>
      )}
    </section>
  );
}
