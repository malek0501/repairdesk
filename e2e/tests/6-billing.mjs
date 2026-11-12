// Subscriptions + operator console, driven like a real person: the operator invites a shop, records its payment,
// suspends and reactivates it; the shop sees its status, downloads the invoice, and is blocked (read-only) when suspended.
//
// Needs an operator account (create it with the CLI, see README):
//   E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... E2E_ADMIN_SECRET=<2FA secret>   npm test --prefix e2e -- billing
// Self-skips when those are not provided.
import { createHmac } from 'node:crypto';
import { chromium } from 'playwright';
import { BASE, OUT, submitRegistration } from '../lib.mjs';

const { E2E_ADMIN_EMAIL: adminEmail, E2E_ADMIN_PASSWORD: adminPassword, E2E_ADMIN_SECRET: adminSecret } = process.env;
if (!adminEmail || !adminPassword || !adminSecret) {
  console.log('skipped: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD / E2E_ADMIN_SECRET not set');
  process.exit(0);
}

// RFC 6238, same as an authenticator app.
function totp(secret) {
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
}

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const open = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fr-FR', ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/402|status of 4\d\d/.test(m.text()) && errors.push(`console ${m.text()}`));
  return { ctx, p };
};
const stamp = Date.now();
const shopName = `Atelier Facturation ${stamp}`;
const shopEmail = `billing-${stamp}@example.com`;

// 1. Operator login: wrong code refused, right code accepted
const op = await open();
await op.p.goto(`${BASE}/fr/admin`);
await op.p.waitForURL('**/fr/admin/login');
await op.p.fill('#a-email', adminEmail); await op.p.fill('#a-pw', adminPassword); await op.p.fill('#a-code', '000000');
await op.p.click('button[type=submit]');
await op.p.waitForSelector('[role=alert]:has-text("Invalid credentials")');
await op.p.fill('#a-email', adminEmail); await op.p.fill('#a-pw', adminPassword); await op.p.fill('#a-code', totp(adminSecret));
await op.p.click('button[type=submit]');
await op.p.waitForURL('**/fr/admin', { timeout: 15000 });
await op.p.waitForSelector('h1:has-text("Console opérateur")');
log('1. operator: wrong code refused, password + one-time code accepted OK');

