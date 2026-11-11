import { chromium } from 'playwright';

import { BASE, OUT, makeJpeg } from '../lib.mjs';
const stamp = Date.now();
const owner = `owner-${stamp}@example.com`;
const tech = `tech-${stamp}@example.com`;
const mgr = `mgr-${stamp}@example.com`;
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
const login = async (p, email) => {
  await p.goto(`${BASE}/fr/login`); await p.fill('#email', email); await p.fill('#password', PASS);
  await p.click('button[type=submit]'); await p.waitForURL('**/fr/board');
};
const settle = (p, ms = 900) => p.waitForTimeout(ms);

// ---------- owner ----------
const p = await newPage();
await p.goto(`${BASE}/fr/register`);
await p.fill('#shopName', 'Atelier Reglages'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', owner); await p.fill('#password', PASS);
await p.click('button[type=submit]'); await p.waitForURL('**/fr/board');
await p.goto(`${BASE}/fr/settings`); await settle(p);
for (const h of ['Votre boutique', 'Messages aux clients', 'Texte des messages', 'Équipe']) await p.waitForSelector(`h2:has-text("${h}")`);
log('1. owner sees shop, messages, wording and team sections OK');
await p.screenshot({ path: `${OUT}/30-settings-desktop.png`, fullPage: true });

// notification settings persist
await p.uncheck('input[name=enabled]');
await p.click('label:has-text("SMS uniquement")');
await p.fill('#dailyLimit', '5');
await p.click('button:has-text("Enregistrer les réglages")');
await p.waitForSelector('text=Réglages enregistrés');
await p.reload(); await settle(p, 600);
check(!(await p.isChecked('input[name=enabled]')), 'switch stays off after reload');
check(await p.isChecked('input[name=order][value=sms]'), 'SMS only stays selected after reload');
check((await p.inputValue('#dailyLimit')) === '5', 'daily limit persisted');
log('2. notification settings save and persist OK');

// invalid limit
await p.fill('#dailyLimit', '0');
await p.evaluate(() => document.querySelector('#dailyLimit').form.noValidate = true);
await p.click('button:has-text("Enregistrer les réglages")');
await p.waitForSelector('text=Enregistrement impossible');
log('   invalid daily limit rejected OK');
await p.fill('#dailyLimit', '200'); await p.check('input[name=enabled]'); await p.click('label:has-text("WhatsApp, puis SMS")');
await p.click('button:has-text("Enregistrer les réglages")'); await p.waitForSelector('text=Réglages enregistrés');

// templates
const form = p.locator('form:has(h3:has-text("Prêt à récupérer"))');
await form.locator('textarea').fill('Salut ');
await form.locator('button:has-text("+ Nom du client")').click();
await form.locator('textarea').pressSequentially(', votre ');
await form.locator('button:has-text("+ Appareil")').click();
await form.locator('textarea').pressSequentially(' est PRÊT chez ');
await form.locator('button:has-text("+ Nom de la boutique")').click();
await settle(p, 300);
const prev = await form.locator('[aria-live=polite]').innerText();
check(prev.includes('Salut Karim, votre iPhone 13 est PRÊT chez Atelier Reglages'), 'live preview shows sample data, got: ' + prev);
log('3. wording editor: insert buttons + live preview OK');
await form.locator('button:has-text("Enregistrer le texte")').click();
await p.waitForSelector('text=Texte enregistré');
await p.waitForSelector('form:has(h3:has-text("Prêt à récupérer")) >> text=Personnalisé');
log('   wording saved, badge shows "Personnalisé" OK');
await form.locator('textarea').fill('Bonjour {password}');
await form.locator('button:has-text("Enregistrer le texte")').click();
await p.waitForSelector('text=Enregistrement impossible. Gardez entre 5 et 600');
log('   unknown placeholder rejected OK');
await form.locator('textarea').fill('Salut {customer_name}, c’est prêt !');
await form.locator('button:has-text("Enregistrer le texte")').click(); await p.waitForSelector('text=Texte enregistré');
await form.locator('button:has-text("Rétablir le texte par défaut")').click();
await p.waitForSelector('text=Texte par défaut rétabli');
await p.waitForSelector('form:has(h3:has-text("Prêt à récupérer")) >> text=Par défaut');
const restored = await form.locator('textarea').inputValue();
check(restored.includes('est prêt'), 'default wording restored in the textarea, got: ' + restored);
log('   restore default OK');

// team
await p.fill('#s-name', 'Youssef Technicien'); await p.fill('#s-email', tech); await p.fill('#s-pass', PASS);
await p.click("label:has(input[name=role][value=technician])"); await p.click('button:has-text("Ajouter le membre")');
await p.waitForSelector('text=Membre ajouté'); await p.waitForSelector(`text=${tech}`);
await p.fill('#s-name', 'Nadia Responsable'); await p.fill('#s-email', mgr); await p.fill('#s-pass', PASS);
await p.click("label:has(input[name=role][value=manager])"); await p.click('button:has-text("Ajouter le membre")');
await p.waitForSelector(`text=${mgr}`);
log('4. team members added and listed OK');
await p.fill('#s-name', 'Doublon'); await p.fill('#s-email', tech); await p.fill('#s-pass', PASS);
await p.click('button:has-text("Ajouter le membre")');
await p.waitForSelector('text=Cet e-mail est déjà utilisé');
log('   duplicate email rejected OK');
await settle(p); await p.screenshot({ path: `${OUT}/31-settings-team.png`, fullPage: true });

// disabled messages: a new repair must create no message
await p.uncheck('input[name=enabled]'); await p.click('button:has-text("Enregistrer les réglages")'); await p.waitForSelector('text=Réglages enregistrés');
await p.goto(`${BASE}/fr/new`);
await p.fill('#phone', '20 777 888'); await p.fill('#name', 'Client Test'); await p.fill('#brand', 'Xiaomi'); await p.fill('#model', 'Redmi 12'); await p.fill('#problem', 'Batterie');
await p.click('button[type=submit]'); await p.waitForURL(/board\?created=1/); await settle(p, 600);
await p.click('a:has-text("Xiaomi Redmi 12")'); await p.waitForSelector('text=Aucun message envoyé pour cette réparation');
log('5. with messages switched off, a new repair sends nothing OK');

// ---------- technician: restricted ----------
const tp = await newPage();
await login(tp, tech);
await tp.goto(`${BASE}/fr/settings`); await settle(tp, 700);
await tp.waitForSelector('text=Seuls le propriétaire et les responsables peuvent modifier les messages');
check(await tp.locator('h2:has-text("Messages aux clients")').count() === 0, 'technician must not see message settings');
check(await tp.locator('h2:has-text("Texte des messages")').count() === 0, 'technician must not see wording editor');
check(await tp.locator('h3:has-text("Ajouter un membre")').count() === 0, 'technician must not see add-member form');
await tp.waitForSelector('text=Seul le propriétaire peut gérer l’équipe');
log('6. technician sees no message settings and cannot manage the team OK');

// ---------- manager: messages yes, team no ----------
const mp = await newPage();
await login(mp, mgr);
await mp.goto(`${BASE}/fr/settings`); await settle(mp, 700);
await mp.waitForSelector('h2:has-text("Messages aux clients")');
await mp.waitForSelector('h2:has-text("Texte des messages")');
check(await mp.locator('h3:has-text("Ajouter un membre")').count() === 0, 'manager must not see add-member form');
log('7. manager can edit messages but not manage the team OK');

// ---------- mobile + Arabic ----------
const m = await newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar' });
await m.goto(`${BASE}/ar/login`); await m.fill('#email', owner); await m.fill('#password', PASS);
await m.click('button[type=submit]'); await m.waitForURL('**/ar/board');
await m.goto(`${BASE}/ar/settings`); await m.waitForSelector('h2'); await m.waitForTimeout(1200);
check((await m.getAttribute('html', 'dir')) === 'rtl', 'arabic is rtl');
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check(!overflow, 'no horizontal overflow on mobile settings');
await m.screenshot({ path: `${OUT}/32-settings-mobile-ar.png`, fullPage: true });
log('8. mobile + Arabic settings OK (RTL, no overflow)');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');

if (errors.length) process.exit(1); // any browser console/page error fails the suite