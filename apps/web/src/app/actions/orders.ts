'use server';

import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { api, ApiError, apiUpload, publicApi, type Me, type OrderDetail } from '@/lib/api';
import { toMinorUnits } from '@/lib/countries';
import { fill, getDict, isLocale } from '@/lib/i18n';

export interface OrderActionState {
  ok?: boolean;
  error?: string;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

// ---------------------------------------------------------------- buyers

/**
 * The buyer confirms the order. Only product ids and quantities are sent: the API reads the prices from the catalog.
 * On success the buyer lands on their order's page (its link is their receipt).
 */
export async function placeOrderAction(locale: string, slug: string, items: Array<{ productId: string; quantity: number }>, _prev: OrderActionState, form: FormData): Promise<OrderActionState> {
  if (!isLocale(locale) || !/^[a-z0-9-]{3,40}$/.test(slug)) return {};
  const t = getDict(locale).shopOrder.errors;
  if (!items.length) return { error: t.generic };
  let token: string;
  try {
    const r = await publicApi<{ token: string }>(`/public/shops/${slug}/orders`, {
      items: items.slice(0, 20).map((i) => ({ productId: i.productId, quantity: Math.min(20, Math.max(1, Math.round(i.quantity))) })),
      name: str(form, 'name'),
      phone: str(form, 'phone'),
      region: str(form, 'region'),
      city: str(form, 'city'),
      address: str(form, 'address'),
      note: str(form, 'note'),
      ...(str(form, 'website') ? { website: str(form, 'website') } : {}),
    });
    token = r.token;
  } catch (err) {
    if (err instanceof ApiError) {
      const code = (err.body as { code?: string } | null)?.code;
      if (err.status === 429 && code === 'too_many') return { error: t.tooMany };
      if (code === 'out_of_stock') return { error: t.outOfStock };
      if (code === 'unavailable') return { error: t.unavailable };
      if (code === 'phone' || (err.status === 400 && err.body?.errors?.some((e) => e.path === 'phone'))) return { error: t.phone };
    }
    return { error: t.generic };
  }
  redirect(`/${locale}/o/${token}?new=1`);
}

// ---------------------------------------------------------------- staff

export async function moveOrderAction(locale: string, orderId: string, status: string, extra: { carrier?: string; tracking?: string; note?: string } = {}): Promise<OrderActionState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).orders;
  try {
    await api<OrderDetail>(`/orders/${encodeURIComponent(orderId)}/status`, { method: 'POST', body: { status, ...extra } });
  } catch (err) {
    unstable_rethrow(err);
    const body = err instanceof ApiError ? (err.body as { code?: string; products?: string[] } | null) : null;
    if (body?.code === 'out_of_stock') return { error: fill(t.outOfStock, { names: (body.products ?? []).join(', ') }) };
    return { error: t.error };
  }
  revalidatePath(`/${locale}/orders/${orderId}`);
  revalidatePath(`/${locale}/orders`);
  revalidatePath(`/${locale}`, 'layout'); // the menu badge
  return { ok: true };
}

/** Owner: delivery fee and free-delivery threshold, typed in the shop currency ("7" or "7.500"). */
export async function saveOrderSettingsAction(locale: string, _prev: OrderActionState, form: FormData): Promise<OrderActionState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).orders.settings;
  try {
    const me = await api<Me>('/auth/me');
    const fee = toMinorUnits(str(form, 'deliveryFee'), me.shop.currency);
    const free = toMinorUnits(str(form, 'freeDeliveryFrom'), me.shop.currency);
    if (fee === null || Number.isNaN(fee) || Number.isNaN(free)) return { error: t.error };
    await api('/orders/settings', { method: 'PUT', body: { deliveryFee: fee, freeDeliveryFrom: free } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

// ---------------------------------------------------------------- catalog

export async function setOnlineAction(locale: string, partId: string, online: boolean, description: string): Promise<OrderActionState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).stock.online;
  try {
    await api(`/parts/${encodeURIComponent(partId)}/online`, { method: 'PATCH', body: { online, description: description.trim().slice(0, 300) } });
  } catch (err) {
    unstable_rethrow(err);
    const code = err instanceof ApiError ? (err.body as { code?: string } | null)?.code : undefined;
    return { error: code === 'no_price' ? t.noPrice : t.error };
  }
  revalidatePath(`/${locale}/stock`);
  return { ok: true };
}

export async function productPhotoAction(locale: string, partId: string, form: FormData | null): Promise<OrderActionState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).stock.online;
  try {
    if (form) {
      const file = form.get('file');
      if (!(file instanceof Blob) || file.size === 0 || file.size > 10 * 1024 * 1024) return { error: t.error };
      await apiUpload(`/parts/${encodeURIComponent(partId)}/photo`, file, file.type || 'image/jpeg');
    } else {
      await api(`/parts/${encodeURIComponent(partId)}/photo`, { method: 'DELETE' });
    }
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}/stock`);
  return { ok: true };
}
