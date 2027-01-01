/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/quest-claim-all-menu-pip';
const port = process.env.SHOT_PORT ?? '5195';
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
  await page.waitForTimeout(250);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.journal, .level-up, .evolve-screen, .hero-book') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, strong, li, dt, dd')) {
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
    const app = document.getElementById('app').getBoundingClientRect();
    for (const id of ['goal-chip', 'compact-speed-button', 'compact-menu-button']) {
      const el = document.getElementById(id); if (!el || el.hidden) continue;
      const rect = el.getBoundingClientRect();
      if (rect.right > app.right + 1 || rect.bottom > app.bottom + 1 || rect.left < app.left - 1 || rect.top < app.top - 1) problems.push(`outside ${id}`);
      if (!getComputedStyle(el).fontFamily.includes('Galmuri11')) problems.push(`font ${id}`);
    }
    const menuBtn = document.getElementById('compact-menu-button');
    if (menuBtn.textContent !== 'Menu') problems.push(`menu text changed: ${menuBtn.textContent}`);
    const speed = document.getElementById('compact-speed-button');
    const a = speed.getBoundingClientRect(), b = menuBtn.getBoundingClientRect();
    if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) problems.push('speed overlaps menu');
    const chip = document.getElementById('goal-chip'), menu = document.getElementById('compact-menu-bar');
    if (chip && !chip.hidden) {
      const c = chip.getBoundingClientRect(), m = menu.getBoundingClientRect();
      if (c.left < m.right && c.right > m.left && c.top < m.bottom && c.bottom > m.top) problems.push('chip overlaps menu');
    }
    return problems;
  });
  console.log(`LANE ${name} ${report.join(' | ') || 'ok'}`);
  if (report.length) failures.push(`${name} ${report.join(' | ')}`);
}

const freeze = page => page.evaluate(() => window.__management.freezeAnimation(true));

