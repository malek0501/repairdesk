'use server';

import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { adminApi, clearAdminSession, setAdminSession } from '@/lib/admin';
import { ApiError, publicApi } from '@/lib/api';

export interface AdminState {
  ok?: boolean;
  error?: string;
  /** Shown once, right after an invitation is created. */
  code?: string;
  link?: string;
}

const msg = (err: unknown) => (err instanceof ApiError ? (typeof err.body?.message === 'string' ? err.body.message : `Error ${err.status}`) : 'Error');

export async function adminLoginAction(_p: AdminState, form: FormData): Promise<AdminState> {
  try {
    const r = await publicApi<{ accessToken: string; expiresIn: number }>('/admin/login', {
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
      code: String(form.get('code') ?? '').replace(/\s/g, ''),
    });
    await setAdminSession(r.accessToken, r.expiresIn);
  } catch (err) {
    unstable_rethrow(err);
    return { error: err instanceof ApiError && err.status === 429 ? 'Too many attempts. Wait a minute.' : 'Invalid credentials.' };
  }
  redirect('/fr/admin');
}

export async function adminLogoutAction() {
  await clearAdminSession();
  redirect('/fr/admin/login');
}

async function run(fn: () => Promise<unknown>): Promise<AdminState> {
  try {
    await fn();
  } catch (err) {
    unstable_rethrow(err);
    return { error: msg(err) };
  }
  revalidatePath('/fr/admin');
  return { ok: true };
}

export async function extendAction(shopId: string, _p: AdminState, form: FormData) {
  return run(() => adminApi(`/shops/${shopId}/extend`, { method: 'POST', body: { days: Number(form.get('days')), note: String(form.get('note') ?? '') } }));
}

const optInt = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : Number(s);
};

/** Change a shop's terms: trial end (days from today, only on trial) and the delay before read-only (empty = default). */
export async function termsAction(shopId: string, _p: AdminState, form: FormData) {
  const trialDays = optInt(form.get('trialDays'));
  const graceDays = optInt(form.get('graceDays'));
  if ((trialDays !== null && !Number.isInteger(trialDays)) || (graceDays !== null && !Number.isInteger(graceDays))) return { error: 'Nombre de jours invalide' };
  return run(() => adminApi(`/shops/${shopId}/terms`, { method: 'POST', body: { trialDays, graceDays, note: String(form.get('note') ?? '') } }));
}

export async function suspendAction(shopId: string, suspend: boolean, _p: AdminState, form: FormData) {
  return run(() => adminApi(`/shops/${shopId}/suspend`, { method: 'POST', body: { suspend, reason: String(form.get('reason') ?? '') } }));
}

export async function paymentAction(shopId: string, _p: AdminState, form: FormData): Promise<AdminState> {
  const amount = String(form.get('amount') ?? '').trim().replace(',', '.');
  const millimes = amount === '' ? undefined : Math.round(Number(amount) * 1000);
  if (millimes !== undefined && !Number.isFinite(millimes)) return { error: 'Invalid amount' };
  return run(() =>
    adminApi(`/shops/${shopId}/payments`, {
      method: 'POST',
      body: {
        plan: String(form.get('plan')),
        method: String(form.get('method')),
        reference: String(form.get('reference') ?? ''),
        ...(millimes !== undefined ? { amountMillimes: millimes } : {}),
      },
    }),
  );
}

export async function createInviteAction(_p: AdminState, form: FormData): Promise<AdminState> {
  try {
    const r = await adminApi<{ code: string; registerPath: string }>('/invites', {
      method: 'POST',
      body: { note: String(form.get('note') ?? ''), days: Number(form.get('days') || 14), trialDays: optInt(form.get('trialDays')), graceDays: optInt(form.get('graceDays')) },
    });
    revalidatePath('/fr/admin');
    return { ok: true, code: r.code, link: r.registerPath };
  } catch (err) {
    unstable_rethrow(err);
    return { error: msg(err) };
  }
}

export async function revokeInviteAction(id: string) {
  try {
    await adminApi(`/invites/${id}/revoke`, { method: 'POST' });
  } catch (err) {
    unstable_rethrow(err);
  }
  revalidatePath('/fr/admin');
}
