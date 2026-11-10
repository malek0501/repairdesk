import { chromium } from 'playwright';

import { BASE, OUT, makeJpeg } from '../lib.mjs';
const stamp = Date.now();
const owner = `owner-${stamp}@example.com`;
const tech = `tech-${stamp}@example.com`;
const PASS = 'correct-horse-battery';
const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };

const browser = await chromium.launch();
const newPage = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'fr-FR', ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
  return p;
};
const tryLogin = async (email, password) => {
  const p = await newPage();
  await p.goto(`${BASE}/fr/login`); await p.fill('#email', email); await p.fill('#password', password);
  await p.click('button[type=submit]');
  const ok = await p.waitForURL('**/fr/board', { timeout: 7000 }).then(() => true).catch(() => false);
  const alert = ok ? '' : await p.locator('[role=alert]').first().innerText().catch(() => '');
  await p.context().close();
  return { ok, alert };
};

// ---------- owner registers and adds a technician ----------
const p = await newPage();
await p.goto(`${BASE}/fr/register`);
await p.fill('#shopName', 'Atelier Equipe'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', owner); await p.fill('#password', PASS);
await p.click('button[type=submit]'); await p.waitForURL('**/fr/board');
await p.goto(`${BASE}/fr/settings`); await p.waitForTimeout(700);
await p.fill('#s-name', 'Youssef Technicien'); await p.fill('#s-email', tech); await p.fill('#s-pass', PASS);
await p.click('label:has-text("Technicien")'); await p.click('button:has-text("Ajouter le membre")');
await p.waitForSelector(`li:has-text("${tech}")`);
const row = p.locator(`li:has-text("${tech}")`).first();
const ownerRow = p.locator(`li:has-text("${owner}")`).first();
check(await ownerRow.locator('button:has-text("Gérer")').count() === 0, 'owner row has no Manage button');
check(await ownerRow.locator('text=Vous').count() > 0, 'owner row is marked "Vous"');
log('1. team: owner row is protected (no Manage), technician row has Manage OK');

// ---------- change role ----------
await row.locator('button:has-text("Gérer")').click();
await row.locator('label:has-text("Caissier")').click();
await row.locator('button:has-text("Enregistrer le rôle")').click();
await p.waitForSelector('text=Rôle mis à jour');
await p.waitForSelector(`li:has-text("${tech}") >> text=Caissier`);
log('2. role changed to Caissier OK');
await p.screenshot({ path: `${OUT}/40-staff-manage-open.png`, fullPage: false });

// ---------- disable -> cannot log in ----------
p.once('dialog', (d) => d.accept());
await row.locator('button:has-text("Désactiver l’accès")').click();
await p.waitForSelector('text=Accès désactivé');
await p.waitForSelector(`li:has-text("${tech}") >> text=Désactivé`);
const blocked = await tryLogin(tech, PASS);
check(!blocked.ok && /incorrect/i.test(blocked.alert), 'disabled member cannot log in, got: ' + JSON.stringify(blocked));
log('3. disabled member cannot log in OK');

// ---------- re-enable ----------
await row.locator('button:has-text("Rétablir l’accès")').click();
await p.waitForSelector('text=Accès rétabli');
check((await tryLogin(tech, PASS)).ok, 're-enabled member can log in again');
log('4. access restored, member can log in again OK');

// ---------- owner resets the password ----------
await row.locator('input[name=password]').fill('tech-reset-pass-123');
await row.locator('button:has-text("Définir le mot de passe")').click();
await p.waitForSelector('text=Mot de passe modifié. Communiquez-le à Youssef Technicien');
check(!(await tryLogin(tech, PASS)).ok, 'old password no longer works');
check((await tryLogin(tech, 'tech-reset-pass-123')).ok, 'new password works');
log('5. owner password reset OK (old fails, new works)');

// ---------- the member changes their OWN password ----------
const tp = await newPage();
await tp.goto(`${BASE}/fr/login`); await tp.fill('#email', tech); await tp.fill('#password', 'tech-reset-pass-123');
await tp.click('button[type=submit]'); await tp.waitForURL('**/fr/board');
await tp.goto(`${BASE}/fr/settings`); await tp.waitForTimeout(700);
await tp.fill('#pw-current', 'wrong-current-pass'); await tp.fill('#pw-next', 'tech-third-pass-456');
await tp.click('button:has-text("Changer le mot de passe")');
await tp.waitForSelector('text=Le mot de passe actuel est incorrect');
log('6. wrong current password is rejected with a clear message OK');
check(tp.url().includes('/settings'), 'still on settings (not bounced to login) after a wrong current password');
await tp.fill('#pw-current', 'tech-reset-pass-123'); await tp.fill('#pw-next', 'tech-third-pass-456');
await tp.click('button:has-text("Changer le mot de passe")');
await tp.waitForSelector('text=Mot de passe modifié. Vos autres appareils');
await tp.goto(`${BASE}/fr/board`); await tp.waitForURL('**/fr/board'); await tp.waitForTimeout(600);
check(!tp.url().includes('/login'), 'this browser stays signed in after changing the password');
check(!(await tryLogin(tech, 'tech-reset-pass-123')).ok, 'previous password rejected');
check((await tryLogin(tech, 'tech-third-pass-456')).ok, 'new password works');
log('7. member changed own password, stayed signed in, others rejected OK');

// ---------- a cashier cannot manage the team, but can change their own password ----------
await tp.goto(`${BASE}/fr/settings`); await tp.waitForTimeout(700);
check(await tp.locator('button:has-text("Gérer")').count() === 0, 'non-owner sees no Manage buttons');
check(await tp.locator('#pw-current').count() === 1, 'non-owner still sees the change-password form');
log('8. non-owner: no team controls, but can change own password OK');

// ---------- mobile + Arabic with the panel open ----------
const m = await newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar' });
await m.goto(`${BASE}/ar/login`); await m.fill('#email', owner); await m.fill('#password', PASS);
await m.click('button[type=submit]'); await m.waitForURL('**/ar/board');
await m.goto(`${BASE}/ar/settings`); await m.waitForSelector('h2'); await m.waitForTimeout(900);
await m.locator(`li:has-text("${tech}") button[aria-expanded]`).click(); await m.waitForTimeout(800);
check((await m.getAttribute('html', 'dir')) === 'rtl', 'rtl');
check(!(await m.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), 'no horizontal overflow with the manage panel open on mobile');
await m.locator(`li:has-text("${tech}")`).first().screenshot({ path: `${OUT}/41-staff-manage-mobile-ar.png` });
log('9. mobile + Arabic manage panel OK (RTL, no overflow)');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');

if (errors.length) process.exit(1); // any browser console/page error fails the suite