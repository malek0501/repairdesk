import { chromium } from 'playwright';

import { BASE, OUT, makeJpeg, submitRegistration } from '../lib.mjs';
const JPG = await makeJpeg();
const TALL = await makeJpeg({ width: 900, height: 2000 }); // phone-screen shaped photo: must not overflow the viewer
const email = `detail-${Date.now()}@example.com`;
const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'fr-FR' });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
const settle = (ms = 900) => page.waitForTimeout(ms);

// ---- register + create a repair with a passcode
await page.goto(`${BASE}/fr/register`);
await page.fill('#shopName', 'Atelier Detail'); await page.fill('#ownerName', 'Sami Ben Ali');
await page.fill('#email', email); await page.fill('#password', 'correct-horse-battery');
await submitRegistration(page);
await page.goto(`${BASE}/fr/new`);
await page.fill('#phone', '20 555 123'); await page.fill('#name', 'Karim Trabelsi');
await page.fill('#brand', 'Apple'); await page.fill('#model', 'iPhone 13'); await page.fill('#problem', 'Écran cassé après une chute');
await page.fill('#estimate', '120');
await page.click('summary:has-text("Code de déverrouillage")'); await page.fill('#passcode', '4821');
await page.click('button[type=submit]'); await page.waitForURL(/board\?created=1/);

