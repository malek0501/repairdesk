// New features end to end: "ready by" date and the board flags, optional modules switched on in Settings, stock page,
// parts on a repair (taken from stock), margin, work timer, usual price hint, public shop page, phone layout.
// Needs OPEN registration (it registers its own shop).
import { chromium } from 'playwright';
import { BASE, makeJpeg, OUT, submitRegistration } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
};
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR' });
const p = await ctx.newPage();
watch(p);

await p.goto(`${BASE}/fr/register`);
await p.waitForSelector('#shopName');
if ((await p.locator('#inviteCode').count()) > 0) { console.log('skipped: invitation-only server'); await browser.close(); process.exit(0); }
const stamp = Date.now();
await p.fill('#shopName', 'Atelier Modules'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', `modules-${stamp}@example.com`); await p.fill('#password', 'correct-horse-battery');
await submitRegistration(p);

// 1. new repair: common-issue button, "ready by" today -> the board flags it "for today"
await p.goto(`${BASE}/fr/new`);
await p.fill('#phone', '20 111 222'); await p.fill('#name', 'Karim Trabelsi');
await p.click('button:has-text("Apple")');
await p.fill('#model', 'iPhone 13');
await p.click('button:has-text("Écran cassé")');
check((await p.inputValue('#problem')) === 'Écran cassé', 'issue button fills the description');
await p.click('button:has-text("Aujourd")');
check(/^\d{4}-\d{2}-\d{2}$/.test(await p.inputValue('#promised')), 'today button fills the date');
await p.fill('#estimate', '120');
await p.click('button[type=submit]:has-text("Créer la réparation")');
await p.waitForURL(/board\?created=1/);
await p.waitForSelector('text=Pour aujourd’hui');
await p.waitForSelector('button:has-text("Pour aujourd’hui : 1")');
log('1. common issue + "ready by today" -> board flag and filter OK');

// 2. the owner switches modules on
await p.goto(`${BASE}/fr/settings`);
for (const m of ['stock', 'timer', 'publicPage']) await p.locator(`input[name=${m}]`).check();
await p.click('form:has(input[name=stock]) button[type=submit]');
await p.waitForSelector('form:has(input[name=stock]) [role=status]');
await p.goto(`${BASE}/fr/settings`);
check(await p.locator('input[name=stock]').isChecked(), 'stock module saved');
check(await p.locator('a[href="/fr/stock"]').count() > 0, 'Stock appears in the menu');
log('2. modules switched on, Stock in the menu OK');

// 3. stock page: add a part
await p.goto(`${BASE}/fr/stock`);
await p.click('button:has-text("Ajouter une pièce")');
await p.fill('#new-name', 'Écran iPhone 13');
await p.fill('#new-compatible', 'iPhone 13');
await p.fill('#new-costPrice', '70');
await p.fill('#new-stock', '2');
await p.click('form:has(#new-name) button[type=submit]');
await p.waitForSelector('li:has-text("Écran iPhone 13")');
await p.screenshot({ path: `${OUT}/140-stock-desktop.png`, fullPage: true });
log('3. stock: part added OK');

// 4. repair page: put the part on the repair (taken from stock), margin, timer, warranty, ready-by card
await p.goto(`${BASE}/fr/board`);
await p.click('a:has-text("Apple iPhone 13")');
await p.waitForURL(/\/fr\/tickets\//);
const ticketUrl = p.url();
await p.fill('input[placeholder^="Chercher une pièce"]', 'iphone 13');
await p.click('button:has-text("Écran iPhone 13")');
await p.waitForSelector('text=Prise du stock');
await p.waitForSelector('h2:has-text("Marge")');
await p.waitForSelector('text=42 %'); // price 120, part 70: margin 50 = 42 % of the price
log('4a. part taken from stock, margin shown OK');
await p.click('button:has-text("Démarrer le chrono")');
await p.waitForSelector('button:has-text("Arrêter")');
await p.click('button:has-text("Arrêter")');
await p.waitForSelector('button:has-text("Démarrer le chrono")');
check(await p.locator('text=30 jours, à partir de la remise').count() === 1, 'warranty card');
check(await p.locator('h2:has-text("Prêt pour le")').count() === 1, 'ready-by card');
await p.screenshot({ path: `${OUT}/141-ticket-modules-desktop.png`, fullPage: true });
log('4b. timer start/stop, warranty and ready-by cards OK');

// 5. stock went down by one
await p.goto(`${BASE}/fr/stock`);
check((await p.locator('li:has-text("Écran iPhone 13") p.font-display.text-2xl').innerText()).trim() === '1', 'stock decreased to 1');
log('5. stock decreased OK');

// 6. the repair is finished -> the usual price shows on the next repair of the same model
await p.goto(`${BASE}/fr/board`);
for (const label of ['Commencer le diagnostic', 'Commencer la réparation', 'Marquer prêt']) {
  await p.click(`button:has-text("${label}")`);
  await p.waitForTimeout(1200);
}
await p.goto(`${BASE}/fr/board`);
await p.waitForSelector('button:has-text("Remis au client")'); // now in "Ready"
await p.goto(`${BASE}/fr/new`);
await p.fill('#model', 'iPhone 13');
await p.click('button:has-text("Écran cassé")');
await p.waitForSelector('text=Habituellement', { timeout: 10000 });
log('6. usual price hint from the shop history OK');

// 7. public page: address, prices, then the public page itself
await p.goto(`${BASE}/fr/settings`);
const slug = `atelier-${stamp}`;
await p.fill('#pf-slug', slug);
await p.fill('#pf-hours', 'Lun-Sam 9h-19h');
await p.fill('#pf-prices', 'Écran iPhone 13 = 120');
await p.click('form:has(#pf-slug) button[type=submit]');
await p.waitForSelector('form:has(#pf-slug) [role=status]');
const pub = await (await browser.newContext({ locale: 'fr-FR' })).newPage();
watch(pub);
await pub.goto(`${BASE}/fr/s/${slug}`);
check((await pub.locator('h1').innerText()).includes('Atelier Modules'), 'public page shows the shop');
await pub.waitForSelector('text=Lun-Sam 9h-19h');
await pub.waitForSelector('li:has-text("Écran iPhone 13")');
const ld = await pub.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? 'null'));
check(ld?.['@type'] === 'LocalBusiness' && ld.name === 'Atelier Modules' && ld.makesOffer?.length === 1, 'search engines get the shop details');
await pub.waitForSelector('text=Garantie 30 jours');
await pub.screenshot({ path: `${OUT}/142-public-page.png`, fullPage: true });
log('7. public shop page OK');

