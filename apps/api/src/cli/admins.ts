import 'dotenv/config';
import { CryptoService } from '../common/crypto.service';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { Client } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { newTotpSecret, otpauthUri } from '../admin/totp';

/**
 * Operator accounts for the admin console (/admin). Runs with the OWNER database connection, never from the web app.
 *
 *   node dist/cli/admins.js create --email you@example.com --name "Your Name"
 *   node dist/cli/admins.js reset  --email you@example.com     (new password + new authenticator secret)
 *   node dist/cli/admins.js disable --email you@example.com
 *   node dist/cli/admins.js list
 *
 * Login needs the password AND a 6-digit code from an authenticator app, so both are produced here and shown ONCE.
 */
const arg = (rest: string[], name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

async function credentials() {
  const password = randomBytes(18).toString('base64url'); // 144 bits
  const secret = newTotpSecret();
  const crypto = new CryptoService({ env: { DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY! } } as never);
  return { password, secret, hash: await argon2.hash(password, { type: argon2.argon2id }), encrypted: crypto.encrypt(secret) };
}

function show(email: string, c: { password: string; secret: string }) {
  console.log(`\n  email:     ${email}\n  password:  ${c.password}\n  2FA secret: ${c.secret}\n  2FA link:   ${otpauthUri(c.secret, email)}`);
  console.log('\nAdd the secret (or the link, as a QR code) to an authenticator app NOW. This is the ONLY time they are shown.');
  console.log('Sign in at <your-site>/admin\n');
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
  if (!process.env.DATA_ENCRYPTION_KEY) throw new Error('DATA_ENCRYPTION_KEY is required (it encrypts the 2FA secrets)');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const email = arg(rest, 'email')?.trim().toLowerCase();
    if (cmd === 'create') {
      const name = arg(rest, 'name') ?? 'Operator';
      if (!email) throw new Error('--email is required');
      const c = await credentials();
      await client.query(`INSERT INTO platform_admins (id, email, name, password_hash, totp_secret) VALUES ($1,$2,$3,$4,$5)`, [uuidv7(), email, name, c.hash, c.encrypted]);
      console.log('Operator account created.');
      show(email, c);
    } else if (cmd === 'reset') {
      if (!email) throw new Error('--email is required');
      const c = await credentials();
      const r = await client.query(`UPDATE platform_admins SET password_hash = $2, totp_secret = $3, totp_last_step = 0, status = 'active' WHERE lower(email) = $1`, [email, c.hash, c.encrypted]);
      if (!r.rowCount) throw new Error('No such operator');
      console.log('Credentials replaced.');
      show(email, c);
    } else if (cmd === 'disable') {
      if (!email) throw new Error('--email is required');
      const r = await client.query(`UPDATE platform_admins SET status = 'disabled' WHERE lower(email) = $1`, [email]);
      console.log(r.rowCount ? 'Disabled (effective immediately).' : 'No such operator');
    } else if (cmd === 'list') {
      console.table((await client.query('SELECT email, name, status, created_at::date AS since FROM platform_admins ORDER BY created_at')).rows);
    } else {
      console.log('usage: admins.js create --email <e> --name <n> | reset --email <e> | disable --email <e> | list');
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
