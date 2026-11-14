'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { isValidContactPhone } from '@repairdesk/shared';
import { api, ApiError } from '@/lib/api';
import { countryByCode, toInternational } from '@/lib/countries';
import { getDict, isLocale } from '@/lib/i18n';
import { setSession, type TokenPair } from '@/lib/session';

export interface SettingsState {
  ok?: boolean;
  error?: string;
  values?: Record<string, string>;
}

const CHANNEL_ORDERS: Record<string, Array<'whatsapp' | 'sms'>> = {
  wa_sms: ['whatsapp', 'sms'],
  sms_wa: ['sms', 'whatsapp'],
  wa: ['whatsapp'],
  sms: ['sms'],
};
const EVENTS = ['ticket_received', 'awaiting_approval', 'awaiting_parts', 'ready', 'pickup_reminder'];

export async function saveNotificationSettings(locale: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).settings.notif;
  const channels = CHANNEL_ORDERS[String(form.get('order') ?? '')];
  const dailyLimit = Number(form.get('dailyLimit'));
  if (!channels || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000) return { error: t.error };
  try {
    await api('/notifications/settings', { method: 'PUT', body: { enabled: form.get('enabled') === 'on', channels, dailyLimit } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

export async function saveTemplate(locale: string, event: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale) || !EVENTS.includes(event)) return {};
  const t = getDict(locale).settings.templates;
  const body = String(form.get('body') ?? '').trim();
  try {
    await api(`/notifications/templates/${event}`, { method: 'PUT', body: { body } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error, values: { body } };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true, values: { body } };
}

export async function resetTemplate(locale: string, event: string): Promise<{ ok: boolean }> {
  if (!isLocale(locale) || !EVENTS.includes(event)) return { ok: false };
  try {
    await api(`/notifications/templates/${event}`, { method: 'DELETE' });
  } catch (err) {
    unstable_rethrow(err);
    // 404 = already the default wording, which is the state the user wanted
    if (!(err instanceof ApiError && err.status === 404)) return { ok: false };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

export async function addStaffAction(locale: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).settings.team;
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const values = { name: get('name'), email: get('email'), role: get('role') };
  try {
    await api('/users', { method: 'POST', body: { ...values, password: String(form.get('password') ?? '') } });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ApiError && err.status === 409) return { error: t.emailTaken, values };
    return { error: t.error, values };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

export async function updateStaffAction(locale: string, id: string, change: { role?: string; status?: 'active' | 'disabled' }): Promise<{ ok: boolean }> {
  if (!isLocale(locale)) return { ok: false };
  try {
    await api(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: change });
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

export async function resetStaffPasswordAction(locale: string, id: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).settings.team;
  try {
    await api(`/users/${encodeURIComponent(id)}/password`, { method: 'POST', body: { password: String(form.get('password') ?? '') } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.pwError };
  }
  return { ok: true };
}

/** A signed-in user changes their own password; the API returns fresh tokens so THIS browser stays signed in. */
export async function changePasswordAction(locale: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).settings.team;
  try {
    const tokens = await api<TokenPair>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword: String(form.get('current') ?? ''), newPassword: String(form.get('next') ?? '') },
    });
    await setSession(tokens);
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ApiError && /incorrect/i.test(err.message)) return { error: t.pwWrong };
    return { error: t.pwError };
  }
  return { ok: true };
}

export async function saveAssignmentSettings(locale: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  try {
    await api('/tickets/assignment-settings', { method: 'PUT', body: { autoCreator: form.get('autoCreator') === 'on' } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).settings.assignment.error };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}

/** Owner: default warranty for new repairs and the pick-up reminder days (empty boxes = fewer or no reminders). */
export async function saveRepairSettings(locale: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).settings.repairs;
  const int = (k: string) => {
    const raw = String(form.get(k) ?? '').trim();
    return raw === '' ? null : /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
  };
  const warrantyDays = int('warrantyDays');
  if (warrantyDays === null || Number.isNaN(warrantyDays) || warrantyDays > 730) return { error: t.errWarranty };
  const reminderDays = [int('reminder0'), int('reminder1')].filter((d): d is number => d !== null);
  if (reminderDays.some((d) => Number.isNaN(d) || d < 1 || d > 90) || (reminderDays.length === 2 && reminderDays[1] <= reminderDays[0])) {
    return { error: t.errReminders };
  }
  try {
    await api('/tickets/repair-settings', { method: 'PUT', body: { warrantyDays, reminderDays } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: t.error };
  }
  revalidatePath(`/${locale}/settings`);
  revalidatePath(`/${locale}/board`);
  return { ok: true };
}

/** Owner: the phone number RepairDesk uses to reach the shop. */
export async function saveShopPhone(locale: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).auth;
  const raw = String(form.get('phone') ?? '').trim();
  try {
    const me = await api<{ shop: { country: string } }>('/auth/me');
    const phone = toInternational(raw, countryByCode(me.shop.country)?.dial ?? '216');
    if (!isValidContactPhone(phone)) return { error: t.errPhone, values: { phone: raw } };
    await api('/auth/shop-phone', { method: 'PUT', body: { phone } });
  } catch (err) {
    unstable_rethrow(err);
    return { error: err instanceof ApiError && err.status === 400 ? t.errPhone : t.generic, values: { phone: raw } };
  }
  revalidatePath(`/${locale}/settings`);
  return { ok: true };
}
