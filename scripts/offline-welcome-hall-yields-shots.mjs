/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/offline-welcome-hall-yields';
const port = process.env.SHOT_PORT ?? '5199';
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

async function auditManagement(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .px-badge, .camp-extra, .hall-forecast-gold, .hall-forecast-chip')) {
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
    for (const card of root.querySelectorAll('.px-home-offline, .hall-card, .hall-detail')) {
      if (card.scrollHeight > card.clientHeight + 2) problems.push(`card-overflow ${card.className} +${card.scrollHeight - card.clientHeight}px`);
    }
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

async function auditWelcome(page, name) {
  const report = await page.evaluate(() => {
    const errors = window.__game.getAssetErrors();
    const layout = window.__game.getLayout();
    const hits = window.__game.getHitRegions();
    const canvas = document.querySelector('#game');
    const app = document.querySelector('#app');
    const problems = [];
    if (errors.length) problems.push(`assets ${errors.join(',')}`);
    if (!canvas || canvas.getBoundingClientRect().height < 480) problems.push(`canvas-height ${canvas?.getBoundingClientRect().height}`);
    const welcomeSurface = document.querySelector('.pixel-surface[data-region="welcome"]');
    const collectBtn = document.querySelector('button[data-control="welcome-collect"]');
    const closeBtn = document.querySelector('button[data-control="welcome-close"]');
    if (!welcomeSurface) problems.push('missing-welcome-surface');
    if (!collectBtn) problems.push('missing-collect-btn');
    if (!closeBtn) problems.push('missing-close-btn');
    if (welcomeSurface && collectBtn) {
      const s = welcomeSurface.getBoundingClientRect();
      const c = collectBtn.getBoundingClientRect();
      if (c.bottom > s.bottom + 1 || c.top < s.top - 1 || c.left < s.left - 1 || c.right > s.right + 1) problems.push('collect-outside-panel');
    }
    return { problems, canvasH: canvas?.getBoundingClientRect().height ?? 0, appW: app?.getBoundingClientRect().width ?? 0, hitsCount: hits.length, layout };
  });
  console.log(`WELCOME ${name} appW=${report.appW} canvasH=${report.canvasH} ${report.problems.join(' | ') || 'ok'}`);
  if (report.problems.length) failures.push(`${name} ${report.problems.join(' | ')}`);
}

/** Seed a deterministic progressed account with earned Campaign + Hall proofs. */
async function seedAccount(page, config) {
  await page.evaluate(async opts => {
    const { createState, input, step } = await import('/src/core/game.ts');
    const { beginEncounter } = await import('/src/core/combat.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { ticksForSeconds } = await import('/src/config.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    game.setV14Rules(opts.v14Rules ?? []);

    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 20;
    state.gold = 240_000;
    for (const hero of state.roster) { hero.level = 35; hero.evolve = 6; }

    // Earn a Campaign farm proof on stage 2-10 so vs Campaign comparisons are measured.
    state.progress = { kind: 'COMPLETE', stage: 20 };
    beginEncounter(state);
    step(state, ticksForSeconds(60));

    // Earn requested Hall floors cleanly.
    for (const [hall, maxFloor] of Object.entries(opts.clearFloors ?? {})) {
      for (let floor = 1; floor <= maxFloor; floor += 1) {
        input(state, { type: 'pinHall', hall, floor });
        for (let i = 0; i < ticksForSeconds(45) && !state.halls.best[hall][floor - 1]; i += 1) step(state);
      }
    }

    // Set final active destination.
    if (opts.pin) {
      input(state, { type: 'pinHall', hall: opts.pin.hall, floor: opts.pin.floor });
    } else {
      input(state, { type: 'unpinHall' });
    }

    game.load(state);
  }, config);
}

async function shootManagement(page, name) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await auditManagement(page, name);
}

async function shootWelcome(page, name) {
  await settle(page);
  await page.locator('#app').screenshot({ path: `${out}/${name}.png` });
  await auditWelcome(page, name);
}

const freeze = page => page.evaluate(() => window.__management.freezeAnimation(true));

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(w => {
      localStorage.clear();
      localStorage.setItem('taskbar-legends:compact-window:v1', JSON.stringify({
        version: 1, sourceWidth: w, sourceHeight: 160, zoom: 1, placement: 'free', anchorX: 1, anchorY: 1,
      }));
    }, width);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. Welcome Back after 8h on pinned Hall of Embers F8 with offlineTickets enabled.
    await seedAccount(page, {
      v14Rules: ['offlineTickets'],
      clearFloors: { embers: 8 },
      pin: { hall: 'embers', floor: 8 },
    });
    await page.evaluate(() => {
      window.__game.freezeClock(0);
      window.__game.away(8 * 3_600_000);
      window.__game.freezeClock(10_000);
    });
    await shootWelcome(page, `welcome-embers-runes-${width}`);
    await page.locator('button[data-control="welcome-collect"]').click();
    await page.waitForTimeout(100);

    // 2. Welcome Back after 8h on pinned Hall of Hexes F4.
    await seedAccount(page, {
      v14Rules: [],
      clearFloors: { hexes: 4 },
      pin: { hall: 'hexes', floor: 4 },
    });
    await page.evaluate(() => {
      window.__game.freezeClock(0);
      window.__game.away(8 * 3_600_000);
      window.__game.freezeClock(10_000);
    });
    await shootWelcome(page, `welcome-hexes-tomes-${width}`);
    await page.locator('button[data-control="welcome-collect"]').click();
    await page.waitForTimeout(100);

    // 3. Home Offline Progress card with earned proof on pinned Embers F5 (+ Hexes floors cleared for next shots).
    await seedAccount(page, {
      v14Rules: [],
      clearFloors: { embers: 5, hexes: 4 },
      pin: { hall: 'embers', floor: 5 },
    });
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('.px-home-offline .camp-extras').waitFor();
    await shootManagement(page, `home-offline-telemetry-${width}`);

    // 4. Stages -> Reliquary Halls overview with per-hall hourly yield summaries.
    await page.locator('[data-tab="stages"]').first().click();
    await page.locator('[data-hall-page="overview"]').click();
    await page.locator('.hall-card-forecast').first().waitFor();
    await shootManagement(page, `halls-overview-yields-${width}`);

    // 5. Reliquary Halls -> Hall of Embers floor detail (cleared floor 5 selected) showing forecast + vs Campaign.
    await page.locator('[data-hall-page="embers"]').click();
    await page.locator('[data-hall-floor="5"]').click();
    await page.locator('.hall-forecast').waitFor();
    await shootManagement(page, `halls-floor-forecast-${width}`);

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
console.log('offline-welcome-hall-yields shots ok');
