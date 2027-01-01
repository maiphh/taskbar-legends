/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/chest-choice-clarity';
const port = process.env.SHOT_PORT ?? '5196';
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
    const font = getComputedStyle(document.querySelector('.px-chest-card, .px-chest-alert, .hero-book') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .px-chest-alert span, .px-chest-stage, .px-chest-salvage')) {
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

async function seedPendingChests(page) {
  await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { gearTemplateId, itemId } = await import('/src/core/model.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 10;
    state.progress = { kind: 'PUSHING', stage: 11 };
    state.gold = 2500;
    const makeGear = (slot, rarity, stats, dropStage = 10, level = 0) => ({
      id: itemId(state.seed, state.nextGearId++),
      templateId: gearTemplateId(slot, rarity),
      tradeable: false,
      acquiredAt: { tick: state.tick, source: 'drop' },
      slot,
      rarity,
      dropStage,
      level,
      spent: 0,
      stats: { hp: 0, atk: 0, def: 0, hpPct: 0, atkPct: 0, speedPct: 0, critChance: 0, critDamage: 0, ...stats },
    });
    // Ensure every party hero wears a solid charm so the sidegrade charm reads as "Stash / sidegrade".
    for (const heroId of state.partyIds) {
      const hero = state.roster.find(entry => entry.id === heroId);
      if (!hero) continue;
      const charm = makeGear('charm', 'epic', { atkPct: 0.18, speedPct: 0.12 }, 10, 2);
      state.inventory.push(charm);
      hero.equipment.charm = charm.id;
    }
    const pair1 = [
      makeGear('weapon', 'epic', { atk: 210 }, 10, 0),
      makeGear('charm', 'rare', { critChance: 0.06, critDamage: 0.12 }, 10, 0),
    ];
    const pair2 = [
      makeGear('armor', 'epic', { hp: 360, def: 32 }, 10, 0),
      makeGear('weapon', 'rare', { atk: 90 }, 10, 0),
    ];
    state.pendingChoice = [pair1, pair2];
    game.load(state);
  });
}

async function shoot(page, name) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await audit(page, name);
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

    await seedPendingChests(page);
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);

    // 1. Home with pending chest alert + blue Heroes nav pip.
    await page.locator('.px-chest-alert').waitFor();
    await page.getByText('Chest waiting (2) — Pick 1 of 2').waitFor();
    await page.locator('nav [data-tab="heroes"] .px-pip[data-pip="blue"]').waitFor();
    await shoot(page, `home-pending-chest-${width}`);

    // Verify one-click jump from Home alert into Heroes -> Stash updates nav tab too.
    await page.locator('[data-control="home-open-chests"]').click();
    await page.locator('nav [data-tab="heroes"][aria-current="page"]').waitFor();
    await page.locator('.px-chest-card').first().waitFor();

    // 2. Heroes -> Items screen with badged Bag button + zero pane scroll.
    await page.locator('nav [data-tab="heroes"]').click();
    await page.locator('[data-control="hero-stash"] .px-pip[data-pip="blue"]').waitFor();
    const bagText = await page.locator('[data-control="hero-stash"]').textContent();
    assert.ok(bagText?.includes('2 chests'), `Expected Bag button to mention 2 chests, got: ${bagText}`);
    await shoot(page, `heroes-items-badge-${width}`);

    // 3. Click Bag button to open Stash with upgraded Pick-1-of-2 cards.
    await page.locator('[data-control="hero-stash"]').click();
    await page.locator('.px-chest-card').first().waitFor();
    assert.equal(await page.locator('.px-chest-card').count(), 2, 'Expected 2 chest choice cards');
    assert.equal(await page.locator('.px-chest-card .px-primary').count(), 1, 'Expected exactly 1 primary Keep button');
    await page.getByText('1 more waiting').waitFor();
    await page.getByText('Stage 1-10').first().waitFor();
    await page.getByText(/Other salvages \+/).first().waitFor();
    await shoot(page, `stash-chest-choice-${width}`);

    // 4. Pick both waiting chests and verify reward toast, clean clear, focus retention, and reverted gold pip.
    await page.locator('[data-action="choose-0"]').click();
    await page.locator('.px-chest .px-muted').waitFor({ state: 'detached' });
    await page.locator('[data-action="choose-0"]').click();
    await page.locator('.px-chest').waitFor({ state: 'detached' });
    await page.locator('.px-reward-toast:not([hidden])').waitFor();
    await page.locator('nav [data-tab="heroes"] .px-pip[data-pip="gold"]').waitFor();
    const focusValid = await page.evaluate(() => {
      const root = document.querySelector('#management');
      return document.activeElement !== document.body && !!root?.contains(document.activeElement);
    });
    assert.ok(focusValid, `Expected focus to stay inside #management after resolving final chest at ${width}`);
    await shoot(page, `stash-after-pick-${width}`);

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
console.log('chest-choice shots ok');
