/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/live-levelup-guide-alerts';
const port = process.env.SHOT_PORT ?? '5197';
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

async function settle(page, waitMs = 300) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await document.fonts.load('700 16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img, #reward-toast img')].map(img => img.decode().catch(() => undefined)));
  });
  await page.waitForTimeout(waitMs);
}

async function auditManagement(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.hero-guide-bar, .level-up, .hero-book') ?? root).fontFamily;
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
    const bar = root.querySelector('.hero-guide-bar');
    const heading = root.querySelector('.book-heading');
    const detail = root.querySelector('.hero-detail');
    if (bar && heading && detail) {
      const br = bar.getBoundingClientRect(), hr = heading.getBoundingClientRect(), dr = detail.getBoundingClientRect();
      if (br.top < hr.bottom - 1) problems.push('guide-bar overlaps heading');
      if (br.bottom > dr.top + 1) problems.push('guide-bar overlaps detail');
      if (getComputedStyle(bar).fontFamily.indexOf('Galmuri11') < 0) problems.push('guide-bar font');
    }
    const floatingGuide = root.querySelector('.guide-hint');
    if (floatingGuide && !floatingGuide.hidden) problems.push('floating guide-hint still visible on Heroes');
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

async function auditLane(page, name) {
  const report = await page.evaluate(() => {
    const problems = [];
    const app = document.getElementById('app').getBoundingClientRect();
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    for (const id of ['goal-chip', 'reward-toast', 'compact-speed-button', 'compact-menu-button']) {
      const el = document.getElementById(id);
      if (!el || el.hidden) continue;
      const rect = el.getBoundingClientRect();
      if (rect.right > app.right + 1 || rect.bottom > app.bottom + 1 || rect.left < app.left - 1 || rect.top < app.top - 1) problems.push(`outside ${id}`);
      if (getComputedStyle(el).fontFamily.indexOf('Galmuri11') < 0) problems.push(`font ${id}`);
    }
    const toast = document.getElementById('reward-toast');
    const chip = document.getElementById('goal-chip');
    const menu = document.getElementById('compact-menu-bar');
    if (toast && !toast.hidden) {
      const tr = toast.getBoundingClientRect();
      if (menu && !menu.hidden && overlaps(tr, menu.getBoundingClientRect())) problems.push('reward-toast overlaps menu');
      if (chip && !chip.hidden && overlaps(tr, chip.getBoundingClientRect())) problems.push('reward-toast overlaps goal-chip');
      const broken = [...toast.querySelectorAll('img')].filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src'));
      if (broken.length) problems.push(`broken toast img ${broken.join(',')}`);
    }
    return problems;
  });
  console.log(`LANE ${name} ${report.join(' | ') || 'ok'}`);
  if (report.length) failures.push(`${name} ${report.join(' | ')}`);
}

async function shootManagement(page, name) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await auditManagement(page, name);
}

async function shootLane(page, name, width) {
  await settle(page, 180);
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: 0, y: 0, width, height: 160 } });
  await auditLane(page, name);
}

