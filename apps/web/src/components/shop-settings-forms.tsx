'use client';

import { AlertCircle, Check, ExternalLink, ImageOff, Loader2, Star, Trash2, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useActionState, useRef, useState, useTransition } from 'react';
import { deleteSiteImageAction, moderateReviewAction, saveBoardSettingsAction, saveModulesAction, saveProfileAction, uploadSiteImageAction, type ShopState } from '@/app/actions/shop';
import type { Modules, RepairSettings, ReviewItem, ShopProfile, SiteImageChoice } from '@/lib/api';
import { fromMinorUnits } from '@/lib/countries';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { ACCENTS, STOCK_PHOTOS, type Accent, type StockPhoto } from '@/lib/site-look';
import { SubmitButton } from './submit-button';

function Status({ state, ok }: { state: ShopState; ok: string }) {
  if (state.error) return <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}><AlertCircle aria-hidden className="size-4" /> {state.error}</p>;
  if (state.ok) return <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check aria-hidden className="size-4" /> {ok}</p>;
  return null;
}

/** Accessible switch: a real checkbox styled as a toggle. */
function Switch({ name, label, hint, defaultChecked, disabled }: { name: string; label: string; hint: string; defaultChecked: boolean; disabled?: boolean }) {
  return (
    <label className={`flex items-start justify-between gap-4 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="mt-0.5 block text-sm text-muted">{hint}</span>
      </span>
      <span className="relative mt-1 inline-flex h-8 w-14 shrink-0">
        <input type="checkbox" role="switch" name={name} defaultChecked={defaultChecked} disabled={disabled} className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed" />
        <span className="absolute inset-0 rounded-full transition-colors peer-checked:bg-[var(--primary)] peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ring)]" style={{ background: 'var(--border-strong)' }} />
        <span className="absolute start-1 top-1 size-6 rounded-full bg-white shadow transition-transform peer-checked:translate-x-6 rtl:peer-checked:-translate-x-6" />
      </span>
    </label>
  );
}

/** Owner: switch the optional modules on or off. */
export function ModulesForm({ modules, aiReady, locale, t }: { modules: Modules; aiReady: boolean; locale: Locale; t: Dict }) {
  const m = t.modules;
  const [state, action] = useActionState(saveModulesAction.bind(null, locale), {} as ShopState);
  return (
    <form action={action} className="space-y-5">
      <Switch name="stock" label={m.stock.label} hint={m.stock.hint} defaultChecked={modules.stock} />
      <Switch name="timer" label={m.timer.label} hint={m.timer.hint} defaultChecked={modules.timer} />
      <Switch name="publicPage" label={m.publicPage.label} hint={m.publicPage.hint} defaultChecked={modules.publicPage} />
      <Switch name="orders" label={m.orders.label} hint={`${m.orders.hint} ${m.ordersNeeds}`} defaultChecked={modules.orders} />
      <Switch name="ai" label={m.ai.label} hint={aiReady ? m.ai.hint : `${m.ai.hint} ${m.aiUnavailable}`} defaultChecked={modules.ai} disabled={!aiReady && !modules.ai} />
      <Status state={state} ok={m.saved} />
      <div className="max-w-xs"><SubmitButton>{t.settings.notif.save}</SubmitButton></div>
    </form>
  );
}

/** Owner: stuck delay, the shop's own common-issue buttons, minimum margin. */
export function BoardSettingsForm({ settings, locale, t }: { settings: RepairSettings; locale: Locale; t: Dict }) {
  const r = t.settings.repairs;
  const [state, action] = useActionState(saveBoardSettingsAction.bind(null, locale), {} as ShopState);
  return (
    <form action={action} className="space-y-6">
      <div>
        <label htmlFor="stuckDays" className="label">{r.stuck}</label>
        <input id="stuckDays" name="stuckDays" type="number" min={0} max={60} required inputMode="numeric" dir="ltr" defaultValue={settings.stuckDays} className="input max-w-40" aria-describedby="stuck-hint" />
        <p id="stuck-hint" className="hint">{r.stuckHint}</p>
      </div>
      <div>
        <label htmlFor="issues" className="label">{r.issues}</label>
        <textarea id="issues" name="issues" rows={6} defaultValue={settings.issues.join('\n')} placeholder={t.repair.issues.join('\n')} className="input" aria-describedby="issues-hint" />
        <p id="issues-hint" className="hint">{r.issuesHint}</p>
      </div>
      <div>
        <label htmlFor="minMarginPct" className="label">{r.minMargin}</label>
        <input id="minMarginPct" name="minMarginPct" type="number" min={0} max={90} required inputMode="numeric" dir="ltr" defaultValue={settings.minMarginPct} className="input max-w-40" aria-describedby="margin-hint" />
        <p id="margin-hint" className="hint">{r.minMarginHint}</p>
      </div>
      <Status state={state} ok={r.saved} />
      <div className="max-w-xs"><SubmitButton>{t.settings.notif.save}</SubmitButton></div>
    </form>
  );
}

// The border colour lives in classes only (no inline style), so the chosen card's blue border always wins.
const pick = 'group/pick relative cursor-pointer overflow-hidden rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface)] has-[:checked]:border-[var(--primary)] has-[:checked]:bg-primary-soft has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[var(--ring)]';

/** A check mark on the chosen card. */
const Chosen = () => (
  <span aria-hidden className="absolute end-2 top-2 hidden size-6 place-items-center rounded-full text-white shadow group-has-[:checked]/pick:grid" style={{ background: 'var(--primary)' }}>
    <Check className="size-4" strokeWidth={3} />
  </span>
);

/** A tiny drawing of each page style, so the owner sees the difference before choosing. */
function TemplateThumb({ tpl }: { tpl: 'atelier' | 'lumiere' | 'vitrine' }) {
  const bar = (w: string, c: string) => <span className="block h-1.5 rounded-full" style={{ width: w, background: c }} />;
  if (tpl === 'atelier')
    return (
      <span className="grid aspect-[16/9] grid-cols-[1.2fr_1fr] items-center gap-2 p-3" style={{ background: '#070b24' }} aria-hidden>
        <span className="space-y-1.5">{bar('40%', '#ffb547')}{bar('85%', '#fff')}{bar('60%', 'rgb(255 255 255 / .5)')}{bar('35%', '#ffb547')}</span>
        <span className="h-full rounded-md" style={{ background: 'linear-gradient(160deg,#5b4a2b,#0b0f2a)' }} />
      </span>
    );
  if (tpl === 'lumiere')
    return (
      <span className="grid aspect-[16/9] grid-cols-[1fr_1.1fr] items-center gap-2 p-3" style={{ background: '#f7f8fc' }} aria-hidden>
        <span className="h-full rounded-md" style={{ background: 'linear-gradient(160deg,#c7d2fe,#e0e7ff)' }} />
        <span className="space-y-1.5">{bar('40%', '#1d4ed8')}{bar('90%', '#0f172a')}{bar('65%', '#94a3b8')}{bar('35%', '#60a5fa')}</span>
      </span>
    );
  return (
    <span className="relative grid aspect-[16/9] place-items-center p-3" style={{ background: 'linear-gradient(160deg,#3b2f1c,#0b0f2a)' }} aria-hidden>
      <span className="w-2/3 space-y-1.5 text-center">{bar('100%', '#fff')}{bar('60%', '#ffb547')}</span>
      <span className="absolute inset-x-3 bottom-2 flex justify-between">{bar('30%', 'rgb(255 255 255 / .6)')}{bar('15%', '#ffb547')}</span>
    </span>
  );
}

/**
 * One image place: pick one of our photos, none, or "my photo". The shop keeps at most ONE photo here: sending another
 * replaces it, and it can be deleted (the place then goes back to one of our photos).
 */
function ImagePlace({ slot, profile, locale, t }: { slot: 'hero' | 'shop'; profile: ShopProfile; locale: Locale; t: Dict }) {
  const p = t.profile;
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();
  const [error, setError] = useState('');
  const name = slot === 'hero' ? 'heroImage' : 'shopImage';
  const current = profile[name] ?? (slot === 'hero' ? 'lamp' : 'board');
  const uploaded = profile.uploads?.[slot];
  const own = uploaded && profile.slug ? `/${locale}/s/${profile.slug}/img/${slot}?v=${uploaded}` : null;
  const choices: Array<{ value: SiteImageChoice; src: string | null; label: string }> = [
    ...(Object.keys(STOCK_PHOTOS) as StockPhoto[]).map((k) => ({ value: k as SiteImageChoice, src: STOCK_PHOTOS[k].src, label: p.covers[k] })),
    ...(own ? [{ value: 'upload' as const, src: own, label: p.choiceUpload }] : []),
    { value: 'none', src: null, label: p.choiceNone },
  ];

  const send = (file: File | undefined) =>
    file &&
    start(async () => {
      setError('');
      const form = new FormData();
      form.set('file', await downscale(file), 'photo.jpg');
      const r = await uploadSiteImageAction(locale, slot, form);
      if (r.error) setError(r.error);
      else router.refresh();
      if (input.current) input.current.value = '';
    });
  const remove = () =>
    start(async () => {
      setError('');
      const r = await deleteSiteImageAction(locale, slot);
      if (r.error) setError(r.error);
      else router.refresh();
    });

  return (
    <div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
      <p className="mb-3 font-semibold">{p.places[slot]}</p>
      {/* key: after an upload or a delete the server's new choice becomes the checked one */}
      <div key={`${current}-${uploaded ?? 0}`} role="radiogroup" aria-label={p.places[slot]} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {choices.map((c) => (
          <label key={c.value} className={pick}>
            <Chosen />
            <input type="radio" name={name} value={c.value} defaultChecked={current === c.value} className="sr-only" />
            {c.src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.src} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
            ) : (
              <span className="grid aspect-[4/3] place-items-center text-muted" aria-hidden><ImageOff className="size-6" /></span>
            )}
            <span className="block truncate px-2 py-1.5 text-xs font-semibold">{c.label}</span>
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id={`site-img-${slot}`} onChange={(e) => send(e.target.files?.[0])} disabled={busy} />
        <label htmlFor={`site-img-${slot}`} className={`btn btn-ghost btn-sm cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Upload aria-hidden className="size-4" />}
          {busy ? p.uploading : own ? p.replace : p.upload}
        </label>
        {own && (
          <button type="button" disabled={busy} onClick={remove} className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}>
            <Trash2 aria-hidden className="size-4" /> {p.remove}
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm font-medium" style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}

/** Shrinks a photo before sending it (12 MP phone shots are several MB); the server re-encodes it anyway. */
async function downscale(file: File, max = 1600): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return (await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))) ?? file;
  } catch {
    return file;
  }
}

