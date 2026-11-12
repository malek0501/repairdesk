'use server';

import { isValidContactPhone } from '@repairdesk/shared';
import { redirect } from 'next/navigation';
import { api, ApiError, publicApi } from '@/lib/api';
import { countryByCode, toInternational } from '@/lib/countries';
import { fill, getDict, isLocale, type Locale } from '@/lib/i18n';
import { setSession, type TokenPair } from '@/lib/session';

export interface AuthState {
  error?: string;
  /** Short confirmation shown in place of an error (e.g. "a new code was sent"). */
  notice?: string;
  /** Non-secret field values echoed back so a failed submit does not wipe the form. */
  values?: Record<string, string>;
  /** Field-level messages. */
  fields?: Record<string, string>;
}

function messageFor(err: unknown, locale: Locale): string {
  const t = getDict(locale).auth;
  if (err instanceof ApiError) {
    const code = err.body?.code;
    if (code === 'code_invalid') return t.codeInvalid;
    if (code === 'code_expired') return t.codeExpired;
    if (code === 'code_attempts') return t.codeAttempts;
    if (code === 'code_rate_limited') return fill(t.codeWait, { s: err.body?.retryAfterSeconds ?? 60 });
    if (err.status === 400 && err.body?.errors?.some((e) => e.path === 'ownerPhone')) return t.errPhone;
    if (err.status === 401) return t.invalid;
    if (err.status === 403) return t.inviteInvalid;
    if (err.status === 409) return t.emailTaken;
    if (err.status === 429) return t.tooMany;
  }
  return t.generic;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const digits = (f: FormData, k: string) => str(f, k).replace(/\D/g, '');

export async function loginAction(locale: string, _prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  try {
    const tokens = await publicApi<TokenPair>('/auth/login', { email: str(form, 'email'), password: String(form.get('password') ?? '') });
    await setSession(tokens);
  } catch (err) {
    return { error: messageFor(err, locale), values: { email: str(form, 'email') } };
  }
  redirect(`/${locale}/board`);
}

export async function registerAction(locale: string, _prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  const t = getDict(locale).auth;
  const country = countryByCode(str(form, 'country'));
  if (!country) return { error: t.generic };
  const values = { shopName: str(form, 'shopName'), ownerName: str(form, 'ownerName'), ownerPhone: str(form, 'ownerPhone'), email: str(form, 'email'), country: str(form, 'country'), inviteCode: str(form, 'inviteCode') };
  // "98 123 456" typed in Tunisia becomes +21698123456; a number starting with + or 00 keeps its own country code.
  const ownerPhone = toInternational(values.ownerPhone, country.dial);
  if (!isValidContactPhone(ownerPhone)) return { fields: { ownerPhone: t.errPhone }, values };
  try {
    const tokens = await publicApi<TokenPair>('/auth/register', {
      shopName: values.shopName,
      ownerName: values.ownerName,
      ownerPhone,
      email: values.email,
      password: String(form.get('password') ?? ''),
      ...(values.inviteCode ? { inviteCode: values.inviteCode } : {}),
      country: country.code,
      currency: country.currency,
      timezone: country.timezone,
      locale,
    });
    await setSession(tokens);
  } catch (err) {
    return { error: messageFor(err, locale), values };
  }
  // The app opens once the owner has typed the code we just emailed.
  redirect(`/${locale}/verify-email`);
}

export async function verifyEmailAction(locale: string, _prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  const code = digits(form, 'code');
  if (code.length !== 6) return { error: getDict(locale).auth.codeInvalid };
  try {
    await setSession(await api<TokenPair>('/auth/verify-email', { method: 'POST', body: { code } }));
  } catch (err) {
    return { error: messageFor(err, locale) };
  }
  redirect(`/${locale}/board`);
}

export async function resendVerificationAction(locale: string, _prev: AuthState, _form: FormData): Promise<AuthState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  try {
    await api('/auth/verify-email/resend', { method: 'POST', body: {} });
    return { notice: getDict(locale).auth.resent };
  } catch (err) {
    return { error: messageFor(err, locale) };
  }
}

export async function forgotPasswordAction(locale: string, _prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  const email = str(form, 'email');
  try {
    await publicApi('/auth/forgot-password', { email, locale });
  } catch (err) {
    return { error: messageFor(err, locale), values: { email } };
  }
  redirect(`/${locale}/reset-password?email=${encodeURIComponent(email)}`);
}

export async function resetPasswordAction(locale: string, _prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isLocale(locale)) return { error: 'Invalid locale' };
  const t = getDict(locale).auth;
  const email = str(form, 'email');
  const password = String(form.get('password') ?? '');
  if (password !== String(form.get('confirm') ?? '')) return { fields: { confirm: t.mismatch }, values: { email } };
  try {
    await publicApi('/auth/reset-password', { email, code: digits(form, 'code'), password, locale });
  } catch (err) {
    return { error: messageFor(err, locale), values: { email } };
  }
  redirect(`/${locale}/login?reset=1`);
}
