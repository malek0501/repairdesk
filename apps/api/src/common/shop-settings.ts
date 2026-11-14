import { ForbiddenException } from '@nestjs/common';
import { DEFAULT_MODULES, DEFAULT_REPAIR_SETTINGS, repairSettingsSchema, type ModuleName, type ModuleSettings, type RepairSettings } from '@repairdesk/shared';
import type { PoolClient } from 'pg';

/* Readers for the per-shop settings stored in shops.settings (jsonb), with defaults for anything missing or invalid. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Settings = any;

/** shops.settings.repairs: warranty, reminders, stuck delay, common issues, minimum margin. */
export function repairSettingsOf(settings: Settings): RepairSettings {
  const parsed = repairSettingsSchema.safeParse({ ...DEFAULT_REPAIR_SETTINGS, ...(settings?.repairs ?? {}) });
  return parsed.success ? parsed.data : DEFAULT_REPAIR_SETTINGS;
}

/** shops.settings.modules: which optional modules the owner switched on. */
export function modulesOf(settings: Settings): ModuleSettings {
  const m = settings?.modules ?? {};
  const out: ModuleSettings = { ...DEFAULT_MODULES };
  for (const k of Object.keys(out) as ModuleName[]) out[k] = m[k] === true;
  return out;
}

/** Inside a tenant transaction: refuses (403) when the shop has not switched this module on. */
export async function assertModule(c: PoolClient, shopId: string, name: ModuleName) {
  const { rows } = await c.query('SELECT settings FROM shops WHERE id = $1', [shopId]);
  if (!modulesOf(rows[0]?.settings)[name]) throw new ForbiddenException(`The ${name} module is off for this shop`);
}
