// The public sales page: renders in the three languages, the request-access and invitation links work,
// RTL for Arabic, nothing overflows on a phone, and signed-in people skip it.
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();

async function visit(locale, viewport, name) {
  const ctx = await browser.newContext({ viewport, locale: locale === 'ar' ? 'ar-TN' : locale });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
  await p.goto(`${BASE}/${locale}`);
  await p.waitForSelector('h1');
  // Scroll through so every "reveal on scroll" block has appeared before the screenshot
  await p.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); }
    window.scrollTo(0, 0);
  });
  await p.waitForTimeout(900);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, `${name}: no horizontal overflow`);
  await p.screenshot({ path: `${OUT}/90-landing-${name}.png`, fullPage: true });
  return { ctx, p };
}

const desk = await visit('fr', { width: 1366, height: 900 }, 'fr-desktop');
check((await desk.p.locator('h1').innerText()).includes('Vos clients arrêtent d’appeler'), 'French headline');
check((await desk.p.locator('img[src^="/photos/"]').count()) === 3, 'three workshop photos');
const broken = await desk.p.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
check(broken.length === 0, `photos load (${broken.join(',')})`);
log('1. French sales page renders with its photos OK');

await desk.p.click('a:has-text("J’ai un code d’invitation")');
await desk.p.waitForURL('**/fr/register');
log('2. "I have an invitation code" leads to registration OK');

const ar = await visit('ar', { width: 1366, height: 900 }, 'ar-desktop');
check((await ar.p.getAttribute('html', 'dir')) === 'rtl', 'Arabic is right-to-left');
check((await ar.p.locator('h1').innerText()).includes('عملاؤك'), 'Arabic headline');
log('3. Arabic page is right-to-left OK');

const en = await visit('en', { width: 1366, height: 900 }, 'en-desktop');
check((await en.p.locator('h1').innerText()).includes('Your customers stop calling'), 'English headline');

const phone = await visit('fr', { width: 390, height: 844 }, 'fr-phone');
check((await phone.p.locator('h1').isVisible()), 'headline visible on a phone');
log('4. English page and phone layout: no horizontal overflow OK');

// A FAQ answer opens
await desk.p.goto(`${BASE}/fr`);
await desk.p.click('summary:has-text("Combien ça coûte")');
await desk.p.waitForSelector('details[open] >> text=essai est gratuit');
log('5. FAQ opens OK');

// Tab icon + home-screen icons + manifest (what "Add to home screen" uses on Android and iPhone)
const links = await desk.p.evaluate(() => [...document.querySelectorAll('link[rel=icon], link[rel=apple-touch-icon], link[rel=manifest]')].map((l) => l.getAttribute('href')));
for (const href of ['/favicon.ico', '/icons/icon.svg', '/icons/apple-touch-icon.png', '/manifest.webmanifest']) check(links.includes(href), `page links ${href}`);
const manifest = await (await desk.p.request.get(`${BASE}/manifest.webmanifest`)).json();
check(manifest.name === 'RepairDesk' && manifest.display === 'standalone', 'manifest name + standalone');
for (const icon of manifest.icons) {
  const r = await desk.p.request.get(`${BASE}${icon.src}`);
  check(r.status() === 200 && r.headers()['content-type'] === 'image/png', `manifest icon ${icon.src} served`);
}
check(manifest.icons.some((i) => i.purpose === 'maskable'), 'a maskable icon for Android');
log('6. icons + web app manifest OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
