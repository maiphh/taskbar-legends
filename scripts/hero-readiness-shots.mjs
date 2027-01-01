/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/hero-readiness-pips';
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

async function seed(page) {
  await page.evaluate(async () => {
    const { CONFIG } = await import('/src/config.ts');
    const { createState } = await import('/src/core/game.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { emptyRunes, gearTemplateId, itemId } = await import('/src/core/model.ts');
    const { runeId } = await import('/src/core/runes.ts');

    const game = window.__game;
    await game.whenReady();
    game.pause();

    const state = createState(7, { starterGear: false });
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = CONFIG.runes.unlockStage;
    state.progress = { kind: 'PUSHING', stage: CONFIG.runes.unlockStage + 1 };
    state.gold = 25000;
    state.materials.rations = { basic: 4, fine: 1, rich: 0 };
    state.materials.tomes = 2;
    delete state.pendingChoice;

    const mkGear = (slot, stats, rarity = 'common', level = 0) => ({
      id: itemId(state.seed, state.nextGearId++),
      templateId: gearTemplateId(slot, rarity),
      tradeable: false,
      slot,
      rarity,
      level,
      dropStage: 1,
      stats: { hp: 0, atk: 0, def: 0, hpPct: 0, atkPct: 0, speedPct: 0, critChance: 0, critDamage: 0, ...stats },
      acquiredAt: { tick: 0, source: 'drop' },
      spent: 0,
    });
    const mkRune = (slot, set, stat, value, rarity = 'rare') => {
      const validStat = stat ?? Object.keys(CONFIG.runes.mainBySlot[String(slot)])[0];
      return {
        id: runeId(state.seed, state.nextRuneId++),
        set,
        slot,
        rarity,
        level: 0,
        main: { stat: validStat, value },
        subs: [],
        locked: false,
        dropStage: 10,
        spent: 0,
      };
    };

    // Ensure bench heroes exist: fw (evolvable with Stone), ew2 & hu1 (quiet bench heroes without Stones).
    for (const id of ['fw', 'ew2', 'hu1']) {
      if (!state.roster.some(h => h.id === id)) {
        state.roster.push({ id, level: 4, xp: 0, evolve: 0, stones: 0, skillRank: 0, equipment: blankEquipment(), runes: emptyRunes() });
      }
    }

    const front = state.roster.find(h => h.id === state.partyIds[0]);
    const middle = state.roster.find(h => h.id === state.partyIds[1]);
    const rear = state.roster.find(h => h.id === state.partyIds[2]);
    const benchEvolve = state.roster.find(h => h.id === 'fw');
    const benchQuiet1 = state.roster.find(h => h.id === 'ew2');
    const benchQuiet2 = state.roster.find(h => h.id === 'hu1');

    // Front party hero: ALL 5 sub-tabs ready (Items, Runes, Skills, Level Up, Evolve).
    front.level = 5;
    front.evolve = 1;
    front.stones = 1;
    front.skillRank = 0;

    // Middle party hero: Level Up + Skills + Gear + Runes ready.
    middle.level = 5;
    middle.evolve = 0;
    middle.stones = 0;
    middle.skillRank = 0;

    // Rear party hero (Priest): maxed and fully geared/runed so it stays pip-free for visual contrast.
    rear.level = CONFIG.growth.levelCap;
    rear.evolve = 6;
    rear.stones = 0;
    rear.skillRank = CONFIG.skillTomes.ranks.length;
    for (const slot of ['weapon', 'armor', 'charm']) {
      const top = mkGear(slot, { atk: 300, hp: 1200, def: 120 }, 'legendary', CONFIG.gear.upgrade.maxLevel);
      state.inventory.push(top);
      rear.equipment[slot] = top.id;
    }
    rear.runes = [1, 2, 3, 4, 5, 6].map(slot => {
      const validStat = Object.keys(CONFIG.runes.mainBySlot[String(slot)])[0];
      const val = validStat.endsWith('Pct') || validStat.startsWith('crit') ? 0.5 : 180;
      const r = mkRune(slot, 'might', validStat, val, 'legendary');
      state.runes.push(r);
      return r.id;
    });

    // Free gear and free rune for front/middle/bench upgrades.
    state.inventory.push(mkGear('weapon', { atk: 45 }, 'epic', 0));
    state.runes.push(mkRune(1, 'might', 'atk', 30, 'epic'));

    // Bench hero fw has 1 Stone -> shows card pip; ew2 & hu1 have 0 Stones -> stay pip-free!
    benchEvolve.stones = 1;
    benchEvolve.level = 6;
    benchQuiet1.stones = 0;
    benchQuiet2.stones = 0;

    game.load(state);
  });
}

async function audit(page, name, mode) {
  const report = await page.evaluate(kind => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.hero-book, .px-home-layout') ?? root).fontFamily;
    const rootBox = root.getBoundingClientRect();
    const problems = [];

    const inside = (outer, inner, tol = 1) =>
      inner.left >= outer.left - tol && inner.top >= outer.top - tol && inner.right <= outer.right + tol && inner.bottom <= outer.bottom + tol;
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

    // 1. Check all visible .px-pip elements stay inside their host element and #management.
    const pips = [...root.querySelectorAll('.px-pip')];
    if (!pips.length) problems.push('no visible pips');
    for (const pip of pips) {
      const rect = pip.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) { problems.push('tiny pip'); continue; }
      const host = pip.parentElement;
      const hostBox = host.getBoundingClientRect();
      if (!inside(rootBox, rect)) problems.push(`pip outside root (${host.className})`);
      if (!inside(hostBox, rect)) problems.push(`pip overflows host (${host.className})`);
      if (pip.getAttribute('aria-hidden') !== 'true') problems.push(`pip missing aria-hidden (${host.className})`);
    }

    // 2. Check .profile-nav buttons, .profile-nav h2, and .roster-ready-toggle.
    for (const btn of root.querySelectorAll('.profile-nav button, .roster-ready-toggle')) {
      const rect = btn.getBoundingClientRect();
      const parentBox = btn.parentElement.getBoundingClientRect();
      if (!inside(rootBox, rect)) problems.push(`control outside root ${btn.dataset.control}`);
      if (!inside(parentBox, rect, 2)) problems.push(`control overflows parent ${btn.dataset.control}`);
      const label = btn.querySelector('.px-btn-label');
      if (label && label.scrollWidth > label.clientWidth + 2 && getComputedStyle(label).overflowX !== 'visible') {
        problems.push(`control label clipped ${btn.dataset.control}`);
      }
    }
    const profileHeading = root.querySelector('.profile-nav h2');
    if (profileHeading && profileHeading.scrollWidth > profileHeading.clientWidth + 2) {
      problems.push(`profile h2 clipped: ${profileHeading.textContent}`);
    }

    // 3. Mode-specific overlap & anti-noise assertions.
    if (kind === 'home') {
      for (const card of root.querySelectorAll('.px-home-hero')) {
        const pip = card.querySelector('.px-pip');
        const slotLabel = card.querySelector('span:first-child');
        if (pip && slotLabel) {
          // Compare pip against the actual text range of FRONT/MIDDLE/REAR.
          const range = document.createRange();
          range.selectNodeContents(slotLabel);
          if (overlaps(pip.getBoundingClientRect(), range.getBoundingClientRect())) {
            problems.push(`home pip overlaps ${slotLabel.textContent}`);
          }
        }
      }
    }
    if (kind === 'heroes' || kind === 'ready') {
      for (const card of root.querySelectorAll('.hero-card[data-hero]')) {
        const scene = card.querySelector('.card-scene');
        const pip = scene?.querySelector('.px-pip');
        if (!pip) continue;
        const pipRect = pip.getBoundingClientRect();
        for (const badge of scene.querySelectorAll('small, i:not(.px-pip)')) {
          if (overlaps(pipRect, badge.getBoundingClientRect())) {
            problems.push(`card pip overlaps badge ${badge.textContent} on ${card.dataset.hero}`);
          }
        }
      }
    }
    if (kind === 'heroes') {
      if (root.querySelector('[data-hero="ew2"] .px-pip')) problems.push('bench hero ew2 without stones should not have pip');
      if (root.querySelector('[data-hero="hu1"] .px-pip')) problems.push('bench hero hu1 without stones should not have pip');
      if (!root.querySelector('[data-hero="fw"] .px-pip')) problems.push('bench hero fw with stone should have pip');
    }
    if (kind === 'ready') {
      if (root.querySelector('[data-hero-ready-filter]')?.getAttribute('aria-pressed') !== 'true') problems.push('ready filter not pressed');
      if (root.querySelectorAll('.hero-card.locked-card').length > 0) problems.push('locked cards visible under ready filter');
    }

    const broken = [...root.querySelectorAll('img')].filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src'));
    return { font, problems, broken, preset: root.dataset.preset, pipCount: pips.length };
  }, mode);

  console.log(`AUDIT ${name} preset=${report.preset} pips=${report.pipCount} font=${report.font}`);
  if (!report.font.includes('Galmuri11')) failures.push(`${name} font ${report.font}`);
  if (report.broken.length) failures.push(`${name} broken ${report.broken.join(',')}`);
  if (report.problems.length) {
    console.log(`AUDIT ${name} ${report.problems.join(' | ')}`);
    failures.push(`${name} ${report.problems.join(' | ')}`);
  }
}

async function shoot(page, name, mode) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await audit(page, name, mode);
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

    await seed(page);

    // 1. Home tab with party readiness pips and Heroes nav pip.
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('.px-home-hero .px-pip').first().waitFor();
    await shoot(page, `home-pips-${width}`, 'home');

    // 2. Heroes tab showing all 5 active sub-tab pips, cycle buttons, Ready (N) toggle, and bench-scoped roster pips.
    await page.locator('nav [data-tab="heroes"]').click();
    await page.locator('#hero-tab-evolve .px-pip').waitFor();
    await page.locator('[data-hero-ready-filter]').waitFor();
    await shoot(page, `heroes-pips-${width}`, 'heroes');

    // 3. Heroes tab with Ready filter active and cycled to Fantasy Warrior (longest name, evolvable bench hero).
    await page.locator('[data-hero-ready-filter]').click();
    await page.locator('[data-hero-ready-filter][aria-pressed="true"]').waitFor();
    await page.locator('[data-control="hero-prev"]').click();
    await page.locator('.profile-nav h2', { hasText: 'Fantasy Warrior' }).waitFor();
    await shoot(page, `heroes-ready-filter-${width}`, 'ready');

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
console.log('hero-readiness-pips shots ok');
