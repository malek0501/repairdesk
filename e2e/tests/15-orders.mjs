// Online orders end to end: the owner puts an article online (price, photo, two colours with their own stock), a customer orders it from the shop's page
// (cart, checkout, tracking page, in the shop's chosen style), the shop accepts (stock taken), ships and marks delivered.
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
await p.fill('#shopName', 'Boutique Commandes'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', `orders-${stamp}@example.com`); await p.fill('#password', 'correct-horse-battery');
await submitRegistration(p);

// 1. modules on (orders needs stock + public page), page address and style, delivery fee
await p.goto(`${BASE}/fr/settings`);
for (const m of ['stock', 'publicPage', 'orders']) await p.locator(`input[name=${m}]`).check();
await p.click('form:has(input[name=stock]) button[type=submit]');
await p.waitForSelector('form:has(input[name=stock]) [role=status]');
await p.goto(`${BASE}/fr/settings`);
const slug = `boutique-${stamp}`;
await p.fill('#pf-slug', slug);
await p.locator('label:has(input[name=template][value=lumiere])').click();
await p.click('form:has(#pf-slug) button[type=submit]');
await p.waitForSelector('form:has(#pf-slug) [role=status]');
await p.fill('#deliveryFee', '7');
await p.click('form:has(#deliveryFee) button[type=submit]');
await p.waitForSelector('form:has(#deliveryFee) [role=status]');
check(await p.locator('a[href="/fr/orders"]').count() > 0, 'Orders appears in the menu');
log('1. modules, page style and delivery fee OK');

// 2. stock: a part with a selling price, put online with a description and one photo
await p.goto(`${BASE}/fr/stock`);
await p.click('button:has-text("Ajouter une pièce")');
await p.fill('#new-name', 'Coque iPhone 15');
await p.fill('#new-costPrice', '8');
await p.fill('#new-sellPrice', '25');
await p.fill('#new-stock', '0');
await p.click('form:has(#new-name) button[type=submit]');
const row = p.locator('li:has-text("Coque iPhone 15")');
await row.waitFor();
// two colours, each with its own stock: Noir 2, Bleu 1
for (const [color, qty] of [['Noir', '2'], ['Bleu', '1']]) {
  // the first colour comes from the ⋯ menu; once the article has colours, the button is on the line
  const direct = row.locator('button:has-text("Ajouter une couleur"):not([role=menuitem])');
  if (await direct.count()) await direct.first().click();
  else { await row.locator('button[aria-label="Plus d’actions"]').first().click(); await row.locator('[role=menuitem]:has-text("Ajouter une couleur")').click(); }
  await row.locator(`form button[aria-label="${color}"]`).click();
  check((await row.locator('form input[name=label]').inputValue()) === color, `the swatch fills the colour name (${color})`);
  await row.locator('form input[name=stock]').fill(qty);
  await row.locator('form button[type=submit]').click();
  await row.locator(`li:has-text("${color}")`).waitFor();
}
check((await row.locator('p.font-display.text-2xl').innerText()).trim() === '3', 'the article shows the total of its colours');
check(await row.locator('text=2 couleur(s)').count() === 1, 'the article says it has 2 colours');
log('2a. two colours with their own stock OK');
await row.locator('button[aria-label="Plus d’actions"]').first().click();
await row.locator('[role=menuitem]:has-text("Vente en ligne")').click();
await row.locator('textarea').fill('Coque silicone, plusieurs couleurs.');
await row.locator('input[role=switch]').check();
await row.locator('[role=status]').waitFor();
await row.locator('input[type=file]').setInputFiles(await makeJpeg({ width: 900, height: 900 }));
await row.locator('img[src*="/photo?v="]').waitFor({ timeout: 20000 });
check(await row.locator('text=En ligne').count() > 0, 'the part is marked online');
log('2. part online with description and photo OK');

// 3. the customer: product on the page, cart, checkout, tracking page
const buyer = await (await browser.newContext({ locale: 'fr-FR' })).newPage();
watch(buyer);
await buyer.goto(`${BASE}/fr/s/${slug}`);
const product = buyer.locator('article:has-text("Coque iPhone 15"), li:has-text("Coque iPhone 15")').first();
await product.waitFor();
check(await buyer.locator('text=Coque silicone, plusieurs couleurs.').count() > 0, 'the description is shown');
const img = await product.locator('img').getAttribute('src');
check(img?.includes(`/fr/s/${slug}/p/`), 'the product photo is shown');
check((await buyer.request.get(`${BASE}${img}`)).status() === 200, 'the product photo is served');
const addBtn = product.locator('button:has-text("Choisissez une couleur")');
check(await addBtn.isDisabled(), 'the article cannot be added before a colour is chosen');
await product.locator('button[aria-label="Bleu"]').click();
await product.locator('text=Couleur : Bleu').waitFor();
await product.locator('button:has-text("Ajouter")').click();
await buyer.click('a:has-text("Commander · 1")');
await buyer.waitForURL(/\/commande$/);
await buyer.waitForSelector('text=Couleur : Bleu');
await buyer.fill('#co-name', 'Karim Trabelsi');
await buyer.fill('#co-phone', '20 333 444');
await buyer.selectOption('#co-region', 'Tunis');
await buyer.fill('#co-city', 'La Marsa');
await buyer.fill('#co-address', '12 rue de la Plage');
await buyer.screenshot({ path: `${OUT}/150-checkout.png`, fullPage: true });
await buyer.click('button[type=submit]:has-text("Confirmer la commande")');
await buyer.waitForURL(/\/fr\/o\/[^/?]+\?new=1/);
await buyer.waitForSelector('text=Commande n°');
check(/32[.,]000/.test(await buyer.locator('body').innerText()), 'total = 25 + 7 delivery');
check((await buyer.locator('body').innerText()).includes('Boutique Commandes'), 'the tracking page is in the shop frame');
check((await buyer.locator('body').innerText()).includes('Coque iPhone 15 — Bleu'), 'the tracking page names the colour');
const trackUrl = buyer.url().replace('?new=1', '');
await buyer.screenshot({ path: `${OUT}/151-tracking-new.png`, fullPage: true });
log('3. customer: colour chosen, cart, checkout, tracking page OK');

// 4. the shop: badge, list, accept (stock taken), ship with a carrier, delivered
await p.goto(`${BASE}/fr/board`);
check(await p.locator('a[href="/fr/orders"]:has-text("1")').count() > 0, 'new order badge in the menu');
await p.goto(`${BASE}/fr/orders`);
await p.click('a:has-text("Karim Trabelsi")');
await p.waitForURL(/\/fr\/orders\/[0-9a-f-]{36}$/);
const orderPath = new URL(p.url()).pathname;
await p.waitForSelector('text=12 rue de la Plage');
await p.waitForSelector('li:has-text("Coque iPhone 15") b:has-text("Bleu")');
await p.click('button:has-text("Accepter")');
await p.waitForSelector('button:has-text("Marquer expédiée")');
await p.click('button:has-text("Marquer expédiée")');
await p.fill('#ship-carrier', 'Fast Delivery');
await p.fill('#ship-tracking', 'FD123456');
await p.click('button:has-text("Confirmer l’expédition")');
await p.waitForSelector('button:has-text("Livrée")');
check(await p.locator('a[href^="https://wa.me/216"]').count() > 0, 'WhatsApp messages for the customer');
await p.screenshot({ path: `${OUT}/152-order-detail.png`, fullPage: true });
await buyer.goto(trackUrl);
await buyer.waitForSelector('text=Fast Delivery');
await p.click('button:has-text("Livrée")');
await p.waitForSelector('text=Merci');
await p.goto(`${BASE}/fr/stock`);
const art = p.locator('li:has-text("Coque iPhone 15")').first();
check((await art.locator('p.font-display.text-2xl').innerText()).trim() === '2', 'total stock decreased to 2');
check((await art.locator('li:has-text("Bleu") span.font-display').innerText()).trim() === '0', 'the blue one was taken');
check((await art.locator('li:has-text("Noir") span.font-display').innerText()).trim() === '2', 'the black ones are untouched');
log('4. accept -> ship (Fast Delivery) -> delivered, stock taken OK');

// 5. phone, Arabic: checkout, tracking, orders list and detail, nothing overflows
const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar-TN', storageState: await ctx.storageState() });
const m = await phone.newPage();
watch(m);
for (const [path, name] of [[`/ar/s/${slug}`, 'page-ar'], [new URL(trackUrl).pathname.replace('/fr/', '/ar/'), 'tracking-ar'], ['/ar/orders?tab=all', 'orders-ar'], [orderPath.replace('/fr/', '/ar/'), 'order-ar'], ['/ar/stock', 'stock-ar']]) {
  await m.goto(`${BASE}${path}`);
  await m.waitForTimeout(700);
  const wide = await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 ? '' :
    [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; })
      .slice(-4).map((e) => `${e.tagName}<${e.parentElement?.parentElement?.outerHTML.slice(0, 300)}> [${Math.round(e.getBoundingClientRect().left)},${Math.round(e.getBoundingClientRect().right)}] "${e.textContent.slice(0, 30)}"`).join(' | ') || 'unknown');
  check(!wide, `${name}: no horizontal overflow on a phone (${wide})`);
  await m.screenshot({ path: `${OUT}/153-phone-${name}.png`, fullPage: true });
}
log('5. phone layout in Arabic OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
