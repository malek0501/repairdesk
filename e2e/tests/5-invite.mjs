// Invitation-only registration. Self-skips when the server is in open mode.
// In invitation mode it needs a fresh code:  E2E_INVITE_CODE=XXXXX-XXXXX-XXXXX  (created with the invites CLI).
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };

const browser = await chromium.launch();
const open = async (url, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
  await p.goto(url);
  return p;
};
const fill = async (p, email, extra = {}) => {
  await p.fill('#shopName', 'Atelier Pilote'); await p.fill('#ownerName', 'Sami Ben Ali');
  await p.fill('#email', email); await p.fill('#password', 'correct-horse-battery');
  for (const [k, v] of Object.entries(extra)) await p.fill(k, v);
};

const probe = await open(`${BASE}/fr/register`);
await probe.waitForSelector('#shopName');
if ((await probe.locator('#inviteCode').count()) === 0) {
  log('skipped: the server is in OPEN registration mode (no invitation field)');
  await browser.close();
  process.exit(0);
}
const code = process.env.E2E_INVITE_CODE;
if (!code) throw new Error('E2E_INVITE_CODE is required when the server is invitation-only');
await probe.context().close();
const stamp = Date.now();

// 1. wrong code: clear message, and what was typed is kept
let p = await open(`${BASE}/fr/register`);
await fill(p, `wrong-${stamp}@example.com`, { '#inviteCode': 'AAAAA-AAAAA-AAAAA' });
await p.click('button[type=submit]');
await p.waitForSelector('[role=alert]:has-text("invalide, expiré ou déjà utilisé")');
check((await p.inputValue('#shopName')) === 'Atelier Pilote', 'form is kept after a wrong code');
check((await p.inputValue('#inviteCode')) === 'AAAAA-AAAAA-AAAAA', 'the typed code is kept');
log('1. wrong invitation code is refused with a clear message, form kept OK');
await p.context().close();

// 2. the invitation LINK pre-fills the code, and the registration works
const email = `invited-${stamp}@example.com`;
p = await open(`${BASE}/fr/register?invite=${encodeURIComponent(code)}`);
check((await p.inputValue('#inviteCode')).replace(/[\s-]/g, '').toUpperCase() === code.replace(/-/g, '').toUpperCase(), 'invitation link pre-fills the code');
await p.waitForTimeout(600);
await p.screenshot({ path: `${OUT}/50-register-invite.png` });
await fill(p, email);
await p.click('button[type=submit]');
await p.waitForURL('**/fr/board', { timeout: 15000 });
log('2. the invitation link pre-fills the code and registration succeeds OK');
await p.context().close();

// 3. the same code cannot be used twice
p = await open(`${BASE}/fr/register?invite=${encodeURIComponent(code)}`);
await fill(p, `reuse-${stamp}@example.com`);
await p.click('button[type=submit]');
await p.waitForSelector('[role=alert]:has-text("invalide, expiré ou déjà utilisé")');
log('3. a used invitation cannot be reused OK');
await p.context().close();

// 4. the field is shown in Arabic too, with the Arabic message
p = await open(`${BASE}/ar/register`, { locale: 'ar' });
await p.waitForSelector('#inviteCode');
check((await p.getAttribute('html', 'dir')) === 'rtl', 'rtl');
log('4. invitation field available in Arabic (RTL) OK');
await p.context().close();

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