// 7b. the owner picks another style and colour, sends ONE photo of his own for the top of the page, then deletes it
await p.goto(`${BASE}/fr/settings`);
await p.locator('label:has(input[name=template][value=vitrine])').click();
await p.locator('label:has(input[name=accent][value=rose])').click();
await p.locator('#site-img-hero').setInputFiles(await makeJpeg({ width: 1800, height: 1200 }));
await p.waitForSelector('input[name=heroImage][value=upload]', { state: 'attached', timeout: 20000 });
check(await p.locator('input[name=heroImage][value=upload]').isChecked(), 'my photo is chosen right after sending it');
check(await p.locator('label[for=site-img-hero]:has-text("Remplacer ma photo")').count() === 1, 'one photo per place: the button now replaces it');
await p.locator('label:has(input[name=template][value=vitrine])').click(); // the radio group was refreshed after the upload; keep the choice
await p.locator('label:has(input[name=accent][value=rose])').click();
await p.click('form:has(#pf-slug) button[type=submit]');
await p.waitForSelector('form:has(#pf-slug) [role=status]');
await pub.goto(`${BASE}/fr/s/${slug}`);
const heroSrc = await pub.locator('section img').first().getAttribute('src');
check(heroSrc?.includes(`/fr/s/${slug}/img/hero?v=`), `the page shows the shop's own photo (${heroSrc})`);
const photo = await pub.request.get(`${BASE}${heroSrc}`);
check(photo.status() === 200 && photo.headers()['content-type'] === 'image/jpeg', 'the photo is served');
check(await pub.locator('a:has-text("Écran iPhone 13")').count() === 1, 'vitrine: the price board links to a quote');
await pub.screenshot({ path: `${OUT}/144-public-vitrine.png`, fullPage: true });
await p.click('button:has-text("Supprimer ma photo")');
await p.waitForSelector('label[for=site-img-hero]:has-text("Ajouter ma photo")');
check(await p.locator('input[name=heroImage][value=upload]').count() === 0, 'deleted: back to our photos');
check((await pub.request.get(`${BASE}${heroSrc}`)).status() === 404, 'the deleted photo is gone');
log('7b. style + colour chosen, own photo sent, shown, replaced button, deleted OK');

// 8. phone: stock page and repair page, French and Arabic, nothing overflows
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-TN', storageState: await ctx.storageState() });
const m = await phone.newPage();
watch(m);
for (const [path, name] of [[`/ar/stock`, 'stock-ar'], [new URL(ticketUrl).pathname.replace('/fr/', '/ar/'), 'ticket-ar'], ['/fr/new', 'new-fr']]) {
  await m.goto(`${BASE}${path}`);
  await m.waitForTimeout(700);
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, `${name}: no horizontal overflow on a phone`);
  await m.screenshot({ path: `${OUT}/143-phone-${name}.png`, fullPage: true });
}
log('8. phone layout (stock, repair in Arabic, new repair) OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
