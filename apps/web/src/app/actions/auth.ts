'use server';

import { redirect } from 'next/navigation';
import { ApiError, publicApi } from '@/lib/api';
import { countryByCode } from '@/lib/countries';
import { getDict, isLocale, type Locale } from '@/lib/i18n';
import { setSession, type TokenPair } from '@/lib/session';

export interface AuthState {
  error?: string;
  /** Non-secret field values echoed back so a failed submit does not wipe the form. */
  values?: Record<string, string>;
}

function messageFor(err: unknown, locale: Locale): string {
  const t = getDict(locale).auth;
  if (err instanceof ApiError) {
    if (err.status === 401) return t.invalid;
    if (err.status === 403) return t.inviteInvalid;
    if (err.status === 409) return t.emailTaken;
    if (err.status === 429) return t.tooMany;
  }
  return t.generic;
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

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
  const country = countryByCode(str(form, 'country'));
  if (!country) return { error: getDict(locale).auth.generic };
  try {
    const tokens = await publicApi<TokenPair>('/auth/register', {
      shopName: str(form, 'shopName'),
      ownerName: str(form, 'ownerName'),
      email: str(form, 'email'),
      password: String(form.get('password') ?? ''),
      ...(str(form, 'inviteCode') ? { inviteCode: str(form, 'inviteCode') } : {}),
      country: country.code,
      currency: country.currency,
      timezone: country.timezone,
      locale,
    });
    await setSession(tokens);
  } catch (err) {
    return {
      error: messageFor(err, locale),
      values: { shopName: str(form, 'shopName'), ownerName: str(form, 'ownerName'), email: str(form, 'email'), country: str(form, 'country'), inviteCode: str(form, 'inviteCode') },
    };
  }
  redirect(`/${locale}/board`);
}
