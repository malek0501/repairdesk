'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { api, ApiError, type TimerInfo } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';

// ---------- work timer ----------

export async function timerAction(locale: string, ticketId: string, what: 'start' | 'stop'): Promise<{ info?: TimerInfo; error?: string }> {
  if (!isLocale(locale)) return {};
  try {
    const info = await api<TimerInfo>(`/tickets/${encodeURIComponent(ticketId)}/timer/${what}`, { method: 'POST' });
    revalidatePath(`/${locale}/tickets/${ticketId}`);
    return { info };
  } catch (err) {
    unstable_rethrow(err);
    return { error: getDict(locale).timer.error };
  }
}

// ---------- AI assistant ----------

export type AiResult = { text?: string; error?: string };

async function callAi(locale: string, path: string, body?: unknown): Promise<AiResult> {
  if (!isLocale(locale)) return {};
  const t = getDict(locale).ai;
  try {
    const r = await api<{ status: 'ok' | 'refused'; text: string }>(path, { method: 'POST', ...(body ? { body } : {}) });
    return r.status === 'refused' || !r.text ? { error: t.refused } : { text: r.text };
  } catch (err) {
    unstable_rethrow(err);
    return { error: err instanceof ApiError && err.status === 429 ? t.limit : t.error };
  }
}

export async function aiDiagnoseAction(locale: string, ticketId: string): Promise<AiResult> {
  return callAi(locale, `/ai/tickets/${encodeURIComponent(ticketId)}/diagnose`);
}

export async function aiReplyAction(locale: string, ticketId: string, message: string): Promise<AiResult> {
  const m = message.trim().slice(0, 1000);
  if (!m) return {};
  return callAi(locale, `/ai/tickets/${encodeURIComponent(ticketId)}/reply`, { message: m });
}
