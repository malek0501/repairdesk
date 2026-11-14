'use client';

import { Loader2 } from 'lucide-react';
import { useFormStatus } from 'react-dom';

/** Disables itself and shows a spinner while submitting, which prevents double submissions. */
export function SubmitButton({ children, className = 'btn-primary', style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={`btn ${className} w-full`} style={style}>
      {pending && <Loader2 aria-hidden className="size-5 animate-spin" />}
      {children}
    </button>
  );
}
