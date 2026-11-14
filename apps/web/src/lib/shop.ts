import { unstable_rethrow } from 'next/navigation';
import { api, DEFAULT_REPAIRS, NO_MODULES, type Modules, type RepairSettings } from './api';

/*
 * Server-side readers for the shop's settings. A failure (older API, network hiccup) falls back to "everything off"
 * so the page still renders; an expired session still redirects to the login page.
 */

export async function getRepairSettings(): Promise<RepairSettings> {
  try {
    return { ...DEFAULT_REPAIRS, ...(await api<Partial<RepairSettings>>('/tickets/repair-settings')) };
  } catch (err) {
    unstable_rethrow(err);
    return DEFAULT_REPAIRS;
  }
}

export async function getModules(): Promise<Modules> {
  try {
    return { ...NO_MODULES, ...(await api<Partial<Modules>>('/tickets/modules')) };
  } catch (err) {
    unstable_rethrow(err);
    return NO_MODULES;
  }
}
