'use client';

import { AlertCircle, BellOff, BellRing, Loader2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { setCustomerOptOut } from '@/app/actions/ticket-detail';
import type { Dict, Locale } from '@/lib/i18n';

/** Lets staff honour a customer's wish to stop receiving automatic messages (and resume them). */
export function OptOutToggle({ customerId, optedOut, locale, t }: { customerId: string; optedOut: boolean; locale: Locale; t: Dict }) {
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const c = t.customersPage;

  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: optedOut ? 'var(--st-cancelled-bg)' : 'var(--st-ready-bg)', color: optedOut ? 'var(--st-cancelled-fg)' : 'var(--st-ready-fg)' }}>
          {optedOut ? <BellOff aria-hidden className="size-5" /> : <BellRing aria-hidden className="size-5" />}
        </span>
        <p className="min-w-0 flex-1 text-sm font-medium">{optedOut ? c.messagesOff : c.messagesOn}</p>
      </div>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setFailed(false);
            const r = await setCustomerOptOut(locale, customerId, !optedOut);
            if (!r.ok) setFailed(true);
          })
        }
        className="btn btn-ghost btn-sm mt-3 w-full"
      >
        {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
        {optedOut ? c.optIn : c.optOut}
      </button>
      {failed && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {c.saveFailed}
        </p>
      )}
    </div>
  );
}
