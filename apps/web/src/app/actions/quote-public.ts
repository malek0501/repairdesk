'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, publicApi } from '@/lib/api';
import { isLocale } from '@/lib/i18n';

export interface PublicQuoteState {
  result?: 'accepted' | 'declined' | 'invalid_code' | 'locked' | 'expired' | 'none' | 'error';
}

/** The customer answers from the tracking page. The 4-digit code is checked by the API (and rate limited there). */
export async function answerQuoteAction(locale: string, token: string, _prev: PublicQuoteState, form: FormData): Promise<PublicQuoteState> {
  if (!isLocale(locale) || !/^[A-Za-z0-9_-]{43}$/.test(token)) return { result: 'error' };
  const code = String(form.get('code') ?? '').replace(/\D/g, '');
  const accept = form.get('accept') === 'true';
  try {
    const r = await publicApi<{ result: NonNullable<PublicQuoteState['result']> }>(`/public/tickets/${token}/quote`, { code, accept });
    if (r.result === 'accepted' || r.result === 'declined') revalidatePath(`/${locale}/t/${token}`);
    return { result: r.result };
  } catch (err) {
    // 400 = the code is not 4 digits; 429 = too many tries from this address
    if (err instanceof ApiError && err.status === 400) return { result: 'invalid_code' };
    return { result: 'error' };
  }
}
