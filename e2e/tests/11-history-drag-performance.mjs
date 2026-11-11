// Drag-and-drop on the board, the searchable history (finished repairs included) and the team performance page.
// Needs the server in OPEN registration mode (it registers its own shop).
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));

await p.goto(`${BASE}/fr/register`);
await p.waitForSelector('#shopName');
if ((await p.locator('#inviteCode').count()) > 0) { console.log('skipped: the server is invitation-only'); await browser.close(); process.exit(0); }
await p.fill('#shopName', 'Atelier Glisser'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', `drag-${Date.now()}@example.com`); await p.fill('#password', 'correct-horse-battery');
await p.click('button[type=submit]');
await p.waitForURL('**/fr/board');
for (const [ph, nm, br, md, pr, es] of [['20 123 456', 'Karim Trabelsi', 'Apple', 'iPhone 13', 'Écran cassé', '70'], ['21 555 777', 'Leïla Mansour', 'Samsung', 'Galaxy S22', 'Batterie', '45'], ['22 333 444', 'Omar Jlassi', 'Xiaomi', 'Redmi Note 12', 'Ne charge plus', '30']]) {
  await p.goto(`${BASE}/fr/new`);
  await p.fill('#phone', ph); await p.fill('#name', nm); await p.fill('#brand', br); await p.fill('#model', md); await p.fill('#problem', pr); await p.fill('#estimate', es);
  await p.click('button[type=submit]'); await p.waitForURL('**/fr/board?created=*');
}
await p.goto(`${BASE}/fr/board`);
const col = (name) => p.locator(`section[aria-label="${name}"]`);
const card = (name, model) => col(name).locator('li', { hasText: model });
await card('Reçu', 'iPhone 13').waitFor();

// 1. drag a card to the next column
await card('Reçu', 'iPhone 13').dragTo(col('Diagnostiqué'));
await card('Diagnostiqué', 'iPhone 13').waitFor({ timeout: 10000 });
await card('Reçu', 'iPhone 13').waitFor({ state: 'detached', timeout: 5000 }); // it left its old column
log('1. dragging a card to the next column moves the repair OK');

// 2. a move the workflow does not allow is refused (Received -> Ready)
await card('Reçu', 'Galaxy S22').dragTo(col('Prêt'));
await p.waitForTimeout(700);
check((await card('Reçu', 'Galaxy S22').count()) === 1 && (await card('Prêt', 'Galaxy S22').count()) === 0, 'an invalid drop is ignored');
log('2. an impossible move (Received -> Ready) is not accepted OK');

// 3. the move was saved: a reload keeps it
await p.reload();
await card('Diagnostiqué', 'iPhone 13').waitFor();
await p.screenshot({ path: `${OUT}/93-board-dragged.png`, fullPage: true });
log('3. the move is saved on the server OK');

// 4. finish the repair with the card button: repairing -> ready -> picked up
for (const [from, to] of [['Diagnostiqué', 'En réparation'], ['En réparation', 'Prêt']]) {
  await card(from, 'iPhone 13').locator('button.btn').click();
  await card(to, 'iPhone 13').waitFor({ timeout: 10000 });
}
await card('Prêt', 'iPhone 13').locator('button.btn').click();
await p.waitForFunction(() => ![...document.querySelectorAll('section li')].some((li) => li.textContent.includes('iPhone 13')), null, { timeout: 10000 });
log('4. a repair finished with the button leaves the board OK');

// 5. history: the finished repair is still there, searchable by number / brand / date, with a scrolling list
await p.goto(`${BASE}/fr/history`);
const rows = p.locator('ul[aria-label="Historique"] > li:has(a[href*="/tickets/"])');
await rows.first().waitFor();
check((await rows.count()) === 3, 'history lists every repair, finished or not');
await p.getByRole('button', { name: 'Terminées ou annulées' }).click();
await p.waitForFunction(() => document.querySelectorAll('ul[aria-label="Historique"] > li a[href*="/tickets/"]').length === 1);
check((await rows.first().innerText()).includes('iPhone 13'), 'the finished repair is in the history');
await p.getByRole('button', { name: 'Toutes' }).click();
await p.waitForFunction(() => document.querySelectorAll('ul[aria-label="Historique"] > li a[href*="/tickets/"]').length === 3);

const search = p.locator('input[type=search]');
await search.fill('#2');
await p.waitForFunction(() => document.querySelectorAll('ul[aria-label="Historique"] > li a[href*="/tickets/"]').length === 1);
check((await rows.first().innerText()).includes('Galaxy S22'), 'search by repair number');
await search.fill('xiaomi');
await p.locator('ul[aria-label="Historique"]').getByText('Redmi').waitFor({ timeout: 10000 });
check((await rows.first().innerText()).includes('Redmi'), 'search by brand');
await p.screenshot({ path: `${OUT}/94-history.png`, fullPage: true });
await p.getByRole('button', { name: 'Effacer les filtres' }).click();
await p.waitForFunction(() => document.querySelectorAll('ul[aria-label="Historique"] > li a[href*="/tickets/"]').length === 3);
await p.goto(`${BASE}/fr/history?from=2099-01-01`);
await p.waitForSelector('text=Aucune réparation ne correspond');
const scrolls = await p.locator('ul[aria-label="Historique"]').evaluate((el) => getComputedStyle(el).overflowY);
check(scrolls === 'auto', 'the list scrolls on its own');
log('5. history: finished repairs kept, search by number/brand, date filter, own scrollbar OK');

// 6. a finished repair can be opened from the history
await p.goto(`${BASE}/fr/history?scope=closed`);
await rows.first().click();
await p.waitForURL('**/tickets/*');
await p.waitForSelector('h1:has-text("iPhone 13")');
log('6. a finished repair opens from the history OK');

// 7. team performance (owner)
await p.goto(`${BASE}/fr/performance`);
await p.waitForSelector('h1:has-text("Rendement de l’équipe")');
const main = await p.locator('main').innerText();
check(main.includes('Sami Ben Ali'), 'the owner appears in the performance list');
check(/Réparations terminées/.test(main), 'totals are shown');
await p.screenshot({ path: `${OUT}/95-performance.png`, fullPage: true });
await p.click('a:has-text("7 derniers jours")');
await p.waitForURL('**range=7');
log('7. team performance page shows who finished what, with period selection OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