const freeze = page => page.evaluate(() => window.__management.freezeAnimation(true));

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    // 1. Battlefield level-up callouts + golden sparkle burst (requires reducedMotion: 'no-preference').
    {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'no-preference' });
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

      const levelUpResult = await page.evaluate(async () => {
        const { createState } = await import('/src/core/game.ts');
        const { CONFIG } = await import('/src/config.ts');
        const { skipGuide } = await import('/src/core/quests.ts');
        const game = window.__game;
        await game.whenReady();
        game.pause();
        const state = createState(7);
        skipGuide(state, 0, true);
        const need = Math.round(CONFIG.growth.xpToNext.a * 1 ** CONFIG.growth.xpToNext.p);
        for (const id of state.partyIds) {
          const hero = state.roster.find(h => h.id === id);
          if (hero) hero.xp = Math.max(0, need - 1);
        }
        game.load(state);
        let leveledTick = -1;
        let leveledCount = 0;
        for (let i = 0; i < 600; i++) {
          const next = game.step(1);
          const xpEvent = [...next.events].reverse().find(ev => ev.data.type === 'xp' && ev.data.levels?.length);
          if (xpEvent && xpEvent.tick === next.tick) {
            leveledTick = next.tick;
            leveledCount = xpEvent.data.levels.length;
            break;
          }
        }
        // Step 2 ticks further so sparkles bloom & LV 2! rises crisply above hero heads.
        if (leveledTick >= 0) game.step(2);
        return { leveledTick, leveledCount };
      });
      assert.ok(levelUpResult.leveledTick >= 0 && levelUpResult.leveledCount >= 1, `Expected live combat level-up at ${width}`);
      await shootLane(page, `battle-levelup-${width}`, width);
      if (errors.length) failures.push(`${width} battle-levelup pageerror ${errors.join(' | ')}`);
      await context.close();
    }

    // 2-5. Heroes guide bar + unlock toast + rune/ticket toast.
    {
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

      // 2. Heroes walkthrough ribbon — Step 4/8 (equip) on Heroes -> Items
      await page.evaluate(async () => {
        const { createState } = await import('/src/core/game.ts');
        const game = window.__game;
        await game.whenReady();
        game.pause();
        const state = createState(1);
        state.quests.step = 3;
        state.stats.clears = 1;
        game.load(state);
        game.openPanel('heroes');
      });
      await freeze(page);
      await page.locator('.hero-guide-bar').waitFor();
      await page.locator('.hero-guide-bar').getByText('Step 4/8').waitFor();
      const quickEquipHighlighted = await page.locator('[data-action="quick-equip"].guide-target').count();
      assert.equal(quickEquipHighlighted, 1, `Expected quick-equip to have .guide-target at ${width}`);
      await shootManagement(page, `heroes-guide-equip-${width}`);

      // Verify overlay hides .hero-guide-bar cleanly
      await page.locator('[data-loadout-slot="weapon"]').click();
      await page.locator('.gear-drawer').waitFor();
      assert.equal(await page.locator('.hero-guide-bar').count(), 0, `Expected .hero-guide-bar hidden when gear drawer open at ${width}`);
      await page.locator('[data-equip-back]').click();
      await page.locator('.hero-guide-bar').waitFor();

      // 3. Heroes walkthrough ribbon — Step 7/8 (levelUp) on Heroes -> Level Up
      await page.evaluate(async () => {
        const { createState } = await import('/src/core/game.ts');
        const game = window.__game;
        await game.whenReady();
        game.pause();
        const state = createState(1);
        state.quests.step = 6;
        state.stats.clears = 2;
        state.materials.rations = { basic: 4, fine: 1, rich: 0 };
        game.load(state);
        await window.__management.openProgression('levelUp');
      });
      await freeze(page);
      await page.locator('.hero-guide-bar').waitFor();
      await page.locator('.hero-guide-bar').getByText('Step 7/8').waitFor();
      await page.locator('.level-up').waitFor();
      await shootManagement(page, `heroes-guide-levelup-${width}`);
      await page.locator('[data-close]').first().click();

      // 4. First-time Stage 1-10 unlock toast on compact lane + interactive jump to Heroes -> Runes
      const unlockTriggered = await page.evaluate(async () => {
        const { createState } = await import('/src/core/game.ts');
        const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
        const { beginEncounter } = await import('/src/core/combat.ts');
        const game = window.__game;
        await game.whenReady();
        game.pause();
        const state = createState(5);
        skipGuide(state, 0, true);
        claimQuest(state, 'graduate', 0);
        for (const hero of state.roster) {
          hero.level = 45;
          hero.evolve = 4;
        }
        state.highestCleared = 9;
        state.progress = { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 };
        beginEncounter(state);
        game.load(state);
        for (let i = 0; i < 400; i++) {
          const next = game.step(5);
          if (next.highestCleared >= 10) return true;
        }
        return false;
      });
      assert.ok(unlockTriggered, `Expected Stage 1-10 clear to trigger unlock at ${width}`);
      await page.locator('#reward-toast:not([hidden])').waitFor();
      const unlockCheck = await page.evaluate(() => {
        const toast = document.getElementById('reward-toast');
        const regions = window.__game.getHitRegions();
        return {
          text: toast?.textContent ?? '',
          interactive: toast?.dataset.interactive,
          inHitRegions: regions.some(r => r.id === 'reward-toast'),
        };
      });
      assert.ok(unlockCheck.text.includes('Unlocked: Runes & Hall of Embers'), `Unexpected unlock toast text: ${unlockCheck.text}`);
      assert.equal(unlockCheck.interactive, 'true', `Expected interactive unlock toast at ${width}`);
      assert.equal(unlockCheck.inHitRegions, true, `Expected #reward-toast in domHitRegions at ${width}`);
      await shootLane(page, `unlock-toast-lane-${width}`, width);

      // Verify clicking the unlock toast navigates straight to Heroes -> Runes
      await page.locator('#reward-toast').click();
      await page.locator('#hero-tab-runes[aria-selected="true"]').waitFor();
      await page.locator('[data-close]').first().click();

      // 5. Epic/Legendary Rune drop + Summon Ticket toast on live lane (Stage 2-1 first clear)
      const runeToastText = await page.evaluate(async () => {
        const { createState } = await import('/src/core/game.ts');
        const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
        const { beginEncounter } = await import('/src/core/combat.ts');
        const { CONFIG } = await import('/src/config.ts');
        const { rollRune } = await import('/src/core/runes.ts');
        const game = window.__game;
        await game.whenReady();
        game.pause();
        // Pick a runeRng seed whose first-clear rune drops include an Epic or Legendary rune.
        let chosenRuneRng = 1;
        for (let seed = 1; seed < 1000; seed++) {
          const probe = createState(5);
          probe.highestCleared = 10;
          probe.runeRng = seed;
          const drops = Array.from({ length: CONFIG.runes.firstClearCount }, () => rollRune(probe, 11));
          if (drops.some(r => r.rarity === 'epic' || r.rarity === 'legendary')) {
            chosenRuneRng = seed;
            break;
          }
        }
        const state = createState(5);
        skipGuide(state, 0, true);
        claimQuest(state, 'graduate', 0);
        for (const hero of state.roster) {
          hero.level = 48;
          hero.evolve = 5;
        }
        state.highestCleared = 10;
        state.runeRng = chosenRuneRng;
        state.progress = { kind: 'PUSHING', stage: 11 };
        beginEncounter(state);
        game.load(state);
        for (let i = 0; i < 400; i++) {
          const next = game.step(5);
          if (next.highestCleared >= 11) break;
        }
        const toast = document.getElementById('reward-toast');
        return toast && !toast.hidden ? toast.textContent ?? '' : '';
      });
      assert.ok(runeToastText.includes('Found') && (runeToastText.includes('Rune') || runeToastText.includes('ticket')), `Expected rune/ticket toast, got: ${runeToastText}`);
      await shootLane(page, `rune-ticket-toast-lane-${width}`, width);

      if (errors.length) failures.push(`${width} pageerror ${errors.join(' | ')}`);
      await context.close();
    }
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
console.log('live-levelup-guide-alerts shots ok');
