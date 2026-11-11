'use client';

import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AdminAuditRow, AdminInvite } from '@/lib/admin';
import { RevokeButton } from './admin-forms';

const fmt = new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Tunis' });
const day = new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium', timeZone: 'Africa/Tunis' });
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const INVITE_STATUS: Record<string, string> = { unused: 'Valide', used: 'Utilisée', expired: 'Expirée / révoquée' };
const ACTION: Record<string, string> = {
  'admin.login': 'Connexion',
  'subscription.extended': 'Prolongation',
  'subscription.suspended': 'Suspension',
  'subscription.unsuspended': 'Réactivation',
  'payment.recorded': 'Paiement enregistré',
  'invite.created': 'Invitation créée',
  'invite.revoked': 'Invitation révoquée',
  'subscription.terms_changed': 'Essai / lecture seule modifiés',
};

/** Search box + count + fixed-height scrolling area, shared by the invitations and audit lists. */
function Searchable<T>({ items, haystack, label, placeholder, maxH, children }: {
  items: T[];
  haystack: (i: T) => string;
  label: string;
  placeholder: string;
  maxH: string;
  children: (shown: T[]) => React.ReactNode;
}) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    return words.length ? items.filter((i) => words.every((w) => norm(haystack(i)).includes(w))) : items;
  }, [q, items, haystack]);
  return (
    <div>
      <div className="relative mb-3">
        <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={label} className="input ps-11" />
      </div>
      <p className="mb-2 text-sm text-muted" aria-live="polite">
        {shown.length === items.length ? `${items.length} élément(s)` : `${shown.length} sur ${items.length}`}
      </p>
      <ul className={`${maxH} divide-y overflow-y-auto pe-2 text-sm`} style={{ borderColor: 'var(--border)' }} tabIndex={0} aria-label={label}>
        {items.length === 0 && <li className="py-3 text-muted">Rien pour l’instant.</li>}
        {items.length > 0 && shown.length === 0 && <li className="py-3 text-muted">Aucun résultat pour « {q} ».</li>}
        {children(shown)}
      </ul>
    </div>
  );
}

export function InviteList({ invites }: { invites: AdminInvite[] }) {
  return (
    <Searchable
      items={invites}
      haystack={(i) => `${i.note} ${i.shop ?? ''} ${INVITE_STATUS[i.status]}`}
      label="Liste des invitations"
      placeholder="Rechercher : pour qui, boutique, statut (valide, utilisée…)"
      maxH="max-h-72"
    >
      {(shown) =>
        shown.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0">
              <span className="font-semibold">{i.note || '—'}</span>{' '}
              <span className="text-muted">· expire le {day.format(new Date(i.expiresAt))} · essai {i.trialDays ?? 'défaut'} j · lecture seule {i.graceDays === null ? 'défaut' : i.graceDays === 0 ? 'dès la fin' : `${i.graceDays} j après`}{i.shop ? ` · utilisée par ${i.shop}` : ''}</span>
            </span>
            <span className="flex items-center gap-3">
              <span className="font-semibold">{INVITE_STATUS[i.status]}</span>
              {i.status === 'unused' && <RevokeButton id={i.id} />}
            </span>
          </li>
        ))
      }
    </Searchable>
  );
}

export function AuditList({ rows }: { rows: AdminAuditRow[] }) {
  return (
    <Searchable
      items={rows}
      haystack={(a) => `${ACTION[a.action] ?? a.action} ${a.shop ?? ''} ${a.admin ?? ''}`}
      label="Journal d’audit"
      placeholder="Rechercher : action, boutique, opérateur…"
      maxH="max-h-80"
    >
      {(shown) =>
        shown.map((a) => (
          <li key={a.id} className="flex flex-wrap gap-x-3 gap-y-1 py-2">
            <span className="text-muted" dir="ltr">{fmt.format(new Date(a.at))}</span>
            <span className="font-semibold">{ACTION[a.action] ?? a.action}</span>
            {a.shop && <span>{a.shop}</span>}
            <span className="text-muted">par {a.admin ?? '?'}</span>
          </li>
        ))
      }
    </Searchable>
  );
}
