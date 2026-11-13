import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

/** Where the app under test is reachable. Locally: the dev servers. In CI: the Docker stack behind Caddy. */
export const BASE = (process.env.E2E_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** Screenshots land here (uploaded as a CI artifact). */
export const OUT = resolve(process.env.E2E_OUT ?? join(import.meta.dirname, 'out'));
mkdirSync(OUT, { recursive: true });

/** A real JPEG with metadata, generated on the fly so no binary fixtures live in the repo. */
export async function makeJpeg({ width = 1200, height = 900 } = {}) {
  const file = join(tmpdir(), `repairdesk-e2e-${process.pid}-${width}x${height}.jpg`);
  writeFileSync(
    file,
    await sharp({ create: { width, height, channels: 3, background: '#336699' } })
      .withMetadata({ exif: { IFD0: { Copyright: 'e2e' } } })
      .jpeg()
      .toBuffer(),
  );
  return file;
}

/** The fake mailbox (Mailpit) that receives the app's emails during the tests. */
export const MAILPIT = (process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025').replace(/\/$/, '');

/** Waits for the newest email to `email` whose subject carries a 6-digit code, and returns the code. */
export async function mailCode(email, { after = 0, subject = /\b(\d{6})\b/ } = {}) {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).catch(() => null);
    if (res?.ok) {
      const { messages = [] } = await res.json();
      for (const m of messages) {
        const at = Date.parse(m.Created);
        const code = m.Subject?.match(subject)?.[1];
        if (code && at >= after) return code;
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no code emailed to ${email} (is Mailpit running at ${MAILPIT}?)`);
}

/**
 * Submits a filled registration form like a new owner: adds a phone number if none was typed, then types the code
 * emailed to them on the "confirm your email" screen, and lands on the board.
 */
export async function submitRegistration(page, { timeout = 20000 } = {}) {
  if (!(await page.inputValue('#ownerPhone'))) await page.fill('#ownerPhone', '98 123 456');
  const email = (await page.inputValue('#email')).toLowerCase();
  const started = Date.now() - 2000;
  await page.click('button[type=submit]');
  await page.waitForURL(/\/verify-email$/, { timeout });
  const code = await mailCode(email, { after: started });
  await page.fill('#code', code);
  await page.click('button[type=submit]:has-text("Confirm"), button[type=submit]:has-text("تأكيد")');
  await page.waitForURL(/\/board$/, { timeout });
  return { email, code };
}
