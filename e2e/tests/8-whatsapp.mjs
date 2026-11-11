// "Notify on WhatsApp": links that open the shop's OWN WhatsApp with the message already written.
// Needs the server in OPEN registration mode (it registers its own shop). No real WhatsApp is contacted.
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fr-FR' });
// Never reach the real wa.me during tests
await ctx.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>wa.me (stub)</h1>' }));
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));

await p.goto(`${BASE}/fr/register`);
await p.waitForSelector('#shopName');
if ((await p.locator('#inviteCode').count()) > 0) {
  console.log('skipped: the server is invitation-only (this suite registers its own shop)');
  await browser.close();
  process.exit(0);
}
await p.fill('#shopName', 'Atelier WhatsApp'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', `wa-${Date.now()}@example.com`); await p.fill('#password', 'correct-horse-battery');
await p.click('button[type=submit]');
await p.waitForURL('**/fr/board');
await p.goto(`${BASE}/fr/new`);
await p.fill('#phone', '20 123 456'); await p.fill('#name', 'Karim Trabelsi');
await p.fill('#brand', 'Apple'); await p.fill('#model', 'iPhone 13'); await p.fill('#problem', 'Écran cassé');
await p.fill('#estimate', '70');
await p.click('button[type=submit]');
await p.waitForURL('**/fr/board?created=*');
await p.click('a:has-text("Apple iPhone 13")');
await p.waitForSelector('h2:has-text("Prévenir sur WhatsApp")');
log('1. the repair page offers "Prévenir sur WhatsApp" OK');

const links = p.locator('a:has-text("Ouvrir WhatsApp")');
check((await links.count()) === 4, 'four messages');
const href = await links.first().getAttribute('href');
const url = new URL(href);
check(url.origin === 'https://wa.me' && url.pathname === '/21620123456', 'link goes to the customer number');
const text = url.searchParams.get('text');
check(text.includes('Karim Trabelsi') && text.includes('iPhone 13') && text.includes('/t/'), 'message is written for this customer with the tracking link');
check((await p.locator('main').innerText()).includes('Conseillé maintenant'), 'the message that fits the status is suggested');
await p.screenshot({ path: `${OUT}/80-whatsapp-panel.png`, fullPage: true });
log('2. each message is a wa.me link to the customer, already written, with the tracking link OK');

const [popup] = await Promise.all([p.waitForEvent('popup'), links.first().click()]);
check(popup.url().startsWith('https://wa.me/21620123456'), 'WhatsApp opens in a new tab');
await popup.close();
await p.reload();
await p.waitForSelector('text=Message ouvert : Réparation reçue', { timeout: 15000 });
log('3. opening WhatsApp is recorded in the repair history OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
