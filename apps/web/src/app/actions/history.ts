'use server';

import { unstable_rethrow } from 'next/navigation';
import { api, type HistoryPage } from '@/lib/api';
import { historyQuery, type HistoryFilters } from '@/lib/history';

/** Next page of the history, called when the list is scrolled to its end. */
export async function loadHistoryPage(filters: HistoryFilters, cursor: string): Promise<HistoryPage | null> {
  if (!/^[0-9a-f-]{36}$/i.test(cursor)) return null;
  try {
    return await api<HistoryPage>(`/tickets?${historyQuery(filters, cursor)}`);
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}
