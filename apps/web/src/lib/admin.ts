import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL, ApiError } from './api';
import { cookieBase } from './cookies';

export const ADMIN_COOKIE = 'rd_admin';
const LOGIN = '/fr/admin/login';

export async function setAdminSession(token: string, expiresIn: number) {
  (await cookies()).set(ADMIN_COOKIE, token, { ...cookieBase, path: '/', maxAge: expiresIn });
}
export async function clearAdminSession() {
  (await cookies()).delete(ADMIN_COOKIE);
}
export async function hasAdminSession() {
  return Boolean((await cookies()).get(ADMIN_COOKIE)?.value);
}

/** Calls the operator API with the operator's own token (a separate cookie from shop sessions). 401 sends back to the login. */
export async function adminApi<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) redirect(LOGIN);
  const xff = (await headers()).get('x-forwarded-for');
  const res = await fetch(API_URL + '/admin' + path, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(xff ? { 'X-Forwarded-For': xff } : {}),
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (res.status === 401) redirect(LOGIN);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export interface AdminShop {
  id: string;
  name: string;
  country: string;
  createdAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  planCode: string | null;
  suspendedReason: string | null;
  users: number;
  tickets30d: number;
  lastActivity: string | null;
  /** This shop's own delay before read-only; null = the server default. */
  graceDays: number | null;
  /** Owner phone, international format; null for shops created before it was asked. */
  phone: string | null;
  ownerEmailVerified: boolean;
  access: { state: 'trial' | 'active' | 'past_due' | 'read_only' | 'suspended'; readOnly: boolean; daysLeft: number; periodEnd: string };
}

export interface AdminOverview {
  kpis: Record<'shops' | 'trial' | 'active' | 'past_due' | 'read_only' | 'suspended' | 'new_7d' | 'trials_ending_7d', number> & {
    mrr_millimes: number;
    revenue_30d_millimes: number;
  };
  shops: AdminShop[];
  plans: Array<{ code: string; name: string; months: number; price_millimes: number }>;
  graceDays: number;
}

/** Product usage across all shops (aggregated counts, never customer data). */
export interface AdminMetrics {
  weeks: Array<{ week: string; shops: number; active_shops: number; tickets: number }>;
  activated: number;
  never_used: number;
  median_hours_to_first: number | null;
  tickets_30d: number;
  with_promised_30d: number;
  with_photos_30d: number;
  whatsapp_opened_30d: number;
  reminded_90d: number;
  collected_after_reminder_90d: number;
  cohort_3m: number;
  cohort_3m_active: number;
}

export interface AdminInvite {
  id: string;
  note: string;
  status: 'unused' | 'used' | 'expired';
  expiresAt: string;
  shop: string | null;
  createdAt: string;
  trialDays: number | null;
  graceDays: number | null;
}
export interface AdminAuditRow {
  id: string;
  admin: string | null;
  action: string;
  shop: string | null;
  meta: Record<string, unknown>;
  at: string;
}
