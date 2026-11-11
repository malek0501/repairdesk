'use client';

import { AlertCircle, Check } from 'lucide-react';
import { useActionState } from 'react';
import { assignTicketAction, type AssignState } from '@/app/actions/ticket-detail';
import type { Assignee } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** Who is repairing this device. Read-only text for people who cannot change it. */
export function AssignCard({ ticketId, assignedTo, assignedName, assignees, editable, locale, t }: { ticketId: string; assignedTo: string | null; assignedName: string | null; assignees: Assignee[]; editable: boolean; locale: Locale; t: Dict }) {
  const [state, action] = useActionState(assignTicketAction.bind(null, locale, ticketId), {} as AssignState);
  const d = t.detail;
  if (!editable) return <p className={assignedName ? 'font-semibold' : 'text-muted'}>{assignedName ?? d.unassigned}</p>;
  return (
    <form action={action} className="space-y-3">
      <label htmlFor="assignee-select" className="sr-only">{d.assignee}</label>
      {/* key: after a save the select shows what the server now says */}
      <select id="assignee-select" key={assignedTo ?? 'none'} name="assignee" defaultValue={assignedTo ?? ''} className="input">
        <option value="">{d.unassigned}</option>
        {assignees.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
      {state.error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}>
          <Check aria-hidden className="size-4" /> {d.assignSaved}
        </p>
      )}
      <SubmitButton className="btn-ghost btn-sm">{d.assignSave}</SubmitButton>
    </form>
  );
}
