'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { api, ApiError, apiUpload, publicApi, type Me } from '@/lib/api';
import { toMinorUnits } from '@/lib/countries';
import { getDict, isLocale } from '@/lib/i18n';

export interface ShopState {
  ok?: boolean;
  error?: string;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const pick = (v: string, allowed: readonly string[], fallback: string) => (allowed.includes(v) ? v : fallback);
const IMAGE_CHOICES = ['lamp', 'bench', 'board', 'none', 'upload'] as const;

/** Owner: which optional modules are on (a checkbox per module; unchecked = off). */
export async function saveModulesAction(locale: string, _prev: ShopState, form: FormData): Promise<ShopState> {
  if (!isLocale(locale)) return {};
  const body = Object.fromEntries((['stock', 'timer', 'publicPage', 'ai', 'orders'] as const).map((k) => [k, form.get(k) === 'on']));
  try {
    await api('/tickets/modules', { method: 'PUT', body });
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).modules.error };
  }
  revalidatePath(`/${locale}`, 'layout');
  return { ok: true };
}

/** Owner: stuck delay, common-issue buttons, minimum margin (the other repair settings are kept). */
export async function saveBoardSettingsAction(locale: string, _prev: ShopState, form: FormData): Promise<ShopState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).settings.repairs;
  const stuck = str(form, 'stuckDays');
  const margin = str(form, 'minMarginPct');
  if (!/^\d{1,2}$/.test(stuck) || Number(stuck) > 60) return { error: t.errStuck };
  if (!/^\d{1,2}$/.test(margin) || Number(margin) > 90) return { error: t.errMargin };
  const issues = [...new Set(str(form, 'issues').split(/\r?\n/).map((l) => l.trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
  try {
    await api('/tickets/repair-settings', { method: 'PUT', body: { stuckDays: Number(stuck), minMarginPct: Number(margin), issues } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}`, 'layout');
  return { ok: true };
}

/** Owner: the public page (address, hours, prices…). Prices are typed one per line as "label = price". */
export async function saveProfileAction(locale: string, _prev: ShopState, form: FormData): Promise<ShopState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).profile;
  try {
    const me = await api<Me>('/auth/me');
    const prices: Array<{ label: string; price: number }> = [];
    for (const line of str(form, 'prices').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const at = line.lastIndexOf('=');
      const label = line.slice(0, at).trim();
      const price = toMinorUnits(line.slice(at + 1).trim(), me.shop.currency);
      if (at < 1 || !label || price === null || Number.isNaN(price)) return { error: t.error };
      prices.push({ label: label.slice(0, 80), price });
    }
    const whatsapp = str(form, 'whatsapp').replace(/[\s.-]/g, '');
    await api('/shop/profile', {
      method: 'PUT',
      body: {
        slug: str(form, 'slug').toLowerCase(),
        address: str(form, 'address'),
        hours: str(form, 'hours'),
        about: str(form, 'about'),
        whatsapp: whatsapp || null,
        mapsUrl: str(form, 'mapsUrl') || null,
        prices: prices.slice(0, 30),
        reviews: form.get('reviews') === 'on',
        template: pick(str(form, 'template'), ['atelier', 'lumiere', 'vitrine'], 'atelier'),
        accent: pick(str(form, 'accent'), ['amber', 'blue', 'emerald', 'rose', 'violet'], 'amber'),
        heroImage: pick(str(form, 'heroImage'), IMAGE_CHOICES, 'lamp'),
        shopImage: pick(str(form, 'shopImage'), IMAGE_CHOICES, 'board'),
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    return { error: err instanceof ApiError && err.status === 409 ? t.slugTaken : t.error };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

/** Owner: the one photo of an image place ("hero" or "shop"). The browser has already shrunk it to 1600 px. */
export async function uploadSiteImageAction(locale: string, slot: 'hero' | 'shop', form: FormData): Promise<ShopState> {
  if (!isLocale(locale) || !['hero', 'shop'].includes(slot)) return {};
  const t = getDict(locale).profile;
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) return { error: t.imageError };
  if (file.size > 10 * 1024 * 1024) return { error: t.imageTooBig };
  try {
    await apiUpload(`/shop/images/${slot}`, file, file.type || 'image/jpeg');
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.imageError };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

export async function deleteSiteImageAction(locale: string, slot: 'hero' | 'shop'): Promise<ShopState> {
  if (!isLocale(locale) || !['hero', 'shop'].includes(slot)) return {};
  try {
    await api(`/shop/images/${slot}`, { method: 'DELETE' });
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).profile.imageError };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

export async function moderateReviewAction(locale: string, id: string, status: 'approved' | 'rejected'): Promise<ShopState> {
  if (!isLocale(locale)) return {};
  try {
    await api(`/shop/reviews/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).modules.error };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

/** The customer rates their finished repair from the tracking page (no login: the link is the proof). */
export async function submitReviewAction(locale: string, token: string, _prev: ShopState, form: FormData): Promise<ShopState> {
  if (!isLocale(locale) || !/^[A-Za-z0-9_-]{43}$/.test(token)) return { error: 'invalid' };
  const t = getDict(locale).track;
  const rating = Number(form.get('rating'));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: t.reviewError };
  try {
    await publicApi(`/public/tickets/${token}/review`, { rating, comment: str(form, 'comment').slice(0, 500) });
  } catch {
    return { error: t.reviewError };
  }
  revalidatePath(`/${locale}/t/${token}`);
  return { ok: true };
}
