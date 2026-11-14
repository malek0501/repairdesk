import { AlertTriangle } from 'lucide-react';
import { formatMoney } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';

/** Price minus the purchase cost of the parts taken from stock (owner and managers only), with the shop's minimum-margin warning. */
export function MarginCard({ price, partsCost, minPct, currency, locale, t }: {
  price: number | null; partsCost: number; minPct: number; currency: string; locale: Locale; t: Dict;
}) {
  const m = t.margin;
  if (price === null) return <p className="text-sm text-muted">{m.noPrice}</p>;
  const margin = price - partsCost;
  const pct = price > 0 ? Math.round((margin / price) * 100) : 0;
  const low = minPct > 0 && pct < minPct;
  // One line per amount: the side column is narrow, and "120,000 TND" must never be cut.
  const cell = (label: string, value: string, strong = false) => (
    <div className="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5" style={{ background: strong ? (low ? 'color-mix(in srgb, var(--danger) 12%, transparent)' : 'var(--st-ready-bg)') : 'var(--surface-2)' }}>
      <dt className="eyebrow">{label}</dt>
      <dd className="font-display font-semibold whitespace-nowrap tabular-nums"><bdi>{value}</bdi></dd>
    </div>
  );
  return (
    <div className="space-y-3">
      <dl className="space-y-2">
        {cell(m.price, formatMoney(price, currency, locale))}
        {cell(m.parts, formatMoney(partsCost, currency, locale))}
        {cell(m.margin, `${formatMoney(margin, currency, locale)} · ${pct} %`, true)}
      </dl>
      {low && (
        <p role="alert" className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--danger)' }}>
          <AlertTriangle aria-hidden className="size-4" /> {fill(m.low, { pct: minPct })}
        </p>
      )}
    </div>
  );
}
