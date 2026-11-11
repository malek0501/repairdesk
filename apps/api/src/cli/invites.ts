import 'dotenv/config';
import { createHash, randomBytes } from 'crypto';
import { normalizeInviteCode } from '@repairdesk/shared';
import { Client } from 'pg';
import { v7 as uuidv7 } from 'uuid';

/**
 * Operator tool for invitation-only registration. Runs with the OWNER database connection
 * (MIGRATION_DATABASE_URL), never from the web app.
 *
 *   node dist/cli/invites.js create --note "Atelier Sami" [--days 14] [--trial-days 30] [--grace-days 0]
 *   node dist/cli/invites.js list
 *   node dist/cli/invites.js revoke <id-prefix>
 *
 * In Docker:  docker compose run --rm migrate node dist/cli/invites.js create --note "Atelier Sami"
 */

// Crockford base32 without I, L, O, U: no look-alikes when read out loud or copied by hand.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Uses the SAME normalisation as the API (shared), so a code can never hash differently on the two sides. */
export const hashCode = (raw: string) => createHash('sha256').update(normalizeInviteCode(raw)).digest('hex');

export function generateCode(): string {
  const bytes = randomBytes(15);
  const chars = Array.from(bytes, (b) => ALPHABET[b % 32]); // 15 chars x 5 bits = 75 bits of entropy
  return [chars.slice(0, 5), chars.slice(5, 10), chars.slice(10, 15)].map((g) => g.join('')).join('-');
}

export async function createInvite(client: Client, note: string, days: number, trialDays: number | null = null, graceDays: number | null = null) {
  const code = generateCode();
  const id = uuidv7();
  await client.query(`INSERT INTO shop_invites (id, code_hash, note, expires_at, trial_days, grace_days) VALUES ($1,$2,$3, now() + make_interval(days => $4), $5, $6)`, [id, hashCode(code), note, days, trialDays, graceDays]);
  return { id, code };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
  const arg = (name: string) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  };

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    if (cmd === 'create') {
      const days = Number(arg('days') ?? 14);
      if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('--days must be between 1 and 365');
      const trial = arg('trial-days') === undefined ? null : Number(arg('trial-days'));
      const grace = arg('grace-days') === undefined ? null : Number(arg('grace-days'));
      if (trial !== null && (!Number.isInteger(trial) || trial < 1 || trial > 365)) throw new Error('--trial-days must be between 1 and 365');
      if (grace !== null && (!Number.isInteger(grace) || grace < 0 || grace > 90)) throw new Error('--grace-days must be between 0 and 90');
      const { id, code } = await createInvite(client, arg('note') ?? '', days, trial, grace);
      console.log(`\nInvitation created (valid ${days} days, single use)\n  code: ${code}\n  id:   ${id.slice(0, 8)}\n`);
      console.log('This is the ONLY time the code is shown (only its hash is stored).');
      console.log(`Send the shop this link:  <your-site>/fr/register?invite=${code}\n`);
    } else if (cmd === 'list') {
      const { rows } = await client.query(`
        SELECT left(i.id::text, 8) AS id, i.note,
               CASE WHEN i.used_at IS NOT NULL THEN 'used' WHEN i.expires_at <= now() THEN 'expired' ELSE 'unused' END AS status,
               i.expires_at::date AS expires, s.name AS shop
        FROM shop_invites i LEFT JOIN shops s ON s.id = i.used_by_shop ORDER BY i.created_at DESC LIMIT 100`);
      console.table(rows);
    } else if (cmd === 'revoke') {
      const prefix = rest[0];
      if (!prefix || prefix.length < 6) throw new Error('usage: revoke <id-prefix (at least 6 characters)>');
      const r = await client.query(`UPDATE shop_invites SET expires_at = now() WHERE id::text LIKE $1 AND used_at IS NULL`, [`${prefix}%`]);
      console.log(r.rowCount ? `Revoked ${r.rowCount} invitation(s)` : 'Nothing revoked (unknown id, or already used)');
    } else {
      console.log('usage: invites.js create --note "..." [--days 14] | list | revoke <id-prefix>');
      process.exitCode = 2;
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
