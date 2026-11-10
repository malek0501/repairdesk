import type { Metadata } from 'next';
import { adminLogoutAction } from '@/app/actions/admin';
import { InviteForm, RevokeButton } from '@/components/admin-forms';
import { AdminShopList } from '@/components/admin-shop-list';
import { adminApi, type AdminAuditRow, type AdminInvite, type AdminOverview } from '@/lib/admin';

export const metadata: Metadata = { title: 'Console opérateur', robots: { index: false, follow: false } };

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
        <AdminShopList shops={o.shops} plans={o.plans} />
      </section>

      <section className="glass p-5 sm:p-6" aria-labelledby="inv-h">
        <h2 id="inv-h" className="font-display mb-4 text-xl font-semibold">Invitations</h2>
        <InviteForm />
        <ul className="mt-6 max-h-72 divide-y overflow-y-auto pe-2" tabIndex={0} aria-label="Invitations" style={{ borderColor: 'var(--border)' }}>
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
        <ul className="max-h-80 divide-y overflow-y-auto pe-2 text-sm" tabIndex={0} aria-label="Journal d’audit" style={{ borderColor: 'var(--border)' }}>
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
