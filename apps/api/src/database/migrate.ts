import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Client } from 'pg';

const IDENT_RE = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Applies SQL migrations using the OWNER connection, and ensures the restricted app role
 * (taken from DATABASE_URL) exists. `{{APP_ROLE}}` in SQL files is replaced by that role name.
 */
export async function migrate(ownerUrl: string, appUrl: string): Promise<string[]> {
  const app = new URL(appUrl);
  const role = decodeURIComponent(app.username);
  const password = decodeURIComponent(app.password);
  if (!IDENT_RE.test(role)) throw new Error(`Unsafe app role name: ${role}`);

  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const applied: string[] = [];
  try {
    // Serialize concurrent runners.
    await client.query('SELECT pg_advisory_lock(727274)');

    const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    const pw = client.escapeLiteral(password);
    if (exists.rowCount === 0) {
      await client.query(`CREATE ROLE ${role} LOGIN PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS`);
    } else {
      await client.query(`ALTER ROLE ${role} PASSWORD ${pw} NOSUPERUSER NOBYPASSRLS`);
    }

    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));

    const dir = join(__dirname, '..', '..', 'migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = readFileSync(join(dir, file), 'utf8').replace(/\{\{APP_ROLE\}\}/g, role);
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
    await client.query('SELECT pg_advisory_unlock(727274)');
  } finally {
    await client.end();
  }
  return applied;
}
