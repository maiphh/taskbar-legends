/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/online';
const onlineUrl = process.env.ONLINE_URL ?? 'http://127.0.0.1:5176/';
const localUrl = process.env.LOCAL_URL ?? 'http://127.0.0.1:5177/';
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH;
assert.ok(chrome, 'CHROMIUM_EXECUTABLE_PATH is required');

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: chrome,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

function contextOptions(width, height) {
  return { viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' };
}

async function openPage(url, width, height) {
  const context = await browser.newContext(contextOptions(width, height));
  await context.addInitScript(() => localStorage.clear());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__game));
  await page.evaluate(async () => { await window.__game.whenReady(); });
  return { context, page, errors };
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await document.fonts.load('24px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
  });
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    const sync = root.querySelector('[data-sync]');
    if (sync && sync.scrollWidth > sync.clientWidth + 1) problems.push(`sync clipped ${sync.textContent}`);
    for (const el of root.querySelectorAll('.px-btn-label, h1, h2, h3, .online-detail, .online-connection, [data-account-status]')) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const text = (el.textContent ?? '').trim().slice(0, 64);
      if (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1) problems.push(`outside ${text}`);
      if ((el.classList.contains('px-btn-label') || el.classList.contains('online-detail') || el.classList.contains('online-connection')) && el.scrollWidth > el.clientWidth + 1) problems.push(`clip ${text}`);
    }
    return { font, problems, sync: sync?.textContent ?? '', phase: sync?.getAttribute('data-phase') ?? '' };
  });
  if (!report.font.includes('Galmuri11')) throw new Error(`${name} font is ${report.font}`);
  if (report.problems.length) console.log(name, report.problems.join(' | '));
  return report;
}

async function shoot(page, file, name, phase) {
  await settle(page);
  const root = page.locator('#management');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (phase) await waitPhase(page, phase, 25000);
    await root.screenshot({ path: `${out}/${file}` });
    const report = await audit(page, name);
    console.log(name, report.phase, report.sync);
    if (!phase || report.phase === phase) return report;
  }
  throw new Error(`${name} did not stay ${phase}`);
}

async function openSettings(page) {
  await page.evaluate(() => window.__game.openPanel('settings'));
  await page.locator('#management [aria-label="Account"]').waitFor();
}

async function dismissGuide(page) {
  // A sync bumps the authority revision before the view's 200ms poll, so the first click can be rejected.
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const done = await page.evaluate(() => {
      const box = document.querySelector('#management .guide-hint');
      return window.__game.getState().quests.step >= 7 && (!(box instanceof HTMLElement) || box.hidden);
    });
    if (done) return;
    const button = page.locator('#management [data-control="skip-guide"]');
    if (await button.isVisible().catch(() => false)) await button.click();
    await page.waitForTimeout(350);
  }
  throw new Error('walkthrough did not dismiss');
}

async function waitPhase(page, phase, timeout = 20000) {
  await page.waitForFunction(expected => document.querySelector('#management [data-sync]')?.getAttribute('data-phase') === expected, phase, { timeout });
}

