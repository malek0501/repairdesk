'use client';

import { TICKET_TRANSITIONS, type TicketStatus } from '@repairdesk/shared';
import { AlertCircle, ArrowRight, Loader2, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, useTransition } from 'react';
import { moveTicket } from '@/app/actions/tickets';
import type { Dict, Locale } from '@/lib/i18n';
import { StatusBadge } from './status-badge';

// The single most likely next step is highlighted; every other legal transition is still one tap away.
const PRIMARY_NEXT: Record<string, string> = {
  received: 'diagnosed',
  diagnosed: 'repairing',
  awaiting_approval: 'repairing',
  awaiting_parts: 'repairing',
  repairing: 'ready',
  ready: 'picked_up',
};

export function TicketActions({ ticketId, status, locale, t }: { ticketId: string; status: string; locale: Locale; t: Dict }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  const options = (TICKET_TRANSITIONS[status as TicketStatus] ?? []).filter((s) => s !== 'cancelled');
  const canCancel = (TICKET_TRANSITIONS[status as TicketStatus] ?? []).includes('cancelled');

  const go = (to: string) => {
    if (to === 'cancelled' && !window.confirm(t.detail.confirmCancel)) return;
    setError(undefined);
    setBusy(to);
    start(async () => {
      const res = await moveTicket(locale, ticketId, to);
      if (!res.ok) setError(res.error ?? t.board.moveFailed);
      setBusy(null);
    });
  };

  if (options.length === 0 && !canCancel) {
    return <p className="rounded-2xl px-4 py-3 text-sm font-medium text-muted" style={{ background: 'var(--surface-2)' }}>{t.detail.closed}</p>;
  }

  return (
    <div>
      <p className="eyebrow mb-3">{t.detail.moveTo}</p>
      <div className="flex flex-wrap gap-2.5">
        {options.map((s) => {
          const primary = s === PRIMARY_NEXT[status];
          return (
            <motion.button
              key={s}
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={pending}
              onClick={() => go(s)}
              className={`btn ${primary ? 'btn-primary' : 'btn-ghost'} ${primary ? 'w-full sm:w-auto' : ''}`}
            >
              {busy === s && pending ? <Loader2 aria-hidden className="size-5 animate-spin" /> : null}
              {primary ? t.status[s] : <StatusBadge status={s} label={t.status[s]} />}
              {primary && !(busy === s && pending) && <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />}
            </motion.button>
          );
        })}
      </div>

      {canCancel && (
        <button type="button" disabled={pending} onClick={() => go('cancelled')} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold transition-colors hover:bg-[color-mix(in_srgb,var(--danger)_10%,transparent)]" style={{ color: 'var(--danger)' }}>
          <XCircle aria-hidden className="size-4" /> {t.detail.cancelRepair}
        </button>
      )}

      {error && (
        <p role="alert" className="mt-3 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {error}
        </p>
      )}
    </div>
  );
}
