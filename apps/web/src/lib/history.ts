export interface HistoryFilters {
  q: string;
  scope: 'all' | 'open' | 'closed';
  from: string;
  to: string;
}

export const HISTORY_PAGE_SIZE = 30;

const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** Builds the API query from the filters; empty values are left out. */
export function historyQuery(f: HistoryFilters, cursor?: string | null) {
  const p = new URLSearchParams({ limit: String(HISTORY_PAGE_SIZE) });
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.scope !== 'all') p.set('scope', f.scope);
  if (DAY.test(f.from)) p.set('from', f.from);
  if (DAY.test(f.to)) p.set('to', f.to);
  if (cursor) p.set('cursor', cursor);
  return p.toString();
}

/** Reads the filters back from the page's search params (anything unexpected falls back to "no filter"). */
export function filtersFrom(sp: Record<string, string | string[] | undefined>): HistoryFilters {
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');
  const scope = one('scope');
  return {
    q: one('q').slice(0, 100),
    scope: scope === 'open' || scope === 'closed' ? scope : 'all',
    from: DAY.test(one('from')) ? one('from') : '',
    to: DAY.test(one('to')) ? one('to') : '',
  };
}
