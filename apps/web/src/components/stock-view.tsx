'use client';

import { AlertTriangle, Archive, Check, Download, Globe, History, ImageOff, PackagePlus, Pencil, Search, ShoppingCart, Trash2, Upload, X } from 'lucide-react';
import { useActionState, useMemo, useState, useTransition } from 'react';
import { productPhotoAction, setOnlineAction } from '@/app/actions/orders';
import { archivePartAction, importPartsAction, moveStockAction, partMovesAction, savePartAction, shoppingListAction, type PartState } from '@/app/actions/stock';
import type { Part, PartMove, ShoppingGroup } from '@/lib/api';
import { formatMoney, fromMinorUnits } from '@/lib/countries';
import { parseCsv, type ImportRow } from '@/lib/csv';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Msg({ state, ok }: { state: PartState; ok: string }) {
  if (state.error) return <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{state.error}</p>;
  if (state.ok) return <p role="status" className="text-sm font-medium" style={{ color: 'var(--success)' }}>{ok}</p>;
  return null;
}

/** Create or edit a part. Prices are typed in the shop currency ("45.500"). */
function PartForm({ part, locale, t, currency, onDone }: { part: Part | null; locale: Locale; t: Dict; currency: string; onDone: () => void }) {
  const s = t.stock;
  const [state, action] = useActionState(async (prev: PartState, form: FormData) => {
    const r = await savePartAction(locale, part?.id ?? null, prev, form);
    if (r.ok) onDone();
    return r;
  }, {} as PartState);
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`${part?.id ?? 'new'}-${name}`} className="label">{label}</label>
      <input id={`${part?.id ?? 'new'}-${name}`} name={name} className="input" autoComplete="off" {...props} />
    </div>
  );
  return (
    <form action={action} className="glass space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {field('name', s.name, { required: true, maxLength: 120, defaultValue: part?.name })}
        {field('compatible', s.compatible, { maxLength: 300, defaultValue: part?.compatible, placeholder: 'iPhone 11, iPhone 11 Pro' })}
        <div>
          <label htmlFor={`${part?.id ?? 'new'}-quality`} className="label">{s.quality}</label>
          <select id={`${part?.id ?? 'new'}-quality`} name="quality" defaultValue={part?.quality ?? 'compatible'} className="input">
            <option value="original">{s.qualities.original}</option>
            <option value="compatible">{s.qualities.compatible}</option>
          </select>
        </div>
        {field('minStock', s.minStock, { type: 'number', min: 0, max: 100000, inputMode: 'numeric', dir: 'ltr', defaultValue: part?.min_stock ?? 1 })}
        {field('costPrice', `${s.cost} (${currency})`, { inputMode: 'decimal', dir: 'ltr', defaultValue: part ? fromMinorUnits(part.cost_price, currency) : '' })}
        {field('sellPrice', `${s.sell} (${currency})`, { inputMode: 'decimal', dir: 'ltr', defaultValue: part ? fromMinorUnits(part.sell_price, currency) : '' })}
        {field('supplier', s.supplier, { maxLength: 120, defaultValue: part?.supplier })}
        {field('supplierPhone', s.supplierPhone, { type: 'tel', inputMode: 'tel', dir: 'ltr', placeholder: '+216 …', defaultValue: part?.supplier_phone ?? '' })}
        {!part && field('stock', s.initialStock, { type: 'number', min: 0, max: 100000, inputMode: 'numeric', dir: 'ltr', defaultValue: 0 })}
      </div>
      <Msg state={state} ok={s.saved} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton>{s.save}</SubmitButton>
        <button type="button" onClick={onDone} className="btn btn-ghost">{t.common.cancel}</button>
      </div>
    </form>
  );
}

/** "Stock received: +N" or "Correct the count: N on the shelf". */
function MoveForm({ part, mode, locale, t }: { part: Part; mode: 'purchase' | 'adjust'; locale: Locale; t: Dict }) {
  const s = t.stock;
  const [state, action] = useActionState(moveStockAction.bind(null, locale, { id: part.id, stock: part.stock }, mode), {} as PartState);
  const id = `${part.id}-${mode}`;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <div>
        <label htmlFor={id} className="label">{mode === 'purchase' ? s.receiveQty : s.newCount}</label>
        <input id={id} name="qty" type="number" min={mode === 'purchase' ? 1 : 0} max={100000} required inputMode="numeric" dir="ltr" defaultValue={mode === 'adjust' ? part.stock : ''} className="input w-28" />
      </div>
      <SubmitButton>{s.save}</SubmitButton>
      <Msg state={state} ok={s.saved} />
    </form>
  );
}