async function waitGuest(page) {
  await openSettings(page);
  await page.waitForFunction(() => (document.querySelector('#management [data-account-status]')?.textContent ?? '').startsWith('Guest #'), null, { timeout: 40000 });
  // Pause so a live fight does not dirty the save between the confirming sync and the shot.
  await page.evaluate(() => window.__game.pause());
  // Finish any in-flight bootstrap sync before skipping, or that batch is replayed and the walkthrough returns.
  await page.locator('#management [data-online="sync"]').click();
  await waitPhase(page, 'synced');
  await dismissGuide(page);
  await page.locator('#management [data-online="sync"]').click();
  await waitPhase(page, 'synced');
  await page.waitForTimeout(1200);
  await waitPhase(page, 'synced');
  const kept = await page.evaluate(() => window.__game.getState().quests.step >= 7 && document.querySelector('#management .guide-hint')?.hidden === true);
  if (!kept) {
    await dismissGuide(page);
    await page.locator('#management [data-online="sync"]').click();
    await waitPhase(page, 'synced');
  }
  await page.locator('#management main').evaluate(node => { node.scrollTop = 0; });
  const guest = await page.locator('#management [data-account-status]').innerText();
  assert.match(guest, /^Guest #[0-9a-f]{8}$/i);
  return guest;
}

const wide = await openPage(onlineUrl, 1280, 720);
const guest = await waitGuest(wide.page);
console.log('guest', guest);
const accountText = await wide.page.locator('#management [aria-label="Account"]').innerText();
assert.match(accountText, /Create account/);
assert.match(accountText, /Sign in/);
assert.match(accountText, /Continue with Google/);
assert.match(accountText, /Last synced:/);
await shoot(wide.page, 'online-account-guest.png', 'account-guest', 'synced');

await wide.page.evaluate(() => window.__game.openPanel('home'));
await wide.page.locator('#management .online-home-chip').waitFor();
await wide.page.waitForFunction(() => document.querySelector('#management [data-sync]')?.textContent === 'Synced');
const home = await wide.page.locator('#management .online-home-chip').innerText();
assert.match(home, /Synced/);
assert.match(home, /Guest #/);
await shoot(wide.page, 'online-synced.png', 'synced', 'synced');

await wide.page.evaluate(draft => window.__game.debugFillLogin(draft), { email: 'hero@example.com', password: 'not-a-real-password', mode: 'sign-in' });
const email = wide.page.locator('#management [data-online-email]');
const password = wide.page.locator('#management [data-online-password]');
await email.waitFor();
await wide.page.locator('#management .online-login').getByRole('heading', { name: 'Sign in' }).waitFor();
await assert.equal(await email.inputValue(), 'hero@example.com');
assert.equal(await password.inputValue(), 'not-a-real-password');
assert.equal(await password.getAttribute('type'), 'password');
await shoot(wide.page, 'online-login-form.png', 'login');

await wide.page.locator('#management .online-login').press('Escape');
try {
  await wide.page.locator('#management .online-login').waitFor({ state: 'hidden', timeout: 3000 });
} catch {
  await wide.page.locator('#management [data-online="close-login"]').click();
  await wide.page.locator('#management .online-login').waitFor({ state: 'hidden' });
}
await wide.context.setOffline(true);
await wide.page.locator('#management [data-tab="settings"]').click();
await wide.page.locator('#management [data-online="sync"]').click();
await waitPhase(wide.page, 'offline', 45000);
await wide.page.locator('#management [data-tab="recruit"]').click();
await wide.page.locator('#management .px-footer .online-connection').filter({ hasText: 'Needs connection' }).waitFor();
await waitPhase(wide.page, 'offline', 45000);
assert.equal(await wide.page.locator('#management [data-action="pull-one"]').isDisabled(), true);
assert.equal(await wide.page.locator('#management [data-action="pull-ten"]').isDisabled(), true);
await wide.page.evaluate(async () => {
  const state = window.__game.getState();
  const hero = state.partyIds[0];
  const gear = state.inventory[0]?.id;
  await window.__management.openGear('enhance', hero, undefined, gear);
});
await wide.page.locator('#management .gear-enhance-screen .online-connection').filter({ hasText: 'Needs connection' }).waitFor();
assert.equal(await wide.page.locator('#management [data-action="enhance-one"]').isDisabled(), true);
await waitPhase(wide.page, 'offline', 45000);
await wide.page.locator('#management [data-action="enhance-back"]').click();
await wide.page.locator('#management [data-tab="recruit"]').click();
await wide.page.locator('#management .px-footer .online-connection').filter({ hasText: 'Needs connection' }).waitFor();
await waitPhase(wide.page, 'offline', 45000);
await shoot(wide.page, 'online-pending-offline.png', 'pending-offline', 'offline');
await wide.context.setOffline(false);

const conflict = await openPage(onlineUrl, 1280, 720);
await conflict.page.evaluate(() => window.__game.openPanel('home'));
await dismissGuide(conflict.page);
await conflict.page.evaluate(() => window.__game.debugConflict());
await conflict.page.locator('#management .online-conflict').waitFor();
const conflictText = await conflict.page.locator('#management .online-conflict').innerText();
assert.match(conflictText, /Progress conflict/);
assert.match(conflictText, /This device/);
assert.match(conflictText, /Cloud/);
assert.match(conflictText, /Keep this device/);
assert.match(conflictText, /Keep cloud/);
await shoot(conflict.page, 'online-conflict.png', 'conflict');

const local = await openPage(localUrl, 1280, 720);
await local.page.evaluate(() => window.__game.openPanel('settings'));
await dismissGuide(local.page);
await local.page.locator('#management [aria-label="Account"]').waitFor();
await local.page.waitForFunction(() => document.querySelector('#management [data-sync]')?.getAttribute('data-phase') === 'unconfigured');
const unconfigured = await local.page.locator('#management [aria-label="Account"]').innerText();
assert.match(unconfigured, /Server not configured - playing offline, progress saved on this device only/);
assert.equal(await local.page.locator('#management [data-sync]').innerText(), 'Server not configured');
await local.page.locator('#management main').evaluate(node => { node.scrollTop = 0; });
await shoot(local.page, 'online-not-configured.png', 'not-configured');

const narrow = await openPage(onlineUrl, 960, 640);
await waitGuest(narrow.page);
const narrowText = await narrow.page.locator('#management [aria-label="Account"]').innerText();
assert.match(narrowText, /Create account/);
assert.match(narrowText, /Continue with Google/);
await shoot(narrow.page, 'online-account-960.png', 'account-960', 'synced');

const pageErrors = [...wide.errors, ...conflict.errors, ...local.errors, ...narrow.errors].filter(message => !/Failed to fetch|NetworkError|net::ERR_/.test(message));
if (pageErrors.length) throw new Error(pageErrors.join('\n'));
await browser.close();
console.log('shots written');
