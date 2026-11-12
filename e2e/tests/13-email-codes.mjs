// A new owner gives a phone number, cannot use the app before typing the code emailed to them, and can later get a
// new password with an emailed code. Needs OPEN registration and the Mailpit fake mailbox (docker-compose.mailpit.yml).
import { chromium } from 'playwright';
import { BASE, OUT, mailCode } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, what) => { if (!cond) throw new Error(`check failed: ${what}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
p.on('console', (m) => m.type() === 'error' && !/status of (400|403|429)/.test(m.text()) && errors.push(`console ${m.text()}`));

await p.goto(`${BASE}/fr/register`);
await p.waitForSelector('#shopName');
if ((await p.locator('#inviteCode').count()) > 0) { console.log('skipped: invitation-only server'); await browser.close(); process.exit(0); }
const email = `codes-${Date.now()}@example.com`;
await p.fill('#shopName', 'Atelier Codes'); await p.fill('#ownerName', 'Sami Ben Ali');
await p.fill('#email', email); await p.fill('#password', 'correct-horse-battery');

// 1. the phone number is required and checked (Tunisian format)
await p.fill('#ownerPhone', '12 34');
await p.click('button[type=submit]');
await p.waitForSelector('#ownerPhone-error:has-text("numéro valide")');
check((await p.inputValue('#shopName')) === 'Atelier Codes', 'the form is kept after a wrong number');
log('1. a wrong phone number is refused with a clear message, form kept OK');

// 2. a valid number -> the "confirm your email" screen; the app itself stays locked
await p.fill('#ownerPhone', '98 123 456');
await p.fill('#password', 'correct-horse-battery'); // never echoed back after a failed submit
const started = Date.now() - 2000;
await p.click('button[type=submit]');
await p.waitForURL(/\/fr\/verify-email$/);
await p.waitForSelector(`text=${email}`);
await p.screenshot({ path: `${OUT}/130-verify-email.png` });
await p.goto(`${BASE}/fr/board`);
await p.waitForURL(/\/fr\/verify-email$/);
await p.goto(`${BASE}/fr/settings`);
await p.waitForURL(/\/fr\/verify-email$/);
log('2. after registering, the board and settings send the owner to the code screen OK');

// 3. a wrong code is refused; the right one (from the email) opens the app
const code = await mailCode(email, { after: started });
await p.fill('#code', code === '000000' ? '111111' : '000000');
await p.click('button[type=submit]:has-text("Confirmer")');
await p.waitForSelector('[role=alert]:has-text("n’est pas le bon")');
check(await p.locator('button:has-text("Nouveau code dans")').isDisabled(), 'resend waits before it can be used');
await p.fill('#code', code);
await p.click('button[type=submit]:has-text("Confirmer")');
await p.waitForURL(/\/fr\/board$/);
log('3. wrong code refused, the emailed code unlocks the app OK');

// 4. the phone number is in the settings and can be changed
await p.goto(`${BASE}/fr/settings`);
check((await p.inputValue('#shop-phone')) === '+216 98 123 456', 'phone shown in the settings');
await p.fill('#shop-phone', '20 111 222');
await p.click('button:has-text("Enregistrer le numéro")');
await p.waitForSelector('text=Numéro enregistré');
await p.reload();
check((await p.inputValue('#shop-phone')) === '+216 20 111 222', 'new phone saved');
log('4. the owner sees and changes the phone number in the settings OK');

// 5. forgot password: code by email, new password, everything else signed out
await p.goto(`${BASE}/fr/logout`);
await p.waitForURL(/\/fr\/login/);
await p.click('a:has-text("Mot de passe oublié")');
await p.waitForURL(/\/fr\/forgot-password$/);
await p.fill('#email', email);
const asked = Date.now() - 2000;
await p.click('button[type=submit]');
await p.waitForURL(/\/fr\/reset-password\?email=/);
await p.screenshot({ path: `${OUT}/131-reset-password.png` });
const resetCode = await mailCode(email, { after: asked, subject: /mot de passe : (\d{6})/ });
await p.fill('#code', resetCode);
await p.fill('#password', 'brand-new-password-42');
await p.fill('#confirm', 'not-the-same-password');
await p.click('button[type=submit]');
await p.waitForSelector('text=Les deux mots de passe sont différents');
await p.fill('#code', resetCode);
await p.fill('#password', 'brand-new-password-42');
await p.fill('#confirm', 'brand-new-password-42');
await p.click('button[type=submit]');
await p.waitForURL(/\/fr\/login\?reset=1$/);
await p.waitForSelector('[role=status]:has-text("Mot de passe modifié")');
log('5. forgot password: emailed code + new password, back on the login page with a confirmation OK');

// 6. the old password no longer works, the new one does
await p.fill('#email', email); await p.fill('#password', 'correct-horse-battery');
await p.click('button[type=submit]');
await p.waitForSelector('[role=alert]:has-text("incorrect")');
await p.fill('#password', 'brand-new-password-42');
await p.click('button[type=submit]');
await p.waitForURL(/\/fr\/board$/);
log('6. old password refused, new password signs in OK');

// 7. Arabic: the code screen is right-to-left
await p.goto(`${BASE}/ar/forgot-password`);
check((await p.getAttribute('html', 'dir')) === 'rtl', 'rtl');
await p.waitForSelector('text=نسيت كلمة المرور');
log('7. password reset available in Arabic (RTL) OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
