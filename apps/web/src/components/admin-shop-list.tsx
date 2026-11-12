'use client';

import { MessageCircle, Phone, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AdminShop } from '@/lib/admin';
import { formatPhone } from '@/lib/countries';
import { ShopActions } from './admin-forms';

const STATE: Record<string, { label: string; color: string }> = {
  trial: { label: 'Essai', color: '#1c3fc4' },
  active: { label: 'Actif', color: 'var(--success)' },
  past_due: { label: 'Paiement en retard', color: '#b45309' },
  read_only: { label: 'Lecture seule', color: 'var(--danger)' },
  suspended: { label: 'Suspendu', color: 'var(--danger)' },
};
const fmt = new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Tunis' });
const day = new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium', timeZone: 'Africa/Tunis' });

// Accent- and case-insensitive: "atelier" finds "Atelier", "ورشة" finds Arabic names, "sfax" matches an email.
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface Plan {
  code: string;
  name: string;
  months: number;
  price_millimes: number;
}

/** The shops list: a search box that narrows what is shown, and a fixed-height scrolling area so the page stays short. */
export function AdminShopList({ shops, plans, defaultGrace }: { shops: AdminShop[]; plans: Plan[]; defaultGrace: number }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    if (!words.length) return shops;
    return shops.filter((s) => {
      const hay = norm([s.name, s.ownerName, s.ownerEmail, s.phone, s.phone?.replace('+216', ''), s.country, STATE[s.access.state].label, s.planCode].filter(Boolean).join(' '));
      return words.every((w) => hay.includes(w));
    });
  }, [q, shops]);

  return (
    <div>
      <div className="relative mb-3">
        <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Rechercher : nom de la boutique, propriétaire, email, téléphone, statut…"
          aria-label="Rechercher une boutique"
          className="input ps-11"
        />
      </div>
      <p className="mb-2 text-sm text-muted" aria-live="polite">
        {shown.length === shops.length ? `${shops.length} boutique(s)` : `${shown.length} sur ${shops.length} boutique(s)`}
      </p>
      <ul className="max-h-[32rem] divide-y overflow-y-auto rounded-2xl pe-2" style={{ borderColor: 'var(--border)' }} tabIndex={0} aria-label="Liste des boutiques">
        {shops.length === 0 && <li className="py-4 text-muted">Aucune boutique pour l’instant. Créez une invitation ci-dessous.</li>}
        {shops.length > 0 && shown.length === 0 && <li className="py-4 text-muted">Aucun résultat pour « {q} ».</li>}
        {shown.map((s) => {
          const st = STATE[s.access.state];
          return (
            <li key={s.id} className="py-3">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {s.name} <span className="font-normal text-muted">· {s.country}</span>
                    </span>
                    <span className="block truncate text-sm text-muted">
                      {s.ownerName} · <span dir="ltr">{s.ownerEmail}</span>
                      {s.phone && <> · <span dir="ltr">{formatPhone(s.phone)}</span></>}
                      {!s.ownerEmailVerified && <span className="ms-2 rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: 'var(--st-awaiting_approval-bg)', color: 'var(--st-awaiting_approval-fg)' }}>e-mail non confirmé</span>}
                    </span>
                  </span>
                  <span className="text-sm font-bold" style={{ color: st.color }}>{st.label}</span>
                  <span className="text-sm text-muted" dir="ltr">
                    {day.format(new Date(s.access.periodEnd))} ({s.access.daysLeft} j)
                  </span>
                  <span className="text-sm text-muted">{s.tickets30d} réparations / 30 j · {s.users} compte(s)</span>
                </summary>
                {s.phone ? (
                  <p className="mt-3 flex flex-wrap gap-2">
                    <a href={`https://wa.me/${s.phone.replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost min-h-11 gap-2 text-sm">
                      <MessageCircle aria-hidden className="size-4" /> WhatsApp {s.ownerName ?? ''}
                    </a>
                    <a href={`tel:${s.phone}`} className="btn btn-ghost min-h-11 gap-2 text-sm" dir="ltr">
                      <Phone aria-hidden className="size-4" /> {formatPhone(s.phone)}
                    </a>
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-muted">Pas de numéro de téléphone (boutique inscrite avant qu’il soit demandé).</p>
                )}
                {s.suspendedReason && <p className="mt-2 text-sm" style={{ color: 'var(--danger)' }}>Suspendu : {s.suspendedReason}</p>}
                <p className="mt-2 text-sm text-muted">
                  Inscrite le {day.format(new Date(s.createdAt))}
                  {s.lastActivity ? ` · dernière activité ${fmt.format(new Date(s.lastActivity))}` : ' · aucune activité'}
                  {s.planCode ? ` · formule ${s.planCode}` : ''}
                  {` · lecture seule ${s.graceDays === 0 ? 'dès la fin' : `${s.graceDays ?? defaultGrace} j après la fin`}`}
                </p>
                <ShopActions shopId={s.id} suspended={s.access.state === 'suspended'} plans={plans} onTrial={!s.planCode} graceDays={s.graceDays} defaultGrace={defaultGrace} />
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
