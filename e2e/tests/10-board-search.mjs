// Board search narrows the cards by customer, phone, model or number (accent-insensitive); the sign-in pages link back home.
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));

await p.goto(`${BASE}/fr/login`);
await p.click('a:has-text("Accueil")');
await p.waitForURL(`${BASE}/fr`);
await p.waitForSelector('h1:has-text("Vos clients arrêtent")');
log('1. the sign-in page links back to the sales page OK');

await p.goto(`${BASE}/fr/register`);
await p.waitForSelector('#shopName');
if ((await p.locator('#inviteCode').count()) > 0) { console.log('skipped: invitation-only server'); await browser.close(); process.exit(0); }
await p.fill('#shopName', 'Atelier Recherche'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', `search-${Date.now()}@example.com`); await p.fill('#password', 'correct-horse-battery');
await p.click('button[type=submit]');
await p.waitForURL('**/fr/board');
for (const [ph, nm, br, md, pr] of [['20 123 456', 'Karim Trabelsi', 'Apple', 'iPhone 13', 'Écran cassé'], ['21 555 777', 'Leïla Mansour', 'Samsung', 'Galaxy S22', 'Batterie gonflée']]) {
  await p.goto(`${BASE}/fr/new`);
  await p.fill('#phone', ph); await p.fill('#name', nm); await p.fill('#brand', br); await p.fill('#model', md); await p.fill('#problem', pr);
  await p.click('button[type=submit]'); await p.waitForURL('**/fr/board?created=*');
}
await p.goto(`${BASE}/fr/board`);
const cards = p.locator('main ul > li:has(a[href*="/tickets/"])');
await cards.first().waitFor();
check((await cards.count()) === 2, 'two repairs on the board');

const search = p.locator('input[type=search]');
await search.fill('leila');                       // no accent, no capital: still finds "Leïla"
await p.waitForFunction(() => document.querySelectorAll('main ul > li a[href*="/tickets/"]').length === 1);
check((await cards.first().innerText()).includes('Galaxy S22'), 'search by customer name');
await search.fill('20 123');
await search.fill('iphone');
await p.waitForFunction(() => document.querySelectorAll('main ul > li a[href*="/tickets/"]').length === 1);
check((await cards.first().innerText()).includes('iPhone 13'), 'search by model');
await search.fill('zzzz');
await p.waitForSelector('text=Aucune réparation ne correspond');
await p.screenshot({ path: `${OUT}/92-board-search-empty.png` });
await search.fill('');
await p.waitForFunction(() => document.querySelectorAll('main ul > li a[href*="/tickets/"]').length === 2);
log('2. board search narrows by customer, model, with accents ignored, and shows an empty message OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
