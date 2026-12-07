/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/first-ten';
const port = process.env.SHOT_PORT ?? '5194';
const url = process.env.BASE_URL ?? `http://127.0.0.1:${port}/`;
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH ?? '/usr/bin/google-chrome';
assert.ok(chrome, 'CHROMIUM_EXECUTABLE_PATH is required');
await mkdir(out, { recursive: true });

let server;
if (!process.env.BASE_URL) {
  server = spawn('npx', ['vite', '--port', port, '--strictPort', '--host', '127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  server.stdout?.on('data', chunk => { log += chunk; });
  server.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) break;
    } catch { /* vite is still binding the port */ }
    if (server.exitCode !== null) throw new Error(`vite exited ${server.exitCode}: ${log}`);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const failures = [];

async function settle(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
  });
  await page.waitForTimeout(300);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.level-up, .evolve-screen, .hero-book') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd')) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const text = (el.textContent ?? '').trim().slice(0, 60);
      const scrolledAway = (node => {
        let parent = node.parentElement;
        while (parent && parent !== root) {
          const parentStyle = getComputedStyle(parent);
          if (/(auto|hidden|scroll)/.test(parentStyle.overflow + parentStyle.overflowX + parentStyle.overflowY)) {
            const parentBox = parent.getBoundingClientRect();
            if (rect.bottom < parentBox.top + 1 || rect.top > parentBox.bottom - 1 || rect.right < parentBox.left + 1 || rect.left > parentBox.right - 1) return true;
          }
          parent = parent.parentElement;
        }
        return false;
      })(el);
      if (!scrolledAway && (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1)) problems.push(`outside ${text}`);
      const style = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && style.overflowX !== 'visible' && style.overflow !== 'visible') problems.push(`clip ${text}`);
    }
    const pane = root.querySelector('.hero-pane');
    if (pane && pane.scrollHeight > pane.clientHeight + 8) problems.push(`pane-scroll ${pane.scrollHeight - pane.clientHeight}`);
    const broken = [...root.querySelectorAll('img')].filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src'));
    return { font, problems, broken, preset: root.dataset.preset };
  });
  console.log(`AUDIT ${name} preset=${report.preset} font=${report.font}`);
  if (!report.font.includes('Galmuri11')) failures.push(`${name} font ${report.font}`);
  if (report.broken.length) failures.push(`${name} broken ${report.broken.join(',')}`);
  if (report.problems.length) {
    console.log(`AUDIT ${name} ${report.problems.join(' | ')}`);
    failures.push(`${name} ${report.problems.join(' | ')}`);
  }
}


/** mode: 'new' (fresh walkthrough at `step`), 'evolve' (walkthrough done, an evolve is ready). */
async function seed(page, mode, step = 0) {
  await page.evaluate(async ([kind, guideStep]) => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    if (kind === 'new') { state.quests.step = guideStep; state.stats.clears = guideStep > 0 ? 1 : 0; }
    else {
      skipGuide(state, 0, true); claimQuest(state, 'graduate', 0);
      const priest = state.roster.find(hero => hero.id === 'priest');
      priest.stones = 1; priest.level = 8;
      state.gold = 4200; state.materials.rations = { basic: 3, fine: 0, rich: 0 };
    }
    game.load(state);
  }, [mode, step]);
}

async function shoot(page, name, audited = true) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  if (audited) await audit(page, name);
}
async function shootLane(page, name, width) {
  await settle(page);
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: 0, y: 0, width, height: 160 } });
  const report = await page.evaluate(() => {
    const problems = [];
    for (const id of ['goal-chip', 'compact-speed-button', 'compact-menu-button']) {
      const el = document.getElementById(id); if (!el || el.hidden) continue;
      const rect = el.getBoundingClientRect(), app = document.getElementById('app').getBoundingClientRect();
      if (rect.right > app.right + 1 || rect.bottom > app.bottom + 1 || rect.left < app.left - 1) problems.push(`outside ${id}`);
      if (getComputedStyle(el).fontFamily.indexOf('Galmuri11') < 0) problems.push(`font ${id}`);
    }
    const chip = document.getElementById('goal-chip'), menu = document.getElementById('compact-menu-bar');
    if (chip && !chip.hidden) { const a = chip.getBoundingClientRect(), b = menu.getBoundingClientRect(); if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) problems.push('chip overlaps menu'); }
    return problems;
  });
  console.log(`LANE ${name} ${report.join(' | ') || 'ok'}`);
  if (report.length) failures.push(`${name} ${report.join(' | ')}`);
}
const freeze = page => page.evaluate(() => window.__management.freezeAnimation(true));

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. Onboarding: step 3/8 points at the Recruit button.
    await seed(page, 'new', 2);
    await page.evaluate(() => window.__game.openPanel('recruit'));
    await freeze(page);
    await page.locator('.guide-hint:not([hidden])').waitFor();
    await page.getByText('Walkthrough · 3 / 8').waitFor();
    await shoot(page, `onboarding-step-${width}`);

    // 2. Reward feedback: claim the battle reward (+100 gold, +2 Basic Rations) from the journal.
    await page.locator('[data-tab="quests"]').first().click();
    await page.locator('[data-claim="battle"]').waitFor();
    await page.locator('[data-claim="battle"]').click();
    await page.locator('.px-reward-toast:not([hidden])').waitFor();
    await shoot(page, `reward-popup-${width}`);
    await page.locator('[data-close]').first().click();

    // 3. Next-goal banner after the walkthrough: an evolve is ready.
    await seed(page, 'evolve');
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('.px-goal:not([hidden])').waitFor();
    await page.getByText('Evolve Priest to E1').first().waitFor();
    await shoot(page, `goal-banner-${width}`);
    await page.locator('.px-goal').click();
    await page.locator('.evolve-track').waitFor();
    await shoot(page, `goal-banner-jump-${width}`);
    await page.locator('[data-close]').first().click();

    // 4. Compact lane: next-goal chip and the speed toggle at 2x and 3x.
    await seed(page, 'new', 0);
    await page.evaluate(() => window.__game.resume());
    await page.locator('#goal-chip:not([hidden])').waitFor();
    await page.locator('#compact-speed-button').click();
    await page.getByRole('button', { name: /Battle speed 2x/ }).waitFor();
    await page.evaluate(() => window.__game.pause());
    await shootLane(page, `speed-2x-lane-${width}`, width);
    await page.evaluate(() => window.__game.resume());
    await page.locator('#compact-speed-button').click();
    await page.getByRole('button', { name: /Battle speed 3x/ }).waitFor();
    await page.evaluate(() => window.__game.pause());
    await shootLane(page, `speed-3x-lane-${width}`, width);
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('.px-speed[data-speed="3"]').waitFor();
    await shoot(page, `speed-3x-header-${width}`);

    if (errors.length) failures.push(`${width} pageerror ${errors.join(' | ')}`);
    await context.close();
  }
} finally {
  await browser.close();
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill('SIGTERM'); }
  }
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('first-ten shots ok');
