import type { Metadata } from 'next';
import { adminLogoutAction } from '@/app/actions/admin';
import { InviteForm, RevokeButton, ShopActions } from '@/components/admin-forms';
import { adminApi, type AdminAuditRow, type AdminInvite, type AdminOverview } from '@/lib/admin';

export const metadata: Metadata = { title: 'Console opérateur', robots: { index: false, follow: false } };

const STATE: Record<string, { label: string; color: string }> = {
  trial: { label: 'Essai', color: '#1c3fc4' },
  active: { label: 'Actif', color: 'var(--success)' },
  past_due: { label: 'Paiement en retard', color: '#b45309' },
  read_only: { label: 'Lecture seule', color: 'var(--danger)' },
  suspended: { label: 'Suspendu', color: 'var(--danger)' },
};
const ACTION: Record<string, string> = {
  'admin.login': 'Connexion',
  'subscription.extended': 'Prolongation',
  'subscription.suspended': 'Suspension',
  'subscription.unsuspended': 'Réactivation',
  'payment.recorded': 'Paiement enregistré',
  'invite.created': 'Invitation créée',
  'invite.revoked': 'Invitation révoquée',
};
const INVITE_STATUS: Record<string, string> = { unused: 'Valide', used: 'Utilisée', expired: 'Expirée / révoquée' };
const tnd = (m: number) => `${(m / 1000).toFixed(3)} TND`;
const fmt = new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Tunis' });
const day = new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium', timeZone: 'Africa/Tunis' });

function Kpi({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="glass p-4">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
      <p className="font-display mt-1 text-2xl font-semibold" dir="ltr">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export default async function AdminPage() {
  const [o, invites, audit] = await Promise.all([
    adminApi<AdminOverview>('/overview'),
    adminApi<AdminInvite[]>('/invites'),
    adminApi<AdminAuditRow[]>('/audit'),
  ]);
  const k = o.kpis;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Console opérateur</h1>
        <form action={adminLogoutAction}>
          <button className="btn btn-ghost min-h-10 px-4 text-sm" type="submit">Se déconnecter</button>
        </form>
      </header>

      <section aria-label="Indicateurs" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Boutiques" value={k.shops} hint={`+${k.new_7d} cette semaine`} />
        <Kpi label="Payantes" value={k.active} hint={`${k.trial} en essai`} />
        <Kpi label="À relancer" value={k.past_due + k.read_only} hint={`${k.past_due} en retard · ${k.read_only} en lecture seule`} />
        <Kpi label="Essais finissant (7 j)" value={k.trials_ending_7d} />
        <Kpi label="Revenu mensuel récurrent" value={tnd(k.mrr_millimes)} />
        <Kpi label="Encaissé (30 jours)" value={tnd(k.revenue_30d_millimes)} />
        <Kpi label="Suspendues" value={k.suspended} />
      </section>

      <section className="glass p-5 sm:p-6" aria-labelledby="shops-h">
        <h2 id="shops-h" className="font-display mb-1 text-xl font-semibold">Boutiques</h2>
        <p className="mb-4 text-sm text-muted">
          Informations de la boutique uniquement : jamais les clients, réparations, appareils ou messages. Délai de grâce : {o.graceDays} jours.
        </p>
        <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
          {o.shops.length === 0 && <li className="py-4 text-muted">Aucune boutique pour l’instant. Créez une invitation ci-dessous.</li>}
          {o.shops.map((s) => {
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
                      </span>
                    </span>
                    <span className="text-sm font-bold" style={{ color: st.color }}>{st.label}</span>
                    <span className="text-sm text-muted" dir="ltr">
                      {day.format(new Date(s.access.periodEnd))} ({s.access.daysLeft} j)
                    </span>
                    <span className="text-sm text-muted">{s.tickets30d} réparations / 30 j · {s.users} compte(s)</span>
                  </summary>
                  {s.suspendedReason && <p className="mt-2 text-sm" style={{ color: 'var(--danger)' }}>Suspendu : {s.suspendedReason}</p>}
                  <p className="mt-2 text-sm text-muted">
                    Inscrite le {day.format(new Date(s.createdAt))}
                    {s.lastActivity ? ` · dernière activité ${fmt.format(new Date(s.lastActivity))}` : ' · aucune activité'}
                    {s.planCode ? ` · formule ${s.planCode}` : ''}
                  </p>
                  <ShopActions shopId={s.id} suspended={s.access.state === 'suspended'} plans={o.plans} />
                </details>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="glass p-5 sm:p-6" aria-labelledby="inv-h">
        <h2 id="inv-h" className="font-display mb-4 text-xl font-semibold">Invitations</h2>
        <InviteForm />
        <ul className="mt-6 divide-y" style={{ borderColor: 'var(--border)' }}>
          {invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-semibold">{i.note || '—'}</span>{' '}
                <span className="text-muted">· expire le {day.format(new Date(i.expiresAt))}{i.shop ? ` · utilisée par ${i.shop}` : ''}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="font-semibold">{INVITE_STATUS[i.status]}</span>
                {i.status === 'unused' && <RevokeButton id={i.id} />}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="glass p-5 sm:p-6" aria-labelledby="audit-h">
        <h2 id="audit-h" className="font-display mb-4 text-xl font-semibold">Journal d’audit</h2>
        <ul className="divide-y text-sm" style={{ borderColor: 'var(--border)' }}>
          {audit.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-3 gap-y-1 py-2">
              <span className="text-muted" dir="ltr">{fmt.format(new Date(a.at))}</span>
              <span className="font-semibold">{ACTION[a.action] ?? a.action}</span>
              {a.shop && <span>{a.shop}</span>}
              <span className="text-muted">par {a.admin ?? '?'}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
