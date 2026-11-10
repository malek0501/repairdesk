'use client';

import { Check, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { Dict } from '@/lib/i18n';

/** Copies the customer's tracking link (the same one the receipt QR code opens). */
export function CopyLink({ token, t }: { token: string; t: Dict }) {
  const [done, setDone] = useState(false);
  const url = () => `${window.location.origin}/t/${token}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url());
    } catch {
      const el = document.createElement('textarea');
      el.value = url();
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };

  return (
    <div className="flex gap-2">
      <button type="button" onClick={copy} className="btn btn-ghost btn-sm flex-1">
        {done ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        {done ? t.detail.copied : t.detail.copyLink}
      </button>
      <a href={`/t/${token}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" aria-label={t.detail.openTracking}>
        <ExternalLink aria-hidden className="size-4" />
      </a>
    </div>
  );
}