// 2. Invitation from the console, shown once
await op.p.fill('#inv-note', `E2E ${stamp}`);
await op.p.fill('#inv-trial', '10');
await op.p.fill('#inv-grace', '0');
await op.p.click('button:has-text("Créer une invitation")');
const codeEl = op.p.locator('[role=status] .font-mono');
await codeEl.waitFor({ timeout: 10000 });
const code = (await codeEl.textContent()).trim();
check(/^[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(code), 'invitation code format');
log('2. operator creates an invitation (code shown once) OK');

// 3. The shop registers with it and starts on a free trial, without any warning banner
const shop = await open();
await shop.p.goto(`${BASE}/fr/register?invite=${encodeURIComponent(code)}`);
const inviteMode = (await shop.p.locator('#inviteCode').count()) > 0; // in open mode the code is not used
await shop.p.fill('#shopName', shopName); await shop.p.fill('#ownerName', 'Sami Ben Ali');
await shop.p.fill('#email', shopEmail); await shop.p.fill('#password', 'correct-horse-battery');
await submitRegistration(shop.p);
check((await shop.p.locator('main :is([role=alert],[role=status]):has-text("Renouveler")').count()) === 0, 'no banner at the start of the trial');
await shop.p.goto(`${BASE}/fr/billing`);
await shop.p.waitForSelector('text=Essai gratuit');
log('3. the shop registers with the invitation and is on a free trial OK');

// 4. The operator sees it and records a cash payment
await op.p.reload();
const row = op.p.locator('ul[aria-label="Liste des boutiques"] > li', { hasText: shopName }); // not the invitation list, which also names the shop
await row.waitFor({ timeout: 10000 });
check((await row.textContent()).includes('Essai'), 'operator sees the shop in trial');
// The list is searchable and scrolls: typing narrows it down, nonsense shows an empty state.
const search = op.p.locator('input[aria-label="Rechercher une boutique"]');
await search.fill('zzzz-aucun');
await op.p.waitForSelector('text=Aucun résultat');
await search.fill(shopName.toLowerCase());
await op.p.waitForSelector('text=1 sur');
check((await op.p.locator('ul[aria-label="Liste des boutiques"] > li').count()) === 1, 'search narrows the list to one shop');
await row.locator('summary').click();
// The owner's phone number (asked at registration) is there, with a WhatsApp button to reach them.
check((await row.textContent()).includes('+216 98 123 456'), 'operator sees the owner phone number');
check((await row.locator('a[href="https://wa.me/21698123456"]').count()) === 1, 'WhatsApp button to the owner');
if (inviteMode) check((await row.textContent()).includes('dès la fin'), 'the invitation terms (read-only right after the trial) were applied to the shop');
// Terms can be modified later: 7 days of full access after the end
await row.locator('input[name=graceDays]').fill('7');
await row.locator('button:text-is("Enregistrer")').click();
await row.locator('text=7 j après la fin').waitFor({ timeout: 10000 });
await row.locator('button:has-text("Enregistrer et créer la facture")').click();
await row.locator('[role=status]:has-text("Enregistré")').waitFor({ timeout: 10000 });
await op.p.screenshot({ path: `${OUT}/60-admin-console.png`, fullPage: true });
log('4. operator records a payment for the shop OK');

// 5. The shop is now paying, has an invoice, and the PDF opens
await shop.p.goto(`${BASE}/fr/billing`);
await shop.p.waitForSelector('text=Actif');
const link = shop.p.locator('a:has-text("PDF")').first();
await link.waitFor();
const href = await link.getAttribute('href');
const pdf = await shop.ctx.request.get(`${BASE}${href}`);
check(pdf.status() === 200 && (pdf.headers()['content-type'] ?? '').includes('application/pdf'), 'invoice PDF is served');
check((await pdf.body()).subarray(0, 4).toString() === '%PDF', 'invoice is a real PDF');
await shop.p.screenshot({ path: `${OUT}/61-billing-page.png`, fullPage: true });
log('5. the shop is active, sees the invoice, and the PDF downloads OK');

// 6. The operator suspends: the shop sees the banner and is blocked from changing data, but can still read
await row.locator('input[name=reason]').fill('e2e check');
await row.locator('button:has-text("Suspendre")').click();
await row.locator('summary:has-text("Suspendu")').waitFor({ timeout: 10000 });
await shop.p.goto(`${BASE}/fr/board`);
await shop.p.waitForSelector('[role=alert]:has-text("suspendu")');
await shop.p.goto(`${BASE}/fr/new`);
await shop.p.fill('#phone', '20 123 456'); await shop.p.fill('#name', 'Karim Trabelsi');
await shop.p.fill('#brand', 'Apple'); await shop.p.fill('#model', 'iPhone 13'); await shop.p.fill('#problem', 'Écran cassé');
await shop.p.click('button[type=submit]');
await shop.p.waitForURL('**/fr/billing?blocked=1', { timeout: 15000 });
await shop.p.waitForSelector('[role=alert]:has-text("lecture seule")');
await shop.p.screenshot({ path: `${OUT}/62-billing-blocked.png`, fullPage: true });
await shop.p.goto(`${BASE}/fr/customers`); // reading still works
await shop.p.waitForSelector('h1');
log('6. suspended: banner shown, changes redirect to the subscription page, reading still works OK');

// 7. Reactivated: working again
await row.locator('button:has-text("Réactiver")').click();
await row.locator('summary:has-text("Actif")').waitFor({ timeout: 10000 });
await shop.p.goto(`${BASE}/fr/new`);
await shop.p.fill('#phone', '20 123 456'); await shop.p.fill('#name', 'Karim Trabelsi');
await shop.p.fill('#brand', 'Apple'); await shop.p.fill('#model', 'iPhone 13'); await shop.p.fill('#problem', 'Écran cassé');
await shop.p.click('button[type=submit]');
await shop.p.waitForURL('**/fr/board?created=*', { timeout: 15000 });
log('7. reactivated: the shop can create repairs again OK');

// 8. A shop session never opens the console
const other = await open();
await other.p.goto(`${BASE}/fr/admin`);
await other.p.waitForURL('**/fr/admin/login');
log('8. the console is closed to everyone without an operator session OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