/** Owner: the public page shown at /s/<slug>. */
export function ProfileForm({ profile, currency, origin, locale, t }: { profile: ShopProfile; currency: string; origin: string; locale: Locale; t: Dict }) {
  const p = t.profile;
  const [state, action] = useActionState(saveProfileAction.bind(null, locale), {} as ShopState);
  const [slug, setSlug] = useState(profile.slug ?? '');
  const url = `${origin}/${locale}/s/${slug || '…'}`;
  const field = (name: keyof ShopProfile, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`pf-${name}`} className="label">{label}</label>
      <input id={`pf-${name}`} name={name} className="input" autoComplete="off" defaultValue={(profile[name] as string | null) ?? ''} {...props} />
    </div>
  );
  const area = (name: 'address' | 'hours', label: string, rows: number, max: number) => (
    <div>
      <label htmlFor={`pf-${name}`} className="label">{label}</label>
      <textarea id={`pf-${name}`} name={name} rows={rows} maxLength={max} defaultValue={profile[name] ?? ''} className="input" />
    </div>
  );
  return (
    <form action={action} className="space-y-5">
      <div>
        <label htmlFor="pf-slug" className="label">{p.slug}</label>
        <input id="pf-slug" name="slug" required minLength={3} maxLength={40} pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} className="input" aria-describedby="slug-hint" />
        <p id="slug-hint" className="hint" dir="auto">{fill(p.slugHint, { url })}</p>
      </div>
      {/* Several lines are kept: the public page shows them line by line */}
      {area('address', p.address, 2, 200)}
      {area('hours', p.hours, 3, 300)}
      <div>
        <label htmlFor="pf-about" className="label">{p.about}</label>
        <textarea id="pf-about" name="about" rows={3} maxLength={500} defaultValue={profile.about} className="input" />
      </div>
      {field('whatsapp', p.whatsapp, { type: 'tel', inputMode: 'tel', dir: 'ltr', placeholder: '+216 …' })}
      {field('mapsUrl', p.mapsUrl, { type: 'url', dir: 'ltr', placeholder: 'https://maps.google.com/…' })}
      <div>
        <label htmlFor="pf-prices" className="label">{p.prices} ({currency})</label>
        <textarea id="pf-prices" name="prices" rows={6} defaultValue={profile.prices.map((x) => `${x.label} = ${fromMinorUnits(x.price, currency)}`).join('\n')} className="input" aria-describedby="prices-hint" />
        <p id="prices-hint" className="hint">{p.pricesHint}</p>
      </div>
      {/* ---- style of the page */}
      <fieldset>
        <legend className="label">{p.design}</legend>
        <div className="grid grid-cols-3 gap-2.5">
          {(['atelier', 'lumiere', 'vitrine'] as const).map((tpl) => (
            <label key={tpl} className={pick}>
              <input type="radio" name="template" value={tpl} defaultChecked={(profile.template ?? 'atelier') === tpl} className="sr-only" />
              <TemplateThumb tpl={tpl} />
              <Chosen />
              <span className="block truncate px-2 pt-2 pb-2 text-sm font-semibold sm:px-3 sm:pb-0">{p.templates[tpl].label}</span>
              <span className="hidden px-3 pb-3 text-xs text-muted sm:block">{p.templates[tpl].hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">{p.accent}</legend>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(ACCENTS) as Accent[]).map((a) => (
            <label key={a} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-[var(--border-strong)] py-1 ps-1 pe-3 text-sm font-semibold has-[:checked]:border-[var(--primary)] has-[:checked]:bg-primary-soft has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[var(--ring)]">
              <input type="radio" name="accent" value={a} defaultChecked={(profile.accent ?? 'amber') === a} className="sr-only" />
              <span className="size-8 rounded-full" style={{ background: ACCENTS[a].bg }} aria-hidden />
              {p.accents[a]}
            </label>
          ))}
        </div>
      </fieldset>

      {/* ---- one picture per place */}
      <fieldset className="space-y-5">
        <legend className="label">{p.imagesTitle}</legend>
        <p className="-mt-1 text-sm text-muted">{p.imagesHint}</p>
        {(['hero', 'shop'] as const).map((slot) => (
          <ImagePlace key={slot} slot={slot} profile={profile} locale={locale} t={t} />
        ))}
      </fieldset>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" name="reviews" defaultChecked={profile.reviews} className="size-5" /> <span className="font-semibold">{p.showReviews}</span>
      </label>
      <Status state={state} ok={p.saved} />
      <div className="flex flex-wrap gap-2">
        <div className="max-w-xs"><SubmitButton>{p.save}</SubmitButton></div>
        {profile.slug && (
          <a href={`/${locale}/s/${profile.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost"><ExternalLink aria-hidden className="size-4" /> {p.view}</a>
        )}
      </div>
    </form>
  );
}

export function Stars({ n, label }: { n: number; label?: string }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={label ?? `${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} aria-hidden className="size-4" style={{ color: '#f59e0b', fill: i <= n ? '#f59e0b' : 'transparent' }} />)}
    </span>
  );
}

