'use server';

import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { api, ApiError, type Me } from '@/lib/api';
import { countryByCode, toInternational, toMinorUnits } from '@/lib/countries';
import { addDays, dayOf, PROMISE_HOUR, zonedDayToIso } from '@/lib/dates';
import { getDict, isLocale } from '@/lib/i18n';

export interface MoveResult {
  ok: boolean;
  error?: string;
}

export async function moveTicket(locale: string, ticketId: string, status: string): Promise<MoveResult> {
  if (!isLocale(locale)) return { ok: false };
  try {
    await api(`/tickets/${encodeURIComponent(ticketId)}/status`, { method: 'POST', body: { status } });
  } catch (err) {
    unstable_rethrow(err); // let redirects (expired session) through
    return { ok: false, error: getDict(locale).board.moveFailed };
  }
  revalidatePath(`/${locale}/board`);
  revalidatePath(`/${locale}/tickets/${ticketId}`);
  return { ok: true };
}

export interface RepairState {
  error?: string;
  fields?: Record<string, string>;
  /** Echoed back so a failed submit does not wipe what staff already typed. */
  values?: Record<string, string>;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function createRepairAction(locale: string, _prev: RepairState, form: FormData): Promise<RepairState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  const t = getDict(locale).repair;

  const values: Record<string, string> = Object.fromEntries(
    ['phone', 'name', 'brand', 'model', 'imei', 'problem', 'estimate', 'passcode', 'promised'].map((k) => [k, str(form, k)]),
  );
  const fields: Record<string, string> = {};
  const imei = str(form, 'imei').replace(/\s/g, '');
  if (imei && !/^\d{14,16}$/.test(imei)) fields.imei = t.errImei;

  let ticketNumber: number;
  try {
    const me = await api<Me>('/auth/me');
    const country = countryByCode(me.shop.country);

    const phone = toInternational(str(form, 'phone'), country?.dial ?? '216');
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) fields.phone = t.errPhone;

    const estimate = toMinorUnits(str(form, 'estimate'), me.shop.currency);
    if (Number.isNaN(estimate)) fields.estimate = t.errAmount;

    // "Ready by" is a day in the shop's time zone, kept until the end of the working day.
    let promisedAt: string | null = null;
    if (values.promised) {
      promisedAt = zonedDayToIso(values.promised, PROMISE_HOUR, me.shop.timezone);
      const today = dayOf(new Date(), me.shop.timezone);
      if (!promisedAt || values.promised < today || values.promised > addDays(today, 366)) fields.promised = t.errDate;
    }

    if (Object.keys(fields).length) return { fields, values };

    // Reuse the customer if this phone number is already saved, otherwise create them.
    const found = await api<{ items: Array<{ id: string; phone: string }> }>(`/customers?q=${encodeURIComponent(phone)}&limit=10`);
    let customerId = found.items.find((c) => c.phone === phone)?.id;
    if (!customerId) {
      const created = await api<{ id: string }>('/customers', { method: 'POST', body: { name: str(form, 'name'), phone } });
      customerId = created.id;
    }

    const ticket = await api<{ number: number }>('/tickets', {
      method: 'POST',
      body: {
        customerId,
        device: { brand: str(form, 'brand'), model: str(form, 'model'), ...(imei ? { imei } : {}) },
        problem: str(form, 'problem'),
        ...(estimate !== null ? { estimateAmount: estimate } : {}),
        ...(promisedAt ? { promisedAt } : {}),
        ...(str(form, 'passcode') ? { passcode: str(form, 'passcode') } : {}),
        ...(/^[0-9a-f-]{36}$/i.test(str(form, 'assignee')) ? { assignedTo: str(form, 'assignee') } : {}),
      },
    });
    ticketNumber = ticket.number;
  } catch (err) {
    unstable_rethrow(err); // let redirects (expired session) through
    if (err instanceof ApiError) {
      if (err.status === 400 && err.body?.errors) {
        const mapped: Record<string, string> = {};
        for (const e of err.body.errors) mapped[e.path.split('.').pop() ?? e.path] = e.message;
        return { error: t.errGeneric, fields: mapped, values };
      }
    }
    return { error: t.errGeneric, values };
  }

  revalidatePath(`/${locale}/board`);
  redirect(`/${locale}/board?created=${ticketNumber}`);
}
