// A technician who registers a repair is assigned to it automatically; the owner can reassign it; the repair page shows
// when it was created and how long it stayed in each stage. Needs OPEN registration (it registers its own shop).
import { chromium } from 'playwright';
import { BASE, OUT } from '../lib.mjs';

const log = (...a) => console.log(...a);
const errors = [];
const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); };
const browser = await chromium.launch();
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
};
const owner = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR' })).newPage();
watch(owner);

await owner.goto(`${BASE}/fr/register`);
await owner.waitForSelector('#shopName');
if ((await owner.locator('#inviteCode').count()) > 0) { console.log('skipped: invitation-only server'); await browser.close(); process.exit(0); }
const stamp = Date.now();
await owner.fill('#shopName', 'Atelier Assignation'); await owner.fill('#ownerName', 'Sami Ben Ali');
await owner.fill('#email', `owner-${stamp}@example.com`); await owner.fill('#password', 'correct-horse-battery');
await owner.click('button[type=submit]');
await owner.waitForURL('**/fr/board');

// 1. the owner adds a technician (settings > team)
await owner.goto(`${BASE}/fr/settings`);
await owner.fill('#s-name', 'Youssef Technicien');
await owner.fill('#s-email', `tech-${stamp}@example.com`);
await owner.fill('#s-pass', 'technician-password-1');
await owner.locator('input[name=role][value=technician]').check();
await owner.click('button:has-text("Ajouter")');
await owner.waitForSelector('text=Youssef Technicien');
log('1. the owner adds a technician OK');

// 2. the technician signs in and registers a repair for a NEW customer (he takes the orders at the counter)
const tech = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR' })).newPage();
watch(tech);
await tech.goto(`${BASE}/fr/login`);
await tech.fill('#email', `tech-${stamp}@example.com`);
await tech.fill('#password', 'technician-password-1');
await tech.click('button[type=submit]');
await tech.waitForURL('**/fr/board');
await tech.goto(`${BASE}/fr/new`);
await tech.fill('#phone', '20 123 456'); await tech.fill('#name', 'Karim Trabelsi');
await tech.fill('#brand', 'Apple'); await tech.fill('#model', 'iPhone 13'); await tech.fill('#problem', 'Écran cassé'); await tech.fill('#estimate', '70');
await tech.click('button[type=submit]');
await tech.waitForURL('**/fr/board?created=*');
const card = tech.locator('section[aria-label="Reçu"] li', { hasText: 'iPhone 13' });
await card.waitFor();
check((await card.innerText()).includes('Youssef Technicien'), 'the card shows the assigned technician');
log('2. a technician registers a repair for a new customer and is assigned to it automatically OK');

// 3. the owner sees it, and reassigns it by hand
await owner.goto(`${BASE}/fr/board`);
await owner.locator('section[aria-label="Reçu"] li', { hasText: 'iPhone 13' }).locator('a').first().click();
await owner.waitForSelector('h1:has-text("iPhone 13")');
check((await owner.locator('#assignee-select').inputValue()) !== '', 'the assignee is pre-selected');
check((await owner.locator('#assignee-select option:checked').innerText()).includes('Youssef'), 'it is Youssef');
await owner.locator('#assignee-select').selectOption({ label: 'Sami Ben Ali' });
await owner.click('button:has-text("Assigner")');
await owner.waitForSelector('text=Assignation enregistrée');
await owner.reload();
check((await owner.locator('#assignee-select option:checked').innerText()).includes('Sami'), 'reassignment is saved');
await owner.locator('#assignee-select').selectOption({ value: '' });
await owner.click('button:has-text("Assigner")');
await owner.waitForSelector('text=Assignation enregistrée');
log('3. the owner reassigns and unassigns the repair OK');

// 4. the timeline: total time, time per stage, "after ..." between stages
await owner.goto(`${BASE}/fr/board`);
for (const [from, to] of [['Reçu', 'Diagnostiqué'], ['Diagnostiqué', 'En réparation']]) {
  await owner.locator(`section[aria-label="${from}"] li`, { hasText: 'iPhone 13' }).locator('button.btn').click();
  await owner.locator(`section[aria-label="${to}"] li`, { hasText: 'iPhone 13' }).waitFor({ timeout: 10000 });
}
await owner.locator('section[aria-label="En réparation"] li', { hasText: 'iPhone 13' }).locator('a').first().click();
await owner.waitForSelector('h1:has-text("iPhone 13")');
const main = await owner.locator('main').innerText();
check(/Dans l’atelier depuis/.test(main), 'total time in the shop');
check(/Temps passé à chaque étape/i.test(main), 'time per stage');
check(/après \d/.test(main), 'time between two stages ("after ...")');
check(/Assignée à Youssef Technicien/.test(main) && /Assignée à Sami Ben Ali/.test(main) && /Assignation retirée/.test(main), 'assignment changes are in the history');
check(/Réparation créée/.test(main), 'creation is in the history');
await owner.screenshot({ path: `${OUT}/98-ticket-timeline.png`, fullPage: true });
log('4. the repair page shows total time, time per stage and each change OK');

// 5. owner option "assign to whoever registers it"
await owner.goto(`${BASE}/fr/settings`);
await owner.locator('input[name=autoCreator]').check();
await owner.locator('form:has(input[name=autoCreator]) button[type=submit]').click();
await owner.waitForSelector('form:has(input[name=autoCreator]) >> text=Enregistré');
await owner.goto(`${BASE}/fr/new`);
await owner.fill('#phone', '21 555 777'); await owner.fill('#name', 'Leïla Mansour');
await owner.fill('#brand', 'Samsung'); await owner.fill('#model', 'Galaxy S22'); await owner.fill('#problem', 'Batterie');
await owner.click('button[type=submit]');
await owner.waitForURL('**/fr/board?created=*');
check((await owner.locator('section[aria-label="Reçu"] li', { hasText: 'Galaxy S22' }).innerText()).includes('Sami Ben Ali'), 'with the option on, the owner is assigned to what he registers');
log('5. the owner can choose to be assigned to the repairs he registers OK');

await browser.close();
log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser console/page errors');
if (errors.length) process.exit(1);
