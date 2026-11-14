'use client';

import { AlertCircle, ExternalLink } from 'lucide-react';
import { markWhatsappOpened } from '@/app/actions/ticket-detail';
import type { WhatsappLinks } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';

// Which message makes sense right now for each status (the others stay available).
const SUGGESTED: Record<string, string> = {
  received: 'ticket_received',
  awaiting_approval: 'awaiting_approval',
  awaiting_parts: 'awaiting_parts',
  ready: 'ready',
};

/**
 * Notify the customer from the SHOP'S OWN WhatsApp: each button is a plain link (wa.me) that opens WhatsApp with the text
 * already written. We do not send anything ourselves, so there is no account to connect and no risk for the shop's number.
 */
export function WhatsappPanel({ ticketId, status, data, locale, t, reminderDue = false }: { ticketId: string; status: string; data: WhatsappLinks; locale: Locale; t: Dict; reminderDue?: boolean }) {
  const w = t.wa;
  const blocked = !data.valid || data.optedOut;
  // A ready device not collected after the shop's reminder delay: the reminder becomes the suggested message.
  const suggested = status === 'ready' && reminderDue ? 'pickup_reminder' : SUGGESTED[status];
  // The pick-up reminder only makes sense while the device is ready and waiting.
  const links = data.links.filter((l) => l.event !== 'pickup_reminder' || status === 'ready');

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{w.intro}</p>
      {!data.valid && (
        <p role="alert" className="flex items-start gap-2 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {w.invalid}
        </p>
      )}
      {data.valid && data.optedOut && (
        <p role="alert" className="flex items-start gap-2 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> {w.optedOut}
        </p>
      )}
      <ul className="space-y-3">
        {links.map((l) => {
          const primary = l.event === suggested;
          return (
            <li key={l.event} className="rounded-2xl p-3.5" style={{ background: primary ? 'var(--primary-soft)' : 'var(--surface-2)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {w.events[l.event]}
                  {primary && <span className="ms-2 rounded-full px-2 py-0.5 text-xs font-bold text-primary" style={{ background: 'var(--surface)' }}>{w.suggested}</span>}
                </p>
                {blocked ? (
                  <span className="btn btn-ghost btn-sm pointer-events-none opacity-50" aria-disabled>{w.open}</span>
                ) : (
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void markWhatsappOpened(locale, ticketId, l.event)}
                    className={`btn btn-sm ${primary ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    <ExternalLink aria-hidden className="size-4" /> {w.open}
                  </a>
                )}
              </div>
              {primary ? (
                <p className="mt-2 text-sm text-muted [overflow-wrap:anywhere]">{l.body}</p>
              ) : (
                <details className="mt-1.5 text-sm text-muted">
                  <summary className="inline-flex min-h-8 cursor-pointer items-center font-semibold underline-offset-4 hover:underline">{w.preview}</summary>
                  <p className="mt-1 [overflow-wrap:anywhere]">{l.body}</p>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
