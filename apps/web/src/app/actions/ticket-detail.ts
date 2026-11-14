'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { api, ApiError, type Me } from '@/lib/api';
import { toMinorUnits } from '@/lib/countries';
import { PROMISE_HOUR, zonedDayToIso } from '@/lib/dates';
import { getDict, isLocale } from '@/lib/i18n';

type PhotoSlot = { ok: true; uploadUrl: string } | { ok: false };

/** Step 1 of a photo upload: reserve a slot and get a short-lived signed URL for the browser to PUT the image to. */
export async function requestPhotoSlot(ticketId: string): Promise<PhotoSlot> {
  try {
    const slot = await api<{ uploadUrl: string }>(`/tickets/${encodeURIComponent(ticketId)}/photos`, { method: 'POST', body: { kind: 'intake' } });
    return { ok: true, uploadUrl: slot.uploadUrl };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false };
  }
}

/** Step 3: after the browser finished uploading, refresh the page data. */
export async function refreshTicket(locale: string, ticketId: string) {
  if (isLocale(locale)) revalidatePath(`/${locale}/tickets/${ticketId}`);
}

export type PasscodeResult = { ok: true; passcode: string } | { ok: false; reason: 'denied' | 'none' | 'error' };

export async function revealPasscode(ticketId: string): Promise<PasscodeResult> {
  try {
    const r = await api<{ passcode: string }>(`/tickets/${encodeURIComponent(ticketId)}/passcode`);
    return { ok: true, passcode: r.passcode };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ApiError) {
      if (err.status === 403) return { ok: false, reason: 'denied' };
      if (err.status === 404) return { ok: false, reason: 'none' };
    }
    return { ok: false, reason: 'error' };
  }
}

export interface PriceState {
  ok?: boolean;
  error?: string;
  values?: { estimate: string; final: string };
}

export async function updatePriceAction(locale: string, ticketId: string, _prev: PriceState, form: FormData): Promise<PriceState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).detail;
  const estimateRaw = String(form.get('estimate') ?? '').trim();
  const finalRaw = String(form.get('final') ?? '').trim();
  const values = { estimate: estimateRaw, final: finalRaw };
  try {
    const me = await api<Me>('/auth/me');
    const estimate = toMinorUnits(estimateRaw, me.shop.currency);
    const final = toMinorUnits(finalRaw, me.shop.currency);
    if (Number.isNaN(estimate) || Number.isNaN(final)) return { error: t.priceError, values };
    await api(`/tickets/${encodeURIComponent(ticketId)}`, { method: 'PATCH', body: { estimateAmount: estimate, finalAmount: final } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.priceError, values };
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  revalidatePath(`/${locale}/board`);
  return { ok: true, values };
}

export async function setCustomerOptOut(locale: string, customerId: string, optOut: boolean): Promise<{ ok: boolean }> {
  if (!isLocale(locale)) return { ok: false };
  try {
    await api(`/customers/${encodeURIComponent(customerId)}`, { method: 'PATCH', body: { notifyOptOut: optOut } });
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false };
  }
  revalidatePath(`/${locale}/customers/${customerId}`);
  return { ok: true };
}

export interface QuoteState {
  ok?: boolean;
  error?: string;
  values?: { amount: string; reason: string };
}

/** Staff asks the customer to approve a new price; the customer is messaged a link. */
export async function proposeQuoteAction(locale: string, ticketId: string, _prev: QuoteState, form: FormData): Promise<QuoteState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).quote;
  const amountRaw = String(form.get('amount') ?? '').trim();
  const reason = String(form.get('reason') ?? '').trim();
  const values = { amount: amountRaw, reason };
  try {
    const me = await api<Me>('/auth/me');
    const amount = toMinorUnits(amountRaw, me.shop.currency);
    if (amount === null || Number.isNaN(amount)) return { error: t.error, values };
    await api(`/tickets/${encodeURIComponent(ticketId)}/quote`, { method: 'POST', body: { amount, reason } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error, values };
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  revalidatePath(`/${locale}/board`);
  return { ok: true };
}

/** Staff records the customer's answer given by phone or in the shop. */
export async function decideQuoteByStaffAction(locale: string, ticketId: string, _prev: QuoteState, form: FormData): Promise<QuoteState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).quote;
  const note = String(form.get('note') ?? '').trim();
  try {
    await api(`/tickets/${encodeURIComponent(ticketId)}/quote/decision`, {
      method: 'POST',
      body: { accept: form.get('accept') === 'true', ...(note ? { note } : {}) },
    });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  revalidatePath(`/${locale}/board`);
  return { ok: true };
}

/** The shop pressed "Open WhatsApp": keep a trace in the repair history (we cannot know whether Send was pressed). */
export async function markWhatsappOpened(locale: string, ticketId: string, event: string): Promise<void> {
  if (!isLocale(locale)) return;
  try {
    await api(`/notifications/whatsapp/${encodeURIComponent(ticketId)}/opened`, { method: 'POST', body: { event } });
  } catch (err) {
    unstable_rethrow(err);
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
}

export interface PromisedState {
  ok?: boolean;
  error?: string;
}

/** Sets (a day in the shop's time zone) or removes (empty value) the "ready by" date promised to the customer. */
export async function updatePromisedAction(locale: string, ticketId: string, _prev: PromisedState, form: FormData): Promise<PromisedState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).detail;
  const day = String(form.get('promised') ?? '').trim();
  try {
    let promisedAt: string | null = null;
    if (day) {
      const me = await api<Me>('/auth/me');
      promisedAt = zonedDayToIso(day, PROMISE_HOUR, me.shop.timezone);
      if (!promisedAt) return { error: t.promisedError };
    }
    await api(`/tickets/${encodeURIComponent(ticketId)}`, { method: 'PATCH', body: { promisedAt } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.promisedError };
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  revalidatePath(`/${locale}/board`);
  return { ok: true };
}

export interface WarrantyState {
  ok?: boolean;
  error?: string;
}

/** Warranty of one repair, in days after hand-back (0 = none). */
export async function updateWarrantyAction(locale: string, ticketId: string, _prev: WarrantyState, form: FormData): Promise<WarrantyState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).detail;
  const raw = String(form.get('warrantyDays') ?? '').trim();
  const days = Number(raw);
  if (!/^\d{1,3}$/.test(raw) || days > 730) return { error: t.warrantyError };
  try {
    await api(`/tickets/${encodeURIComponent(ticketId)}`, { method: 'PATCH', body: { warrantyDays: days } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.warrantyError };
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  return { ok: true };
}

export interface AssignState {
  ok?: boolean;
  error?: string;
}

/** Hand a repair to someone (or take the assignment away with an empty value). */
export async function assignTicketAction(locale: string, ticketId: string, _prev: AssignState, form: FormData): Promise<AssignState> {
  if (!isLocale(locale)) return {};
  const userId = String(form.get('assignee') ?? '');
  try {
    await api(`/tickets/${encodeURIComponent(ticketId)}`, { method: 'PATCH', body: { assignedTo: userId || null } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).detail.assignError };
  }
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  revalidatePath(`/${locale}/board`);
  return { ok: true };
}
