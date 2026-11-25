// Test de bout en bout : vraie page, vrai Worker, vraie base D1 locale, faux Flodesk.
// Usage : npm run build && npm run db:migrate:local && npx wrangler dev --port 8787  (dans un terminal)
//         node test/e2e.mjs                                                           (dans un autre)
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const SITE = process.env.SITE ?? 'http://127.0.0.1:8787/the-legacy-circle/';
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const received = [];
let flodeskUp = true;
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (!flodeskUp) { res.writeHead(500).end('panne simulée'); return; }
    received.push({ auth: req.headers.authorization, ua: req.headers['user-agent'], body: JSON.parse(body) });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"id":"x"}');
  });
}).listen(8799);

const db = (sql) => JSON.parse(execSync(`npx wrangler d1 execute legacy-circle --local --json --command "${sql}"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;
db("DELETE FROM waitlist_submissions WHERE email LIKE '%@example.com'"); // base locale uniquement : on repart d'un état propre
db('DELETE FROM events');
const browser = await chromium.launch();
const run = async (name, fn) => { await fn(); console.log(`✓ ${name}`); };

async function open(device, { consent } = {}) {
  const context = await browser.newContext({ ...device });
  const page = await context.newPage();
  await page.goto(SITE + '?utm_source=instagram&utm_campaign=test');
  if (consent) await page.click(`[data-consent="${consent}"]`);
  return page;
}
async function fill(page, { name, email }) {
  await page.locator('#liste-attente').scrollIntoViewIfNeeded();
  await page.fill('#wl-first-name', name);
  await page.fill('#wl-email', email);
  await page.waitForTimeout(1600); // le piège à robots ignore les envois instantanés
}

try {
  await run('nouvelle adresse, sur iPhone : inscrite dans le segment de la liste d\'attente', async () => {
    const page = await open(devices['iPhone 14'], { consent: 'granted' });
    await fill(page, { name: 'Ada', email: 'ada.nouvelle@example.com' });
    await page.fill('#wl-why', 'Apprendre à investir');
    await page.locator('.chip', { hasText: 'Investissement' }).click();
    await page.locator('.chip', { hasText: 'Foi et argent' }).click();
    await page.check('#wl-consent');
    await page.click('#waitlist-form button[type=submit]');
    await page.waitForSelector('#waitlist-success:not([hidden])');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/mobile-confirmation.png` });
    const sent = received.at(-1);
    assert.equal(sent.body.email, 'ada.nouvelle@example.com');
    assert.deepEqual(sent.body.segment_ids, ['6aff57b672e075c1f8c765ab', '6b007a1b44fffb391aa8bf90', '6b007a62dc59ba728808eaff']);
    assert.match(sent.auth, /^Basic /);
    const [row] = db("SELECT status, why, utm FROM waitlist_submissions WHERE email='ada.nouvelle@example.com'");
    assert.equal(row.status, 'synced');
    assert.equal(row.why, 'Apprendre à investir');
    assert.match(row.utm, /instagram/);
    await page.waitForTimeout(500);
    const events = db('SELECT name FROM events').map((e) => e.name);
    assert.ok(events.includes('pageview') && events.includes('signup'), `événements : ${events}`);
    await page.context().close();
  });

  await run('adresse déjà présente, sur Android : renvoyée à Flodesk (mise à jour)', async () => {
    const page = await open(devices['Pixel 7'], { consent: 'denied' });
    const before = received.length;
    await fill(page, { name: 'Ada', email: 'ada.nouvelle@example.com' });
    await page.check('#wl-consent');
    await page.click('#waitlist-form button[type=submit]');
    await page.waitForSelector('#waitlist-success:not([hidden])');
    assert.equal(received.length, before + 1);
    const rows = db("SELECT utm FROM waitlist_submissions WHERE email='ada.nouvelle@example.com' ORDER BY created_at");
    assert.equal(rows.length, 2);
    assert.equal(rows[1].utm, null, 'pas de source de trafic sans consentement');
    await page.context().close();
  });

  await run('faute volontaire : message clair, rien n\'est envoyé', async () => {
    const page = await open(devices['iPhone 14'], { consent: 'denied' });
    const before = received.length;
    await fill(page, { name: 'Ada', email: 'ada@gmial' });
    await page.check('#wl-consent');
    await page.click('#waitlist-form button[type=submit]');
    await page.waitForSelector('#err-email:not([hidden])');
    assert.equal(await page.getAttribute('#wl-email', 'aria-invalid'), 'true');
    await page.fill('#wl-email', 'ada@gmial.com');
    await page.locator('#wl-first-name').focus();
    assert.match(await page.textContent('#hint-email'), /ada@gmail\.com/);
    if (SHOTS) await page.locator('.form-card').screenshot({ path: `${SHOTS}/mobile-erreur.png` });
    assert.equal(received.length, before);
    await page.context().close();
  });

  await run('sans consentement à la mesure : aucun événement, aucun stockage avant le choix', async () => {
    const before = db('SELECT COUNT(*) AS n FROM events')[0].n;
    const page = await open(devices['Desktop Chrome']);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    assert.equal((await page.context().cookies()).length, 0);
    await page.click('[data-consent="denied"]');
    await page.mouse.wheel(0, 6000);
    await page.waitForTimeout(600);
    assert.equal(db('SELECT COUNT(*) AS n FROM events')[0].n, before);
    await page.context().close();
  });

  await run('Flodesk en panne : la visiteuse est confirmée, l\'inscription est conservée pour être rejouée', async () => {
    flodeskUp = false;
    const page = await open(devices['Desktop Chrome'], { consent: 'denied' });
    await fill(page, { name: 'Bea', email: 'bea.panne@example.com' });
    await page.check('#wl-consent');
    await page.click('#waitlist-form button[type=submit]');
    await page.waitForSelector('#waitlist-success:not([hidden])');
    const [row] = db("SELECT status, attempts, last_error FROM waitlist_submissions WHERE email='bea.panne@example.com'");
    assert.equal(row.status, 'failed');
    assert.equal(row.attempts, 1);
    flodeskUp = true;
    // On avance l'échéance puis on déclenche la tâche planifiée, comme le ferait Cloudflare toutes les 5 minutes.
    db("UPDATE waitlist_submissions SET next_attempt_at='2000-01-01T00:00:00Z' WHERE email='bea.panne@example.com'");
    await fetch(new URL('/cdn-cgi/handler/scheduled', SITE));
    await new Promise((r) => setTimeout(r, 800));
    const [after] = db("SELECT status, attempts FROM waitlist_submissions WHERE email='bea.panne@example.com'");
    assert.deepEqual(after, { status: 'synced', attempts: 2 });
    assert.equal(received.at(-1).body.email, 'bea.panne@example.com');
    await page.context().close();
  });

  await run('sans JavaScript : le formulaire classique fonctionne et mène à la page de remerciement', async () => {
    const context = await browser.newContext({ ...devices['iPhone 14'], javaScriptEnabled: false, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(SITE);
    await page.fill('#wl-first-name', 'Cléa');
    await page.fill('#wl-email', 'clea.sansjs@example.com');
    await page.check('#wl-consent');
    await page.click('#waitlist-form button[type=submit]');
    await page.waitForURL(/\/merci\/$/);
    assert.equal(received.at(-1).body.email, 'clea.sansjs@example.com');
    await context.close();
  });

  await run('/circle redirige vers la page', async () => {
    const res = await fetch(new URL('/circle', SITE), { redirect: 'manual' });
    assert.equal(res.status, 301);
    assert.equal(new URL(res.headers.get('location')).pathname, '/the-legacy-circle/');
  });

  await run('page inconnue : erreur 404 habillée', async () => {
    const res = await fetch(new URL('/the-legacy-circle/nexiste-pas/', SITE));
    assert.equal(res.status, 404);
    assert.match(await res.text(), /Cette page n'existe pas/);
  });
} finally {
  await browser.close();
  mock.close();
}
