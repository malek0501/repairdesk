'use client';

import { Eye, EyeOff, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { revealPasscode } from '@/app/actions/ticket-detail';
import type { Dict } from '@/lib/i18n';

/** The passcode is fetched only on demand (every fetch is audited server-side) and auto-hides after 15 seconds. */
export function PasscodeReveal({ ticketId, hasPasscode, t }: { ticketId: string; hasPasscode: boolean; t: Dict }) {
  const [code, setCode] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (code === null) return;
    const id = setTimeout(() => setCode(null), 15_000);
    return () => clearTimeout(id);
  }, [code]);

  if (!hasPasscode) {
    return <p className="text-sm text-muted">{t.detail.passcodeNone}</p>;
  }

  const show = () =>
    start(async () => {
      setMsg(null);
      const r = await revealPasscode(ticketId);
      if (r.ok) setCode(r.passcode);
      else setMsg(r.reason === 'denied' ? t.detail.passcodeDenied : r.reason === 'none' ? t.detail.passcodeNone : t.board.moveFailed);
    });

  return (
    <div>
      {code !== null ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3" style={{ background: 'var(--primary-soft)' }}>
          <span className="font-display text-2xl font-semibold tracking-[0.12em] tabular-nums" dir="ltr">{code}</span>
          <button type="button" onClick={() => setCode(null)} className="btn btn-ghost btn-sm">
            <EyeOff aria-hidden className="size-4" /> {t.detail.hidePasscode}
          </button>
        </div>
      ) : (
        <button type="button" onClick={show} disabled={pending} className="btn btn-ghost btn-sm w-full">
          {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Eye aria-hidden className="size-4" />}
          {t.detail.showPasscode}
        </button>
      )}
      <p className="hint flex items-start gap-1.5"><KeyRound aria-hidden className="mt-0.5 size-3.5 shrink-0" /> {t.detail.passcodeNote}</p>
      {msg && (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {msg}
        </p>
      )}
    </div>
  );
}
