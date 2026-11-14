'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { api, ApiError, type Me, type PartMove, type ShoppingGroup, type TicketPart } from '@/lib/api';
import { toMinorUnits } from '@/lib/countries';
import type { ImportRow } from '@/lib/csv';
import { getDict, isLocale } from '@/lib/i18n';

export interface PartState {
  ok?: boolean;
  error?: string;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const int = (f: FormData, k: string, fallback: number) => {
  const raw = str(f, k);
  if (raw === '') return fallback;
  return /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
};

/** Reads the part form (prices typed like "45.500" in the shop currency). Returns null when a field is invalid. */
function readPart(form: FormData, currency: string, withStock: boolean) {
  const cost = toMinorUnits(str(form, 'costPrice'), currency);
  const sell = toMinorUnits(str(form, 'sellPrice'), currency);
  const minStock = int(form, 'minStock', 1);
  const stock = int(form, 'stock', 0);
  const phone = str(form, 'supplierPhone').replace(/[\s.-]/g, '');
  if (!str(form, 'name') || Number.isNaN(cost) || Number.isNaN(sell) || Number.isNaN(minStock) || Number.isNaN(stock)) return null;
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) return null;
  return {
    name: str(form, 'name'),
    compatible: str(form, 'compatible'),
    quality: str(form, 'quality') === 'original' ? 'original' : 'compatible',
    costPrice: cost ?? 0,
    sellPrice: sell,
    supplier: str(form, 'supplier'),
    supplierPhone: phone || null,
    minStock,
    ...(withStock ? { stock } : {}),
  };
}

/** Adds a colour to an article (colorOf), or changes a colour (partId). Name, swatch, selling price (optional), stock or alert level. */
export async function saveColorAction(locale: string, target: { colorOf: string } | { partId: string }, _prev: PartState, form: FormData): Promise<PartState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).stock;
  const label = str(form, 'label').slice(0, 40);
  const color = str(form, 'color');
  if (!label || !/^#[0-9a-f]{6}$/i.test(color)) return { error: t.colors.error };
  try {
    const me = await api<Me>('/auth/me');
    const sell = toMinorUnits(str(form, 'sellPrice'), me.shop.currency);
    if (Number.isNaN(sell)) return { error: t.colors.error };
    if ('colorOf' in target) {
      const stock = int(form, 'stock', 0);
      if (Number.isNaN(stock)) return { error: t.colors.error };
      await api(`/parts/${encodeURIComponent(target.colorOf)}/colors`, { method: 'POST', body: { label, color, stock, sellPrice: sell } });
    } else {
      const minStock = int(form, 'minStock', 1);
      if (Number.isNaN(minStock)) return { error: t.colors.error };
      await api(`/parts/${encodeURIComponent(target.partId)}`, { method: 'PATCH', body: { variantLabel: label, variantColor: color, sellPrice: sell, minStock } });
    }
  } catch (err) {
    unstable_rethrow(err);
    const code = err instanceof ApiError ? (err.body as { code?: string } | null)?.code : undefined;
    return { error: code === 'duplicate' ? t.colors.duplicate : code === 'article_stock' ? t.colors.articleStock : code === 'article_waiting' ? t.colors.articleWaiting : t.colors.error };
  }
  revalidatePath(`/${locale}/stock`);
  return { ok: true };
}

