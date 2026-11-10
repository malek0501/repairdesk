import { chromium } from 'playwright';

import { BASE, OUT, makeJpeg } from '../lib.mjs';
const email = `e2e-${Date.now()}@example.com`;
const log = (...a) => console.log(...a);

const browser = await chromium.launch();
const errors = [];

async function run(label, ctxOpts, locale, doFlow) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: pageerror ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label}: console ${m.text()}`));
  await doFlow(page, locale);
  await ctx.close();
}

// ---------- Desktop, French: full flow ----------
await run('desktop-fr', { viewport: { width: 1360, height: 860 }, locale: 'fr-FR' }, 'fr', async (page, l) => {
  await page.goto(`${BASE}/${l}/register`);
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/01-register-desktop.png` });
  await page.fill('#shopName', 'Atelier Mobile Tunis');
  await page.fill('#ownerName', 'Sami Ben Ali');
  await page.fill('#email', email);
  await page.fill('#password', 'correct-horse-battery');
  await page.click('button[type=submit]');
  await page.waitForURL(`**/${l}/board`);
  log('registered -> board OK');
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/02-board-empty-desktop.png` });

  await page.click('text=Nouvelle réparation >> nth=0');
  await page.waitForURL(`**/${l}/new`);
  await page.fill('#phone', '20 123 456');
  await page.fill('#name', 'Karim Trabelsi');
  await page.fill('#brand', 'Apple');
  await page.fill('#model', 'iPhone 13');
  await page.fill('#problem', 'Écran cassé après une chute');
  await page.fill('#estimate', '120');
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/03-new-repair-desktop.png`, fullPage: true });
  await page.click('button[type=submit]');
  await page.waitForURL(/board\?created=1/);
  log('repair created -> board OK');
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/04-board-card-desktop.png` });

  // Move the card one step
  await page.click('text=Commencer le diagnostic');
  await page.waitForSelector('text=Commencer la réparation');
  log('status moved OK');
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/05-board-moved-desktop.png` });

  // Same phone again must reuse the customer (second repair)
  await page.goto(`${BASE}/${l}/new`);
  await page.fill('#phone', '20123456');
  await page.fill('#name', 'Karim T.');
  await page.fill('#brand', 'Samsung');
  await page.fill('#model', 'S23');
  await page.fill('#problem', 'Ne charge plus');
  await page.click('button[type=submit]');
  await page.waitForURL(/board\?created=2/);
  log('second repair (existing customer reused) OK');

  // Validation: bad IMEI
  await page.goto(`${BASE}/${l}/new`);
  await page.fill('#phone', '99 888 777');
  await page.fill('#name', 'Test');
  await page.fill('#brand', 'X');
  await page.fill('#model', 'Y');
  await page.fill('#problem', 'Broken');
  await page.fill('#imei', '123');
  await page.click('button[type=submit]');
  await page.waitForSelector('text=IMEI doit contenir');
  log('validation error shown OK');
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/06-validation-desktop.png`, fullPage: true });

  // Logout and wrong-password login
  await page.goto(`${BASE}/${l}/logout`);
  await page.waitForURL(`**/${l}/login`);
  await page.fill('#email', email);
  await page.fill('#password', 'wrong-password-1');
  await page.click('button[type=submit]');
  await page.waitForSelector('[role=alert]');
  log('wrong password error shown OK');
  await page.waitForTimeout(500);
  log('email kept after failed login:', await page.inputValue('#email') === email);
  await page.fill('#password', 'correct-horse-battery');
  await page.click('button[type=submit]');
  try { await page.waitForURL(`**/${l}/board`, { timeout: 8000 }); log('login OK'); }
  catch { log('LOGIN FAILED, page says:', (await page.locator('[role=alert]').allInnerTexts()).join(' | ')); throw new Error('login failed'); }
});

// ---------- Mobile, Arabic (RTL): login + board ----------
await run('mobile-ar', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar' }, 'ar', async (page, l) => {
  await page.goto(`${BASE}/${l}/login`);
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/07-login-mobile-ar.png` });
  await page.fill('#email', email);
  await page.fill('#password', 'correct-horse-battery');
  await page.click('button[type=submit]');
  await page.waitForURL(`**/${l}/board`);
  const dir = await page.getAttribute('html', 'dir');
  log('arabic dir =', dir);
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/08-board-mobile-ar.png` });
  await page.goto(`${BASE}/${l}/new`);
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/09-new-mobile-ar.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  log('horizontal overflow on mobile new page:', overflow);
});

// ---------- Mobile, French board ----------
await run('mobile-fr', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'fr-FR' }, 'fr', async (page, l) => {
  await page.goto(`${BASE}/${l}/login`);
  await page.fill('#email', email);
  await page.fill('#password', 'correct-horse-battery');
  await page.click('button[type=submit]');
  await page.waitForURL(`**/${l}/board`);
  await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/10-board-mobile-fr.png` });
});

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');


if (errors.length) process.exit(1); // any browser console/page error fails the suite