// ---- board card -> detail page
await settle();
await page.click('a:has-text("Apple iPhone 13")');
await page.waitForURL(/\/fr\/tickets\//);
await page.waitForSelector('h1:has-text("Apple iPhone 13")');
const ticketUrl = page.url();
log('1. card opens the detail page OK');
check(await page.locator('text=#1').first().isVisible(), 'ticket number visible');
await settle(); await page.screenshot({ path: `${OUT}/20-detail-desktop.png`, fullPage: true });

// ---- status change from the detail page, history updates
await page.click('button:has-text("Diagnostiqué")');
await page.waitForSelector('text=Passée à « Diagnostiqué »');
log('2. status change + history entry OK');
await page.waitForSelector('text=par Sami Ben Ali');
log('   history shows who made the change OK');

// ---- passcode reveal (owner may), auto-hide button
await page.click('button:has-text("Afficher le code")');
await page.waitForSelector('text=4821');
log('3. passcode revealed to the owner OK');
await page.click('button:has-text("Masquer")');
check(await page.locator('text=4821').count() === 0, 'passcode hidden again');

// ---- edit price
await page.click('button:has-text("Modifier le prix")');
await page.fill('#final', '110');
await page.click('button:has-text("Enregistrer le prix")');
await page.waitForSelector('text=Prix enregistré');
await page.waitForSelector('text=/110,000/');
log('4. price edit OK (110,000 TND shown)');
await page.click('button:has-text("Modifier le prix")');
await page.fill('#final', 'abc');
await page.click('button:has-text("Enregistrer le prix")');
await page.waitForSelector('text=Entrez un prix valide');
log('   invalid price rejected OK');
await page.click('button:has-text("Annuler")');

// ---- photo upload straight to the signed URL
await page.setInputFiles('#photo-input', [JPG, TALL, JPG]);
await page.waitForFunction(() => document.querySelectorAll('ul img').length === 3, null, { timeout: 20000 });
log('5. 3 photos uploaded and displayed OK');
await page.locator('ul img').first().click();
await page.waitForSelector('[role=dialog] img');
await page.waitForSelector('[role=dialog] p:has-text("1 / 3")');
// the viewer covers the whole screen (not only the ticket card)
const box = await page.locator('[role=dialog]').boundingBox();
check(box && box.x === 0 && box.y === 0 && box.width === 1360 && box.height === 900, 'viewer covers the whole window');
await page.keyboard.press('ArrowRight'); await page.waitForSelector('[role=dialog] p:has-text("2 / 3")');
await page.click('[role=dialog] button[aria-label="Photo suivante"]'); await page.waitForSelector('[role=dialog] p:has-text("3 / 3")');
await page.click('[role=dialog] button[aria-label="Photo 1 sur 3"]'); await page.waitForSelector('[role=dialog] p:has-text("1 / 3")');
await settle(500); await page.screenshot({ path: `${OUT}/20b-photo-viewer-desktop.png` });
await page.keyboard.press('Escape'); await page.waitForSelector('[role=dialog]', { state: 'detached' });
log('   full-screen viewer: arrows, keyboard, thumbnails, Escape OK');

// ---- PDFs through the authenticated route
const id = ticketUrl.split('/').pop();
for (const doc of ['receipt', 'label']) {
  const r = await ctx.request.get(`${BASE}/fr/tickets/${id}/${doc}`);
  check(r.status() === 200 && (r.headers()['content-type'] || '').includes('pdf'), `${doc} pdf`);
  check((await r.body()).subarray(0, 5).toString() === '%PDF-', `${doc} is a real PDF`);
}
log('6. receipt + label PDFs OK');
const anon = await browser.newContext();
const denied = await anon.request.get(`${BASE}/fr/tickets/${id}/receipt`, { maxRedirects: 0 });
check(denied.status() !== 200, 'PDF requires login');
log('   PDF without login is refused OK (' + denied.status() + ')');

// ---- messages sent to the customer are listed
await page.reload(); await settle();
check(await page.locator('text=Karim Trabelsi').count() > 0, 'customer shown');
await page.waitForSelector('text=Messages au client');
check(await page.locator('li:has-text("Karim")').count() > 0, 'message history shows queued messages');
log('7. customer messages listed OK');

// ---- public tracking page (no login), in a clean browser context
const href = await page.getAttribute('a[href^="/t/"]', 'href');
const pub = await anon.newPage();
pub.on('console', (m) => m.type() === 'error' && errors.push(`public console ${m.text()}`));
await pub.goto(`${BASE}${href}`);
await pub.waitForSelector('h1:has-text("Apple iPhone 13")');
check(await pub.locator('text=Atelier Detail').count() > 0, 'shop name on tracking page');
const body = await pub.locator('body').innerText();
for (const secret of ['Karim', '20555123', '4821', '110', '120']) check(!body.includes(secret), `tracking page must not leak "${secret}"`);
log('8. public tracking page OK, shows no personal data');
await pub.waitForTimeout(800); await pub.screenshot({ path: `${OUT}/21-tracking-desktop.png` });
await pub.goto(`${BASE}/fr/t/${'a'.repeat(43)}`);
await pub.waitForSelector('text=Réparation introuvable');
log('   unknown tracking code shows a friendly page OK');

// ---- customers list, search, detail, opt-out, prefilled new repair
await page.goto(`${BASE}/fr/customers`); await settle();
await page.waitForSelector('text=Karim Trabelsi');
await page.screenshot({ path: `${OUT}/22-customers-desktop.png` });
await page.fill('input[name=q]', 'zzzz'); await page.click('button:has-text("Rechercher")');
await page.waitForSelector('text=Aucun client ne correspond');
await page.fill('input[name=q]', 'Karim'); await page.click('button:has-text("Rechercher")');
await page.click('a:has-text("Karim Trabelsi")');
await page.waitForSelector('h1:has-text("Karim Trabelsi")');
log('9. customers list + search + detail OK');
await page.waitForSelector('text=Apple iPhone 13');
await page.click('button:has-text("Arrêter les messages")');
await page.waitForSelector('text=Le client a refusé les messages');
log('   opt-out toggle OK');
await settle(); await page.screenshot({ path: `${OUT}/23-customer-detail-desktop.png`, fullPage: true });
await page.click('main a[href*="/new?phone="]');
await page.waitForURL(/\/fr\/new\?phone=/);
check((await page.inputValue('#phone')).includes('20'), 'phone prefilled');
check((await page.inputValue('#name')) === 'Karim Trabelsi', 'name prefilled');
log('   "new repair for this customer" prefills the form OK');

// opted-out customer: the next repair must NOT queue a message to them
await page.fill('#brand', 'Samsung'); await page.fill('#model', 'S23'); await page.fill('#problem', 'Ne charge plus');
await page.click('button[type=submit]'); await page.waitForURL(/board\?created=2/);

// ---- mobile + Arabic views of the detail page
const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar' });
const m = await mob.newPage();
m.on('console', (x) => x.type() === 'error' && errors.push(`mobile console ${x.text()}`));
for (const loc of ['fr', 'en', 'ar']) {
  await m.goto(`${BASE}/${loc}/login`);
  check(await m.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${loc} login page fits a phone (no pinch-zoom)`);
}
log('   login page fits the phone screen in fr/en/ar OK');
await m.fill('#email', email); await m.fill('#password', 'correct-horse-battery');
await m.click('button[type=submit]'); await m.waitForURL('**/ar/board');
await m.goto(`${BASE}/ar/tickets/${id}`); await m.waitForSelector('h1'); await m.waitForTimeout(1200);
check(await m.getAttribute('html', 'dir') === 'rtl', 'arabic is rtl');
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check(!overflow, 'no horizontal overflow on the mobile detail page');
await m.screenshot({ path: `${OUT}/24-detail-mobile-ar.png`, fullPage: true });
log('10. mobile + Arabic detail page OK (RTL, no overflow)');

// ---- mobile photo viewer: full screen, swipe between photos (Arabic: swiping right goes to the NEXT photo)
const swipe = async (dx) => {
  const v = m.viewportSize();
  const y = v.height / 2, x0 = v.width / 2;
  const cdp = await mob.newCDPSession(m);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', x0);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', x0 + (dx * i) / 8); await m.waitForTimeout(16); }
  await touch('touchEnd', x0 + dx);
  await cdp.detach(); // a left-open touch session makes Chrome drop the next taps
  await m.waitForTimeout(600);
};
await m.locator('ul img').first().tap();
await m.waitForSelector('[role=dialog] p:has-text("1 / 3")');
const mbox = await m.locator('[role=dialog]').boundingBox();
check(mbox && mbox.width === 390 && mbox.height === 844, 'mobile viewer is full screen');
await swipe(160); await m.waitForSelector('[role=dialog] p:has-text("2 / 3")'); await m.waitForTimeout(500);
await m.screenshot({ path: `${OUT}/24b-photo-viewer-mobile-ar.png` });
await swipe(-160); await m.waitForSelector('[role=dialog] p:has-text("1 / 3")');
check((await m.locator('[role=dialog]').count()) === 1, 'swiping does not close the viewer');
await m.click('[role=dialog] button[aria-label="إغلاق الصورة"]'); await m.waitForSelector('[role=dialog]', { state: 'detached' });
// every photo, including the tall one, stays inside the space between the top bar and the thumbnails.
// Reload first: the raw CDP touch events used for the swipes above can leave Chrome's touch emulation in a state where
// the next synthetic taps are dropped (real fingers are not affected: open / close / open again works without them).
await m.reload(); await m.waitForSelector('ul img');
for (let i = 0; i < 3; i++) {
  await m.locator('ul img').nth(i).tap(); await m.waitForSelector('[role=dialog] img'); await m.waitForTimeout(700);
  const fit = await m.evaluate(() => {
    const d = document.querySelector('[role=dialog]'); const img = d.querySelector('img'); const area = img.parentElement.parentElement;
    const a = area.getBoundingClientRect(), b = img.getBoundingClientRect();
    return b.top >= a.top - 1 && b.bottom <= a.bottom + 1 && b.left >= a.left - 1 && b.right <= a.right + 1;
  });
  check(fit, `photo ${i + 1} fits inside the viewer`);
  await m.click('[role=dialog] button[aria-label="إغلاق الصورة"]'); await m.waitForSelector('[role=dialog]', { state: 'detached' });
}
log('   mobile viewer: full screen, swipe both ways (RTL), every photo fits (tall ones too), close OK');

// ---- mobile dock: every label fits in its slot
await m.goto(`${BASE}/fr/board`); await m.waitForTimeout(800);
const clipped = await m.evaluate(() => [...document.querySelectorAll('nav[aria-label=Main] a span')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent));
check(clipped.length === 0, `dock labels fit (clipped: ${clipped.join(', ')})`);
await m.screenshot({ path: `${OUT}/24c-dock-mobile-fr.png` });
log('   mobile dock labels fit OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');

if (errors.length) process.exit(1); // any browser console/page error fails the suite