async function loadScenario(page, scenario) {
  await page.evaluate(async kind => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest, utcDay } = await import('/src/core/quests.ts');
    const { gearTemplateId, itemId } = await import('/src/core/model.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    const today = utcDay(Date.now());
    state.quests.day = today;

    if (kind === 'newbie-claim-all') {
      // Walkthrough at step 5 ('claim'): 3 Claim rows (battle, summon, equip) + formation/journal claimed,
      // plus In progress rows (graduate, claim, levelUp, evolve). Also 1 ready Daily quest + 1/3 clears.
      state.quests.step = 5;
      state.quests.skipped = [];
      state.quests.claimed = ['formation', 'journal'];
      state.stats.clears = 1;
      state.quests.daily = { clears: 1, halls: 0, upgrades: 0, summons: 1 };
    } else if (kind === 'newbie-all-five-currencies') {
      // All 9 Newbie quests ready (including graduate -> Elite tickets) so Claim all toast has all 5 currencies.
      state.quests.step = 8;
      state.quests.skipped = [];
      state.quests.claimed = [];
      state.stats.clears = 1;
    } else if (kind === 'daily-progress') {
      skipGuide(state, 0, true);
      claimQuest(state, 'graduate', today);
      state.quests.daily = { clears: 1, halls: 0, upgrades: 0, summons: 1 };
      state.stats.clears = 1;
    } else if (kind === 'compact-empty') {
      skipGuide(state, 0, true);
      claimQuest(state, 'graduate', today);
      state.tickets = 0;
      state.eliteTickets = 0;
      state.gold = 50000;
    } else if (kind === 'compact-gold') {
      skipGuide(state, 0, true);
      claimQuest(state, 'graduate', today);
      state.tickets = 1;
      state.eliteTickets = 0;
      state.quests.daily = { clears: 3, halls: 0, upgrades: 0, summons: 1 };
      const priest = state.roster.find(hero => hero.id === 'priest');
      priest.stones = 1;
      state.gold = 4200;
    } else if (kind === 'compact-blue') {
      skipGuide(state, 0, true);
      claimQuest(state, 'graduate', today);
      state.tickets = 1;
      state.eliteTickets = 0;
      const mkGear = serial => ({
        id: itemId(state.seed, serial),
        templateId: gearTemplateId('weapon', 'rare'),
        tradeable: false,
        acquiredAt: { tick: 0, source: 'drop' },
        slot: 'weapon',
        rarity: 'rare',
        dropStage: 1,
        level: 0,
        spent: 0,
        stats: { hp: 0, atk: 6, def: 0, hpPct: 0, atkPct: 0, speedPct: 0 },
      });
      state.pendingChoice = [[mkGear(state.nextGearId++), mkGear(state.nextGearId++)]];
    }
    game.load(state);
  }, scenario);
}

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. Quests -> Newbie with 3 claimable steps + In progress rows (graduate, claim, levelUp, evolve)
    await loadScenario(page, 'newbie-claim-all');
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('[data-tab="quests"]').first().click();
    await page.locator('[data-claim-all="Newbie"]').waitFor();
    // Verify group tabs show ready counts and gold pips
    const tabTexts = await page.locator('.journal-index [data-quest-group]').allTextContents();
    assert.deepEqual(tabTexts, ['Newbie (3)', 'Daily (1)', 'Milestones']);
    // Verify sorted order (Claim pinned before In progress before Claimed)
    const statuses = await page.locator('.quest-row').evaluateAll(rows => rows.map(row => row.getAttribute('data-status')));
    assert.deepEqual(statuses, ['Claim', 'Claim', 'Claim', 'In progress', 'In progress', 'In progress', 'In progress', 'Claimed', 'Claimed']);
    // Verify Go buttons exist on levelUp and evolve, and NOT on claim or graduate (at step 5 = claim)
    assert.equal(await page.locator('[data-quest-go="levelUp"]').count(), 1);
    assert.equal(await page.locator('[data-quest-go="evolve"]').count(), 1);
    assert.equal(await page.locator('[data-quest-go="claim"]').count(), 0);
    assert.equal(await page.locator('[data-quest-go="graduate"]').count(), 0);
    assert.equal(await page.locator('.px-quest-bar').count(), 9);
    await shoot(page, `quests-claim-all-${width}`);

    // 2. Click Claim all (3) -> fixed-point cascade also claims newly unlocked 'claim' (4 total!), shows combined toast, leaves 0 Claim rows
    await page.locator('[data-claim-all="Newbie"]').click();
    await page.locator('.px-reward-toast:not([hidden])').waitFor();
    const toastHeading = await page.locator('.px-reward-toast b').textContent();
    assert.equal(toastHeading, 'Claimed 4 rewards');
    assert.equal(await page.locator('[data-claim-all]').count(), 0);
    assert.equal(await page.locator('.quest-row[data-status="Claim"]').count(), 0);
    // Step advanced from 5 to 6 ('levelUp'), so graduate now shows Go!
    assert.equal(await page.locator('[data-quest-go="graduate"]').count(), 1);
    await shoot(page, `quests-claim-all-toast-${width}`);

    // Verify Go button navigation to Heroes -> Evolve
    await page.locator('[data-quest-go="evolve"]').click();
    await page.locator('.evolve-track').waitFor();

    // 3. Quests -> Daily progress (1 / 3 clears, ready summons, Go buttons on In progress rows)
    // Close and reopen management so any prior reward toast is cleared cleanly.
    await page.locator('[data-close]').first().click();
    await loadScenario(page, 'daily-progress');
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('[data-tab="quests"]').first().click();
    await page.locator('[data-quest-group="Daily"]').click();
    await page.locator('[data-claim-all="Daily"]').waitFor();
    assert.equal(await page.locator('[data-quest-go="clears"]').count(), 1);
    assert.equal(await page.locator('[data-quest-go="halls"]').count(), 1);
    assert.equal(await page.locator('[data-quest-go="upgrades"]').count(), 1);
    await shoot(page, `quests-daily-progress-${width}`);

    // Verify Go from Daily upgrades jumps to Heroes -> Items
    await page.locator('[data-quest-go="upgrades"]').click();
    await page.locator('#hero-tab-items[aria-selected="true"]').waitFor();

    // Verify all 5 currencies appear in toast without 4-item truncation
    await loadScenario(page, 'newbie-all-five-currencies');
    await page.locator('[data-tab="quests"]').first().click();
    await page.locator('[data-quest-group="Newbie"]').click();
    await page.locator('[data-claim-all="Newbie"]').click();
    await page.locator('.px-reward-toast:not([hidden])').waitFor();
    assert.equal(await page.locator('.px-reward-toast li').count(), 5);

    // Verify Menu button has aria-expanded="true" while management is open (hides pip via CSS)
    assert.equal(await page.locator('#compact-menu-button').getAttribute('aria-expanded'), 'true');
    await page.locator('[data-close]').first().click();
    assert.equal(await page.locator('#compact-menu-button').getAttribute('aria-expanded'), 'false');

    // 4. Compact Menu pip states: empty -> gold -> blue
    await loadScenario(page, 'compact-empty');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#compact-menu-button').getAttribute('data-pip'), null);
    assert.equal(await page.locator('#compact-menu-button').getAttribute('aria-label'), 'Menu');

    await loadScenario(page, 'compact-gold');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#compact-menu-button').getAttribute('data-pip'), 'gold');
    assert.equal(await page.locator('#compact-menu-button').getAttribute('aria-label'), 'Menu · 4 ready');
    await shootLane(page, `compact-menu-pip-${width}`, width);

    await loadScenario(page, 'compact-blue');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#compact-menu-button').getAttribute('data-pip'), 'blue');
    assert.equal(await page.locator('#compact-menu-button').getAttribute('aria-label'), 'Menu · 2 ready');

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
console.log('quest-claim-all-menu-pip shots ok');