function Moves({ partId, locale, t }: { partId: string; locale: Locale; t: Dict }) {
  const [moves, setMoves] = useState<PartMove[] | null>(null);
  const [pending, start] = useTransition();
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  if (!moves)
    return (
      <button type="button" disabled={pending} onClick={() => start(async () => setMoves(await partMovesAction(partId)))} className="btn btn-ghost btn-sm">
        <History aria-hidden className="size-4" /> {t.stock.moves}
      </button>
    );
  return moves.length === 0 ? (
    <p className="text-sm text-muted">{t.stock.noMoves}</p>
  ) : (
    <ul className="space-y-1 text-sm">
      {moves.map((m) => (
        <li key={m.id} className="flex flex-wrap justify-between gap-2">
          <span>{fill(t.stock.reasons[m.reason] ?? m.reason, { n: m.ticket_number ?? m.order_number ?? '' })}{m.actor_name ? ` · ${m.actor_name}` : ''}</span>
          <span className="tabular-nums" dir="ltr"><b style={{ color: m.delta > 0 ? 'var(--success)' : 'var(--danger)' }}>{m.delta > 0 ? `+${m.delta}` : m.delta}</b> · {fmt.format(new Date(m.created_at))}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- CSV import ----------

const EXAMPLE = 'name;compatible;quality;cost;sell;supplier;supplier phone;alert at;stock\nÉcran iPhone 11;iPhone 11;compatible;65;120;Fournisseur A;+21620000000;2;5\nBatterie Samsung A54;Galaxy A54;original;30;60;Fournisseur B;;2;4\n';

function ImportBox({ locale, t, onDone }: { locale: Locale; t: Dict; onDone: () => void }) {
  const s = t.stock;
  const [parsed, setParsed] = useState<{ rows: ImportRow[]; skipped: number[] } | null>(null);
  const [result, setResult] = useState<{ ok?: boolean; imported?: number; error?: string }>({});
  const [pending, start] = useTransition();
  const onFile = async (file: File | undefined) => {
    setResult({});
    setParsed(file ? parseCsv(await file.text()) : null);
  };
  return (
    <div className="glass space-y-3 p-5">
      <h3 className="font-display font-semibold">{s.importTitle}</h3>
      <p className="text-sm text-muted">{s.importHint}</p>
      <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(EXAMPLE)}`} download="parts-example.csv" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
        <Download aria-hidden className="size-4" /> {s.example}
      </a>
      <input type="file" accept=".csv,text/csv" aria-label={s.importTitle} onChange={(e) => void onFile(e.target.files?.[0])} className="block w-full text-sm" />
      {parsed && (
        <>
          <p className="text-sm font-semibold">{fill(s.importPreview, { n: parsed.rows.length })}</p>
          {parsed.skipped.length > 0 && <p className="text-sm" style={{ color: 'var(--danger)' }}>{fill(s.importSkipped, { lines: parsed.skipped.slice(0, 20).join(', ') })}</p>}
          <button
            type="button"
            disabled={pending || parsed.rows.length === 0}
            onClick={() => start(async () => {
              const r = await importPartsAction(locale, parsed.rows);
              setResult(r);
              if (r.ok) { setParsed(null); onDone(); }
            })}
            className="btn btn-primary btn-sm"
          >
            <Upload aria-hidden className="size-4" /> {s.importDo}
          </button>
        </>
      )}
      {result.ok && <p role="status" className="text-sm font-medium" style={{ color: 'var(--success)' }}>{fill(s.imported, { n: result.imported ?? 0 })}</p>}
      {result.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{result.error}</p>}
    </div>
  );
}

// ---------- shopping list ----------

function ShoppingList({ shopName, t }: { shopName: string; t: Dict }) {
  const s = t.stock;
  const [groups, setGroups] = useState<ShoppingGroup[] | null>(null);
  const [copied, setCopied] = useState('');
  const [pending, start] = useTransition();
  const text = (g: ShoppingGroup) =>
    [s.orderHello, ...g.items.map((i) => `- ${i.toOrder} × ${i.name} (${s.qualities[i.quality] ?? i.quality})`), fill(s.orderThanks, { shop: shopName })].join('\n');
  if (!groups)
    return (
      <button type="button" disabled={pending} onClick={() => start(async () => setGroups(await shoppingListAction()))} className="btn btn-ghost btn-sm">
        <ShoppingCart aria-hidden className="size-4" /> {s.shopping}
      </button>
    );
  return (
    <div className="glass space-y-4 p-5">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-semibold">{s.shoppingTitle}</h3>
        <button type="button" onClick={() => setGroups(null)} aria-label={s.close} className="grid size-11 place-items-center rounded-xl text-muted"><X aria-hidden className="size-5" /></button>
      </div>
      {groups.length === 0 && <p className="text-sm text-muted">{s.shoppingNone}</p>}
      {groups.map((g) => (
        <section key={g.supplier || '-'} className="space-y-2 rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
          <h4 className="font-semibold">{g.supplier || s.noSupplier}</h4>
          <ul className="space-y-1 text-sm">
            {g.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-2">
                <span>{i.name}{i.waiting > 0 && <span className="text-muted"> · {fill(s.waitingN, { n: i.waiting })}</span>}</span>
                <b className="shrink-0">{fill(s.toOrder, { n: i.toOrder })}</b>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {g.supplierPhone && (
              <a href={`https://wa.me/${g.supplierPhone.slice(1)}?text=${encodeURIComponent(text(g))}`} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">{s.sendWhatsapp}</a>
            )}
            <button type="button" onClick={async () => { await navigator.clipboard.writeText(text(g)).catch(() => undefined); setCopied(g.supplier); }} className="btn btn-ghost btn-sm">
              {copied === g.supplier ? s.copied : s.copy}
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------- page ----------

/** Orders module: show a part on the shop's page, with a short description and one photo (replacing it overwrites the old one). */
function OnlinePanel({ part, slug, locale, t }: { part: Part; slug: string | null; locale: Locale; t: Dict }) {
  const o = t.stock.online;
  const [online, setOnline] = useState(part.online);
  const [description, setDescription] = useState(part.description ?? '');
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  const [pending, start] = useTransition();
  const save = (next: boolean) => {
    const before = online;
    setOnline(next); // the switch moves at once, and goes back if the server refuses (no selling price…)
    start(async () => {
      const r = await setOnlineAction(locale, part.id, next, description);
      setMsg(r);
      if (r.error) setOnline(before);
    });
  };
  const photo = (file: File | null) =>
    start(async () => {
      let form: FormData | null = null;
      if (file) {
        form = new FormData();
        form.set('file', file);
      }
      setMsg(await productPhotoAction(locale, part.id, form));
    });
  const preview = slug && part.online && part.photo_version ? `/${locale}/s/${slug}/p/${part.id}/photo?v=${part.photo_version}` : null;
  return (
    <div className="space-y-4 rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block font-semibold">{o.toggle}</span>
          <span className="mt-0.5 block text-sm text-muted">{o.hint}</span>
        </span>
        <input type="checkbox" role="switch" checked={online} disabled={pending} onChange={(e) => save(e.target.checked)} className="mt-1 size-6 shrink-0 accent-[var(--primary)]" />
      </label>
      <div>
        <label htmlFor={`desc-${part.id}`} className="label">{o.description}</label>
        <textarea id={`desc-${part.id}`} rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
        <button type="button" disabled={pending} onClick={() => save(online)} className="btn btn-ghost btn-sm mt-2">{t.settings.notif.save}</button>
      </div>
      <div>
        <p className="label">{o.photo}</p>
        <div className="flex flex-wrap items-center gap-3">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="size-20 rounded-xl object-cover" />
          ) : part.photo_version ? (
            <span className="grid size-20 place-items-center rounded-xl text-primary bg-primary-soft"><Check aria-hidden className="size-6" /></span>
          ) : (
            <span className="grid size-20 place-items-center rounded-xl text-muted" style={{ background: 'var(--surface)' }}><ImageOff aria-hidden className="size-6" /></span>
          )}
          <label className={`btn btn-ghost btn-sm ${pending ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
            <Upload aria-hidden className="size-4" /> {part.photo_version ? o.replacePhoto : o.addPhoto}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { photo(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          </label>
          {part.photo_version && (
            <button type="button" disabled={pending} onClick={() => photo(null)} className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}>
              <Trash2 aria-hidden className="size-4" /> {o.removePhoto}
            </button>
          )}
        </div>
      </div>
      {msg.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{msg.error}</p>}
      {msg.ok && !pending && <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {o.saved}</p>}
    </div>
  );
}

export function StockView({ parts, locale, t, currency, shopName, canManage, selling = false, slug = null }: { parts: Part[]; locale: Locale; t: Dict; currency: string; shopName: string; canManage: boolean; /** Orders module on. */ selling?: boolean; slug?: string | null }) {
  const s = t.stock;
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [panel, setPanel] = useState<'add' | 'import' | null>(null);
  const [open, setOpen] = useState<{ id: string; what: 'edit' | 'purchase' | 'adjust' | 'moves' | 'online' } | null>(null);
  const [pending, start] = useTransition();
  const shown = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    return parts.filter((p) => (!lowOnly || p.low) && words.every((w) => norm(`${p.name} ${p.compatible} ${p.supplier}`).includes(w)));
  }, [parts, q, lowOnly]);
  const lowCount = parts.filter((p) => p.low).length;

  return (
    <div className="space-y-5">
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPanel(panel === 'add' ? null : 'add')} className="btn btn-primary btn-sm"><PackagePlus aria-hidden className="size-4" /> {s.add}</button>
          <button type="button" onClick={() => setPanel(panel === 'import' ? null : 'import')} className="btn btn-ghost btn-sm"><Upload aria-hidden className="size-4" /> {s.import}</button>
          <ShoppingList shopName={shopName} t={t} />
        </div>
      )}
      {panel === 'add' && <PartForm part={null} locale={locale} t={t} currency={currency} onDone={() => setPanel(null)} />}
      {panel === 'import' && <ImportBox locale={locale} t={t} onDone={() => setPanel(null)} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={s.search} aria-label={s.search} className="input ps-11" />
        </div>
        <button type="button" aria-pressed={lowOnly} onClick={() => setLowOnly(!lowOnly)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold" style={{ background: lowOnly ? 'color-mix(in srgb, var(--danger) 14%, transparent)' : 'var(--surface-2)', color: lowOnly ? 'var(--danger)' : undefined }}>
          <AlertTriangle aria-hidden className="size-4" /> {s.lowOnly} ({lowCount})
        </button>
      </div>

      {parts.length === 0 ? (
        <div className="glass p-8 text-center">
          <p className="font-semibold">{s.none}</p>
          <p className="mt-1 text-sm text-muted">{s.noneHint}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted">{s.noMatch}</p>
      ) : (
        <ul className="space-y-2.5">
          {shown.map((p) => (
            <li key={p.id} className="glass p-4" style={{ borderRadius: '1.25rem' }}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display truncate font-semibold">{p.name}{selling && p.online && <span className="ms-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 align-middle text-xs font-bold text-primary bg-primary-soft"><Globe aria-hidden className="size-3" /> {s.online.on}</span>}</p>
                  <p className="truncate text-sm text-muted">{[s.qualities[p.quality], p.compatible, p.supplier].filter(Boolean).join(' · ')}</p>
                  {p.waiting > 0 && <p className="mt-1 text-xs font-bold" style={{ color: 'var(--st-awaiting_parts-fg)' }}>{fill(s.waitingN, { n: p.waiting })}</p>}
                </div>
                <div className="text-end">
                  <p className="font-display text-2xl font-semibold tabular-nums" style={{ color: p.low ? 'var(--danger)' : undefined }}>{p.stock}</p>
                  <p className="text-xs text-muted">{p.low ? s.low : `${s.minStock} ${p.min_stock}`}</p>
                </div>
              </div>
              {canManage && p.cost_price !== null && (
                <p className="mt-2 text-sm text-muted tabular-nums">{s.cost}: {formatMoney(p.cost_price, currency, locale)}{p.sell_price !== null && <> · {s.sell}: {formatMoney(p.sell_price, currency, locale)}</>}</p>
              )}
              {canManage && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(['purchase', 'adjust', 'edit', 'moves'] as const).map((w) => (
                    <button key={w} type="button" aria-expanded={open?.id === p.id && open.what === w} onClick={() => setOpen(open?.id === p.id && open.what === w ? null : { id: p.id, what: w })} className="btn btn-ghost btn-sm">
                      {w === 'edit' && <Pencil aria-hidden className="size-4" />}
                      {w === 'purchase' ? s.receive : w === 'adjust' ? s.count : w === 'edit' ? s.edit : s.moves}
                    </button>
                  ))}
                  {selling && (
                    <button type="button" aria-expanded={open?.id === p.id && open.what === 'online'} onClick={() => setOpen(open?.id === p.id && open.what === 'online' ? null : { id: p.id, what: 'online' })} className="btn btn-ghost btn-sm">
                      <Globe aria-hidden className="size-4" /> {s.online.title}
                    </button>
                  )}
                  <button type="button" disabled={pending} onClick={() => start(async () => void (await archivePartAction(locale, p.id)))} className="btn btn-ghost btn-sm"><Archive aria-hidden className="size-4" /> {s.archive}</button>
                </div>
              )}
              {open?.id === p.id && (
                <div className="mt-3">
                  {open.what === 'edit' && <PartForm part={p} locale={locale} t={t} currency={currency} onDone={() => setOpen(null)} />}
                  {(open.what === 'purchase' || open.what === 'adjust') && <MoveForm part={p} mode={open.what} locale={locale} t={t} />}
                  {open.what === 'moves' && <Moves partId={p.id} locale={locale} t={t} />}
                  {open.what === 'online' && <OnlinePanel part={p} slug={slug} locale={locale} t={t} />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
