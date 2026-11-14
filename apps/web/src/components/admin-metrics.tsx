import type { AdminMetrics } from '@/lib/admin';

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)} %` : '—');
const week = new Intl.DateTimeFormat('fr-TN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Hours → "5 h" under two days, else "3 j". */
function delay(hours: number | null) {
  if (hours === null) return '—';
  return hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} j`;
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
      <p className="font-display mt-1 text-2xl font-semibold tabular-nums" dir="ltr">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
    </div>
  );
}

/**
 * Product usage for the operator (plan-produit.md, "Métriques"): activation, weekly activity, feature adoption, reminders, retention.
 * Aggregated counts only.
 */
export function AdminMetricsPanel({ m }: { m: AdminMetrics }) {
  const registered = m.activated + m.never_used;
  const last = m.weeks[m.weeks.length - 1];
  const maxTickets = Math.max(1, ...m.weeks.map((w) => w.tickets));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Activées" value={pct(m.activated, registered)} hint={`${m.activated} sur ${registered} ont créé une réparation`} />
        <Stat label="Délai 1re réparation" value={delay(m.median_hours_to_first)} hint="médiane après l’inscription" />
        <Stat label="Actives cette semaine" value={last ? `${last.active_shops} / ${last.shops}` : '—'} hint="boutiques avec au moins une action" />
        <Stat label="Rétention 3 mois" value={pct(m.cohort_3m_active, m.cohort_3m)} hint={`${m.cohort_3m_active} sur ${m.cohort_3m} inscrites il y a +90 j, actives ce mois`} />
        <Stat label="Date promise" value={pct(m.with_promised_30d, m.tickets_30d)} hint={`des ${m.tickets_30d} réparations (30 j)`} />
        <Stat label="Avec photos" value={pct(m.with_photos_30d, m.tickets_30d)} hint="des réparations (30 j)" />
        <Stat label="Récupérés après rappel" value={pct(m.collected_after_reminder_90d, m.reminded_90d)} hint={`${m.collected_after_reminder_90d} sur ${m.reminded_90d} rappels (90 j)`} />
        <Stat label="WhatsApp ouverts" value={m.whatsapp_opened_30d} hint="messages, 30 derniers jours" />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <caption className="mb-2 text-start text-sm font-semibold">Activité par semaine (8 dernières)</caption>
          <thead>
            <tr className="text-start text-xs text-muted uppercase">
              <th scope="col" className="py-2 text-start font-semibold">Semaine du</th>
              <th scope="col" className="py-2 text-start font-semibold">Boutiques actives</th>
              <th scope="col" className="py-2 text-start font-semibold">Réparations créées</th>
            </tr>
          </thead>
          <tbody>
            {m.weeks.map((w) => (
              <tr key={w.week} className="border-t" style={{ borderColor: 'var(--border)' }}>
                <td className="py-2 pe-3 whitespace-nowrap">{week.format(new Date(w.week))}</td>
                <td className="py-2 pe-3 tabular-nums">
                  {w.active_shops} / {w.shops} <span className="text-muted">({pct(w.active_shops, w.shops)})</span>
                </td>
                <td className="py-2">
                  <div className="flex items-center gap-2">
                    <span className="w-10 tabular-nums">{w.tickets}</span>
                    <span className="h-2 flex-1 rounded-full" style={{ background: 'var(--surface-2)' }}>
                      <span className="block h-2 rounded-full" style={{ width: `${(w.tickets / maxTickets) * 100}%`, background: 'var(--primary)' }} />
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Règle du plan : un module utilisé chaque semaine par moins de 30 % des ateliers qui l’ont activé est revu ou abandonné.
      </p>
    </div>
  );
}