export async function savePartAction(locale: string, partId: string | null, _prev: PartState, form: FormData): Promise<PartState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).stock;
  try {
    const me = await api<Me>('/auth/me');
    const body = readPart(form, me.shop.currency, partId === null);
    if (!body) return { error: t.error };
    if (partId) await api(`/parts/${encodeURIComponent(partId)}`, { method: 'PATCH', body });
    else await api('/parts', { method: 'POST', body });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}/stock`);
  return { ok: true };
}

export async function archivePartAction(locale: string, partId: string): Promise<PartState> {
  if (!isLocale(locale)) return {};
  try {
    await api(`/parts/${encodeURIComponent(partId)}`, { method: 'PATCH', body: { archived: true } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).stock.error };
  }
  revalidatePath(`/${locale}/stock`);
  return { ok: true };
}

/** Stock received (+N) or a corrected count (the new number on the shelf). */
export async function moveStockAction(locale: string, part: { id: string; stock: number }, mode: 'purchase' | 'adjust', _prev: PartState, form: FormData): Promise<PartState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).stock;
  const n = int(form, 'qty', NaN);
  if (Number.isNaN(n)) return { error: t.error };
  const delta = mode === 'purchase' ? n : n - part.stock;
  if (delta === 0) return { ok: true };
  if (mode === 'purchase' && n < 1) return { error: t.error };
  try {
    await api(`/parts/${encodeURIComponent(part.id)}/moves`, { method: 'POST', body: { delta, reason: mode } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: err instanceof ApiError && err.status === 409 ? t.notEnough : t.error };
  }
  revalidatePath(`/${locale}/stock`);
  return { ok: true };
}

export async function partMovesAction(partId: string): Promise<PartMove[]> {
  try {
    return await api<PartMove[]>(`/parts/${encodeURIComponent(partId)}/moves`);
  } catch (err) {
    unstable_rethrow(err);
    return [];
  }
}


/** CSV rows (already split in the browser) are converted and validated here, then imported all at once. */
export async function importPartsAction(locale: string, rows: ImportRow[]): Promise<{ ok?: boolean; imported?: number; error?: string }> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).stock;
  try {
    const me = await api<Me>('/auth/me');
    const parts = [];
    for (const r of rows.slice(0, 500)) {
      const f = new FormData();
      for (const [k, v] of Object.entries(r)) f.set(k, v);
      const p = readPart(f, me.shop.currency, true);
      if (!p) return { error: t.error };
      parts.push(p);
    }
    const res = await api<{ imported: number }>('/parts/import', { method: 'POST', body: { parts } });
    revalidatePath(`/${locale}/stock`);
    return { ok: true, imported: res.imported };
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
}

export async function shoppingListAction(): Promise<ShoppingGroup[]> {
  try {
    return await api<ShoppingGroup[]>('/parts/shopping-list');
  } catch (err) {
    unstable_rethrow(err);
    return [];
  }
}

// ---------- parts on a repair ----------

export async function addTicketPartAction(locale: string, ticketId: string, partId: string, quantity: number): Promise<{ parts?: TicketPart[]; error?: string }> {
  if (!isLocale(locale)) return {};
  try {
    const parts = await api<TicketPart[]>(`/tickets/${encodeURIComponent(ticketId)}/parts`, { method: 'POST', body: { partId, quantity } });
    revalidatePath(`/${locale}/tickets/${ticketId}`);
    return { parts };
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).parts.error };
  }
}

export async function consumeTicketPartAction(locale: string, ticketId: string, id: string): Promise<{ parts?: TicketPart[]; error?: string }> {
  if (!isLocale(locale)) return {};
  try {
    const parts = await api<TicketPart[]>(`/tickets/${encodeURIComponent(ticketId)}/parts/${encodeURIComponent(id)}/use`, { method: 'POST' });
    revalidatePath(`/${locale}/tickets/${ticketId}`);
    return { parts };
  } catch (err) {
    unstable_rethrow(err);
    const t = getDict(locale);
    return { error: err instanceof ApiError && err.status === 409 ? t.stock.notEnough : t.parts.error };
  }
}

export async function removeTicketPartAction(locale: string, ticketId: string, id: string): Promise<{ parts?: TicketPart[]; error?: string }> {
  if (!isLocale(locale)) return {};
  try {
    const parts = await api<TicketPart[]>(`/tickets/${encodeURIComponent(ticketId)}/parts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    revalidatePath(`/${locale}/tickets/${ticketId}`);
    return { parts };
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).parts.error };
  }
}
