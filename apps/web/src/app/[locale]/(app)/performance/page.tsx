import { Clock, ListChecks, Package, Trophy, TrendingUp, Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { api, type MarginsReport, type Me, type PerformanceReport } from '@/lib/api';
import { getModules } from '@/lib/shop';
import { formatDuration } from '@/lib/timeline';
import { formatMoney } from '@/lib/countries';
import { fill, getDict, isLocale, type Dict, type Locale } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Team performance' };

const RANGES = ['7', '30', '90'] as const;
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function duration(hours: number | null, t: Dict) {
  if (hours === null) return '—';
  return hours >= 48 ? fill(t.perf.days, { n: (hours / 24).toFixed(1) }) : fill(t.perf.hours, { n: hours.toFixed(1) });
}

function Tile({ label, value, Icon }: { label: string; value: string; Icon: typeof Clock }) {
  return (
    <div className="glass-solid flex items-center gap-3.5 p-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="font-display truncate text-2xl leading-none font-semibold tabular-nums">{value}</p>
        <p className="mt-1.5 text-xs font-medium text-muted">{label}</p>
      </div>
    </div>
  );
}

export default async function PerformancePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const me = await api<Me>('/auth/me');
  // Owner and manager only (the API enforces it too)
  if (me.user.role !== 'owner' && me.user.role !== 'manager') redirect(`/${locale}/board`);

  const sp = await searchParams;
  const custom = sp.range === 'custom' && sp.from && sp.to && DAY.test(sp.from) && DAY.test(sp.to);
  const range = custom ? 'custom' : RANGES.find((r) => r === sp.range) ?? '30';
  const query = custom ? `from=${sp.from}&to=${sp.to}` : `days=${range}`;
  const [report, modules] = await Promise.all([api<PerformanceReport>(`/reports/technicians?${query}`).catch(() => null), getModules()]);
  const margins = modules.stock ? await api<MarginsReport>(`/reports/margins?${query}`).catch(() => null) : null;
  const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : '—');

  const money = (n: number) => formatMoney(n, me.shop.currency, locale as Locale);
  const date = (d: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
  const max = Math.max(1, ...(report?.people.map((p) => p.completed) ?? [1]));

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow={me.shop.name} title={t.perf.title} />
      <p className="-mt-3 mb-6 max-w-2xl text-muted">{t.perf.intro}</p>

      <div className="mb-5 flex flex-wrap items-end gap-x-5 gap-y-3">
        <nav aria-label={t.perf.title} className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => (
            <Link
              key={r}
              href={`/${locale}/performance?range=${r}`}
              aria-current={range === r ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center rounded-xl px-3.5 text-sm font-semibold transition-colors ${range === r ? 'bg-primary-soft text-primary' : 'text-muted hover:text-fg'}`}
              style={range === r ? undefined : { background: 'var(--surface-2)' }}
            >
              {t.perf.periods[r]}
            </Link>
          ))}
        </nav>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="range" value="custom" />
          <div>
            <label htmlFor="p-from" className="mb-1 block text-xs font-semibold text-muted">{t.perf.from}</label>
            <input id="p-from" name="from" type="date" required defaultValue={custom ? sp.from : report?.from} dir="ltr" className="input min-h-11 w-auto py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="p-to" className="mb-1 block text-xs font-semibold text-muted">{t.perf.to}</label>
            <input id="p-to" name="to" type="date" required defaultValue={custom ? sp.to : report?.to} dir="ltr" className="input min-h-11 w-auto py-1.5 text-sm" />
          </div>
          <button type="submit" className={`btn btn-sm ${range === 'custom' ? 'btn-primary' : 'btn-ghost'}`}>{t.perf.apply}</button>
        </form>
      </div>

      {!report ? (
        <p role="alert" className="glass-solid p-6 text-muted">{t.board.moveFailed}</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">{fill(t.perf.period, { from: date(report.from), to: date(report.to) })}</p>
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <Tile label={`${t.perf.total} · ${t.perf.done}`} value={String(report.totals.completed)} Icon={ListChecks} />
            <Tile label={`${t.perf.total} · ${t.perf.avg}`} value={duration(report.totals.avgHours, t)} Icon={Clock} />
            <Tile label={`${t.perf.total} · ${t.perf.value}`} value={money(report.totals.revenue)} Icon={Wallet} />
          </div>

          {report.totals.completed === 0 && report.totals.diagnosed === 0 ? (
            <div className="glass-solid p-8 text-center">
              <p className="font-semibold">{t.perf.none}</p>
              <p className="mt-1 text-sm text-muted">{t.perf.noneHint}</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {report.people.map((p, i) => (
                <li key={p.id} className="glass-solid p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl text-sm font-bold text-white" style={{ background: 'var(--grad)' }} aria-hidden>
                      {p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate font-semibold">
                        {p.name}
                        {i === 0 && p.completed > 0 && report.people.length > 1 && <Trophy aria-hidden className="size-4 shrink-0" style={{ color: '#d97706' }} />}
                      </p>
                      <p className="text-sm text-muted">
                        {t.settings.roles[p.role] ?? p.role}
                        {!p.active && ` · ${t.perf.inactive}`}
                      </p>
                    </div>
                    <dl className="grid w-full grid-cols-2 gap-3 text-sm sm:w-auto sm:min-w-[30rem] sm:grid-cols-4">
                      <div>
                        <dt className="text-xs text-muted">{t.perf.done}</dt>
                        <dd className="font-bold tabular-nums">{p.completed}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t.perf.diagnosed}</dt>
                        <dd className="font-bold tabular-nums">{p.diagnosed}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t.perf.avg}</dt>
                        <dd className="font-bold tabular-nums">{duration(p.avgHours, t)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted" title={t.perf.valueHint}>{t.perf.value}</dt>
                        <dd className="font-bold tabular-nums">{money(p.revenue)}</dd>
                      </div>
                    </dl>
                  </div>
                  {/* Current workload and, with the optional modules, time worked and margin */}
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <span><span className="text-muted">{t.perf.openNow}:</span> <b className="tabular-nums">{p.openNow}</b>{p.lateNow > 0 && <b style={{ color: 'var(--danger)' }}> · {fill(t.perf.lateNow, { n: p.lateNow })}</b>}</span>
                    {modules.timer && <span><span className="text-muted">{t.perf.worked}:</span> <b className="tabular-nums">{formatDuration(p.workedMinutes * 60_000, locale)}</b></span>}
                    {modules.stock && <span><span className="text-muted">{t.perf.margin}:</span> <b className="tabular-nums">{money(p.margin)}</b></span>}
                  </p>
                  <div className="mt-3.5 flex items-center gap-3">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--surface-2)' }} role="img" aria-label={`${t.perf.done}: ${p.completed}`}>
                      <div className="h-full rounded-full" style={{ width: `${(p.completed / max) * 100}%`, background: 'var(--grad)', minWidth: p.completed ? '0.6rem' : 0 }} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {margins && (
        <section aria-labelledby="margins-h" className="mt-10">
          <h2 id="margins-h" className="font-display text-xl font-semibold tracking-tight">{t.margin.report}</h2>
          <p className="mt-1 mb-4 max-w-2xl text-sm text-muted">{t.margin.reportIntro}</p>
          {margins.totals.repairs === 0 ? (
            <p className="glass-solid p-6 text-sm text-muted">{t.margin.none}</p>
          ) : (
            <>
              <div className="mb-5 grid gap-3 sm:grid-cols-3">
                <Tile label={t.margin.price} value={money(margins.totals.revenue)} Icon={Wallet} />
                <Tile label={t.margin.parts} value={money(margins.totals.partsCost)} Icon={Package} />
                <Tile label={`${t.margin.margin} · ${pct(margins.totals.margin, margins.totals.revenue)}`} value={money(margins.totals.margin)} Icon={TrendingUp} />
              </div>
              <h3 className="mb-2 font-semibold">{t.margin.byType}</h3>
              <ul className="glass-solid divide-y" style={{ ['--tw-divide-color' as string]: 'var(--border)' }}>
                {margins.byType.map((k) => (
                  <li key={k.kind} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3.5 text-sm">
                    <span className="min-w-0 flex-1 font-semibold first-letter:uppercase [overflow-wrap:anywhere]">{k.kind || '—'}</span>
                    <span className="text-muted tabular-nums">{k.repairs} · {money(k.revenue)}</span>
                    <b className="tabular-nums" style={{ color: margins.minMarginPct > 0 && k.revenue > 0 && (k.margin / k.revenue) * 100 < margins.minMarginPct ? 'var(--danger)' : undefined }}>
                      {money(k.margin)} · {pct(k.margin, k.revenue)}
                    </b>
                  </li>
                ))}
              </ul>
              {margins.lowMargin.length > 0 && (
                <>
                  <h3 className="mt-6 mb-2 font-semibold" style={{ color: 'var(--danger)' }}>{fill(t.margin.lowList, { pct: margins.minMarginPct })}</h3>
                  <ul className="space-y-2">
                    {margins.lowMargin.map((r) => (
                      <li key={r.id}>
                        <Link href={`/${locale}/tickets/${r.id}`} className="glass-solid flex flex-wrap justify-between gap-2 p-3.5 text-sm hover:text-primary">
                          <span className="font-semibold">#{r.number} · {r.device}</span>
                          <span className="tabular-nums">{money(r.price)} − {money(r.partsCost)} = <b>{money(r.price - r.partsCost)}</b></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