/** Owner / manager: approve or hide the reviews customers left. */
export function ReviewsList({ reviews, locale, t }: { reviews: ReviewItem[]; locale: Locale; t: Dict }) {
  const r = t.reviews;
  const [items, setItems] = useState(reviews);
  const [pending, start] = useTransition();
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const set = (id: string, status: 'approved' | 'rejected') =>
    start(async () => {
      const res = await moderateReviewAction(locale, id, status);
      if (res.ok) setItems((all) => all.map((x) => (x.id === id ? { ...x, status } : x)));
    });
  if (items.length === 0) return <p className="text-sm text-muted">{r.none}</p>;
  return (
    <ul className="space-y-3">
      {items.map((x) => (
        <li key={x.id} className="rounded-2xl p-4" style={{ background: 'var(--surface-2)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Stars n={x.rating} />
            <span className="text-xs font-semibold text-muted">{fill(r.repair, { n: x.ticket_number })} · {fmt.format(new Date(x.created_at))} · {r.status[x.status]}</span>
          </div>
          {x.comment && <p className="mt-2 text-sm [overflow-wrap:anywhere]">{x.comment}</p>}
          <div className="mt-3 flex gap-2">
            {x.status !== 'approved' && <button type="button" disabled={pending} onClick={() => set(x.id, 'approved')} className="btn btn-primary btn-sm">{r.approve}</button>}
            {x.status !== 'rejected' && <button type="button" disabled={pending} onClick={() => set(x.id, 'rejected')} className="btn btn-ghost btn-sm">{r.reject}</button>}
          </div>
        </li>
      ))}
    </ul>
  );
}
