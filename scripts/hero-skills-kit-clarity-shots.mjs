/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/hero-skills-kit-clarity';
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
  await page.waitForTimeout(250);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.hero-skills, .star-confirm, .hero-book') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .kit-status-chip')) {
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
    const text = root.textContent ?? '';
    if (text.includes('Retired in formation')) problems.push('retired-copy');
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

async function seed(page, scenario) {
  await page.evaluate(async mode => {
    const { CONFIG } = await import('/src/config.ts');
    const { createState } = await import('/src/core/game.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    const { spawnParty } = await import('/src/core/combat.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);

    const ensureHero = (id, level, evolve, skillRank) => {
      let hero = state.roster.find(h => h.id === id);
      if (!hero) {
        hero = {
          id,
          level,
          xp: 0,
          evolve,
          stones: 0,
          skillRank,
          equipment: blankEquipment(),
        };
        state.roster.push(hero);
      } else {
        hero.level = level;
        hero.evolve = evolve;
        hero.skillRank = skillRank;
      }
      return hero;
    };

    if (mode === 'guardian-e0') {
      state.highestCleared = 12;
      state.progress = { kind: 'PUSHING', stage: 13 };
      state.materials.tomes = 0;
      state.gold = 25000;
      ensureHero('mw2', 12, 0, 0);
    } else if (mode === 'cleave-e4') {
      state.highestCleared = 20;
      state.progress = { kind: 'COMPLETE', stage: 20 };
      state.halls.best.hexes = [30, 32];
      state.materials.tomes = 3;
      state.gold = 95000;
      ensureHero('mw2', 40, 2, 1);
      ensureHero('mw3', 42, 4, 2);
      ensureHero('priest', 40, 2, 1);
      state.partyIds = ['mw2', 'mw3', 'priest'];
      spawnParty(state);
    } else if (mode === 'support-e4') {
      state.highestCleared = 20;
      state.progress = { kind: 'COMPLETE', stage: 20 };
      state.halls.best.hexes = [30, 32];
      state.materials.tomes = 0;
      state.gold = 95000;
      ensureHero('mw2', 40, 2, 1);
      ensureHero('hu1', 40, 2, 1);
      ensureHero('ew3', 45, 4, 2);
      state.partyIds = ['mw2', 'hu1', 'ew3'];
      spawnParty(state);
    } else if (mode === 'all-18') {
      state.highestCleared = 20;
      state.progress = { kind: 'COMPLETE', stage: 20 };
      state.halls.best.hexes = [30];
      state.materials.tomes = 0;
      state.gold = 95000;
      for (const h of CONFIG.heroes) ensureHero(h.id, 40, 4, 2);
      spawnParty(state);
    }

    try {
      game.load(state);
    } catch (err) {
      throw new Error(`load(${mode}) failed: ${JSON.stringify(err?.issues ?? err?.message ?? err)}`, { cause: err });
    }
  }, scenario);
}

async function openHeroSkills(page, heroId) {
  await page.evaluate(() => window.__game.openPanel('heroes'));
  await page.evaluate(() => window.__management.freezeAnimation(true));
  const card = page.locator(`[data-control="hero-${heroId}"]`);
  await card.waitFor();
  await card.click();
  const skillsTab = page.locator('[data-control="open-skills"]');
  await skillsTab.waitFor();
  await skillsTab.click();
  await page.locator('.hero-skills').waitFor();
}

async function shoot(page, name) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await audit(page, name);
}

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. Starter tank mw2 at E0, Rank 0, 0 Tomes (Hexes locked)
    await seed(page, 'guardian-e0');
    await openHeroSkills(page, 'mw2');
    await page.getByText('Frontline Guard').waitFor();
    await page.locator('.kit-status-chip', { hasText: 'Shield 15%' }).waitFor();
    const lockedHexBtn = page.locator('[data-control="skill-jump-hexes"]');
    assert.equal(await lockedHexBtn.isDisabled(), true, 'Hexes shortcut should be disabled before stage 2-10');
    assert.match(await lockedHexBtn.textContent(), /Hexes \(Clear 2-10\)/);
    await shoot(page, `skills-e0-guardian-${width}`);

    // Verify Shard Altar jump navigates cleanly
    await page.locator('[data-control="skill-jump-altar"]').click();
    await page.getByRole('heading', { name: 'Shard Altar' }).waitFor();

    // 2. mw3 at E4, Rank 2, Tomes + gold available
    await seed(page, 'cleave-e4');
    await openHeroSkills(page, 'mw3');
    await page.getByText('Stun 1t').waitFor();
    await page.getByText('2 foes').waitFor();
    await shoot(page, `skills-e4-cleave-${width}`);

    // 4. Tome training confirmation modal for E4 mw3
    await page.locator('[data-control="skill-review"]').click();
    await page.getByRole('heading', { name: 'Train rank 3?' }).waitFor();
    await shoot(page, `skills-train-confirm-${width}`);
    await page.locator('[data-control="skill-cancel"]').click();

    // 3. ew3 at E4, Rank 2, 0 Tomes (Hexes unlocked)
    await seed(page, 'support-e4');
    await openHeroSkills(page, 'ew3');
    await page.getByText('ATK Down 28.8%').waitFor();
    await page.getByText('DEF Down 67.6%').waitFor();
    const unlockedHexBtn = page.locator('[data-control="skill-jump-hexes"]');
    assert.equal(await unlockedHexBtn.isDisabled(), false, 'Hexes shortcut should be enabled after clearing 2-10');
    await shoot(page, `skills-e4-support-${width}`);

    // Verify unlocked Hall of Hexes jump navigates cleanly
    await unlockedHexBtn.click();
    await page.getByText('Hall of Hexes').first().waitFor();

    // Audit all 18 heroes at E4 with 0 Tomes (tallest possible state) for zero overflow/clipping
    await seed(page, 'all-18');
    await page.evaluate(() => window.__game.openPanel('heroes'));
    await page.evaluate(() => window.__management.freezeAnimation(true));
    const allIds = await page.evaluate(async () => {
      const { CONFIG } = await import('/src/config.ts');
      return CONFIG.heroes.map(h => h.id);
    });
    for (const heroId of allIds) {
      await page.locator(`[data-control="hero-${heroId}"]`).click();
      await page.locator('[data-control="open-skills"]').click();
      await page.locator('.hero-skills').waitFor();
      await settle(page);
      await audit(page, `all18-${heroId}-${width}`);
    }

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
console.log('hero-skills-kit-clarity shots ok');
