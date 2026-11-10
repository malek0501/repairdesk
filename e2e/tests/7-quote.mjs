// Quote approval, end to end like real people: the shop proposes a new price, the customer opens the link from their
// message on their own phone, confirms with the last 4 digits of their number and accepts or declines; the shop sees it.
// Needs the server in OPEN registration mode (it registers its own shop).
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const open = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fr-FR', ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
  return { ctx, p };
};

const probe = await open();
await probe.p.goto(`${BASE}/fr/register`);
await probe.p.waitForSelector('#shopName');
if ((await probe.p.locator('#inviteCode').count()) > 0) {
  console.log('skipped: the server is invitation-only (this suite registers its own shop)');
  await browser.close();
  process.exit(0);
}
await probe.ctx.close();

const stamp = Date.now();
const shop = await open();
const s = shop.p;

// Shop: register, create a repair estimated at 70 TND, diagnose it
await s.goto(`${BASE}/fr/register`);
await s.fill('#shopName', 'Atelier Devis'); await s.fill('#ownerName', 'Sami Ben Ali');
await s.fill('#email', `quote-${stamp}@example.com`); await s.fill('#password', 'correct-horse-battery');
await s.click('button[type=submit]');
await s.waitForURL('**/fr/board');
await s.goto(`${BASE}/fr/new`);
await s.fill('#phone', '20 123 456'); await s.fill('#name', 'Karim Trabelsi');
await s.fill('#brand', 'Apple'); await s.fill('#model', 'iPhone 13'); await s.fill('#problem', 'Écran cassé');
await s.fill('#estimate', '70');
await s.click('button[type=submit]');
await s.waitForURL('**/fr/board?created=*');
await s.click('a:has-text("Apple iPhone 13")');
await s.waitForSelector('h1:has-text("Apple iPhone 13")');
await s.click('main button.btn-primary:has-text("Diagnostiqué")');
await s.waitForSelector('#quote-amount', { timeout: 15000 });
log('1. shop: repair created (70 TND) and diagnosed OK');

// Shop proposes 100 TND with a reason
await s.fill('#quote-amount', '100');
await s.fill('#quote-reason', 'La batterie est aussi endommagée');
await s.click('button:has-text("Envoyer au client")');
await s.waitForSelector('text=Envoyé au client.', { timeout: 15000 });
await s.reload();
await s.waitForSelector('text=En attente du client');
const link = (await s.locator('main').innerText()).match(/\/t\/[A-Za-z0-9_-]{43}/)?.[0];
check(link, 'the message sent to the customer contains the tracking link');
log('2. shop proposes 100 TND with a reason; the customer message contains the link OK');

// Customer (another browser, no login): sees the price, wrong code refused, right code accepts
const cust = await open({ viewport: { width: 390, height: 800 } });
const c = cust.p;
await c.goto(`${BASE}/fr${link}`);
await c.waitForSelector('text=Le prix a changé');
check((await c.locator('main').innerText()).includes('La batterie est aussi endommagée'), 'customer reads the reason');
await c.screenshot({ path: `${OUT}/70-quote-customer.png`, fullPage: true });
await c.fill('#quote-code', '0000');
await c.click('button:has-text("Accepter ce prix")');
await c.waitForSelector('[role=alert]:has-text("ne correspondent pas")');
await c.fill('#quote-code', '3456');
await c.click('button:has-text("Accepter ce prix")');
await c.waitForSelector('text=Vous avez accepté le prix de', { timeout: 15000 });
log('3. customer: wrong digits refused, right digits accept the new price OK');

// Shop sees the answer: back to repairing at the new price
await s.reload();
await s.waitForSelector('text=Accepté');
await s.waitForSelector('text=100,000');
await s.screenshot({ path: `${OUT}/71-quote-shop-accepted.png`, fullPage: true });
log('4. shop sees "Accepté", price updated and repair back in progress OK');

// A second change; the customer declines; the board shows the badge
await s.fill('#quote-amount', '120');
await s.fill('#quote-reason', 'Pièce plus chère');
await s.click('button:has-text("Envoyer au client")');
await s.waitForSelector('text=Envoyé au client.', { timeout: 15000 });
await c.reload();
await c.waitForSelector('text=Le prix a changé');
await c.fill('#quote-code', '3456');
await c.click('button:has-text("Refuser")');
await c.waitForSelector('text=Vous avez refusé le prix de', { timeout: 15000 });
await s.goto(`${BASE}/fr/board`);
await s.waitForSelector('text=Devis refusé');
await s.screenshot({ path: `${OUT}/72-quote-board-declined.png` });
log('5. customer declines; the board shows "Devis refusé" OK');

// A third time the customer answers by phone: staff records it
await s.click('a:has-text("Apple iPhone 13")');
await s.waitForSelector('#quote-amount');
await s.fill('#quote-amount', '110');
await s.click('button:has-text("Envoyer au client")');
await s.waitForSelector('text=Envoyé au client.', { timeout: 15000 });
await s.fill('input[name=note]', 'A dit oui au téléphone');
await s.click('button:has-text("Il a accepté")');
await s.waitForSelector('text=A dit oui au téléphone', { timeout: 15000 });
await s.waitForSelector('text=enregistré par Sami Ben Ali');
log('6. answer given by phone is recorded by the shop (who, when, note) OK');

// Old link no longer accepts anything
await c.reload();
check((await c.locator('#quote-code').count()) === 0, 'no open proposal left on the customer page');
log('7. the customer link has nothing left to answer OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
