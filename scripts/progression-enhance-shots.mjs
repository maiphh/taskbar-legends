/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/progression-enhance-juice';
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
    const fontTarget = document.querySelector('.level-up, .evolve-screen, .gear-enhance-screen, .hero-book') ?? root;
    const font = getComputedStyle(fontTarget).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .rune-sub-badge')) {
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
    const statsBox = root.querySelector('.gear-enhance-stats');
    if (statsBox && statsBox.scrollHeight > statsBox.clientHeight + 2) problems.push(`stats-overflow ${statsBox.scrollHeight - statsBox.clientHeight}`);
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

async function seedProgressionState(page) {
  return page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    const { emptyRunes } = await import('/src/core/model.ts');
    const { addRune, runeEnhanceRate } = await import('/src/core/runes.ts');
    const { random } = await import('/src/core/rng.ts');
    const { CONFIG } = await import('/src/config.ts');

    const game = window.__game;
    await game.whenReady();
    game.pause();

    const state = createState(42);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = Math.max(state.highestCleared, CONFIG.runes.unlockStage);
    state.progress = { kind: 'PUSHING', stage: state.highestCleared + 1 };
    state.gold = 950_000;
    state.materials.rations = { basic: 6, fine: 2, rich: 1 };

    let wiz = state.roster.find(hero => hero.id === 'wiz');
    if (!wiz) {
      wiz = { id: 'wiz', level: 8, xp: 0, evolve: 1, stones: 2, equipment: blankEquipment(), runes: emptyRunes() };
      state.roster.push(wiz);
    } else {
      wiz.level = 8;
      wiz.xp = 0;
      wiz.evolve = 1;
      wiz.stones = 2;
    }

    // Starter weapon at +2 so +2 -> +3 succeeds cleanly (100% rate).
    const weapon = state.inventory.find(item => item.slot === 'weapon');
    if (weapon) {
      weapon.level = 2;
    }

    // Rune A: +2 with 2 substats so +2 -> +3 unlocks a NEW substat.
    const milestoneRune = addRune(state, 10);
    milestoneRune.rarity = 'rare';
    milestoneRune.level = 2;
    const subPool = [
      { stat: 'atkPct', value: 0.008, rolls: 1 },
      { stat: 'hpPct', value: 0.008, rolls: 1 },
      { stat: 'defPct', value: 0.007, rolls: 1 },
      { stat: 'spd', value: 2, rolls: 1 },
      { stat: 'critChance', value: 0.008, rolls: 1 },
    ].filter(sub => sub.stat !== milestoneRune.main.stat && CONFIG.runes.subRoll[sub.stat]);
    milestoneRune.subs = subPool.slice(0, 2);

    // Rune B: +14 with deterministic failing runeEnhanceRng.
    const failRune = addRune(state, 10);
    failRune.rarity = 'epic';
    failRune.level = 14;
    const failSubPool = [
      { stat: 'atkPct', value: 0.016, rolls: 2 },
      { stat: 'critChance', value: 0.015, rolls: 2 },
      { stat: 'spd', value: 2, rolls: 1 },
      { stat: 'hpPct', value: 0.008, rolls: 1 },
      { stat: 'defPct', value: 0.008, rolls: 1 },
    ].filter(sub => sub.stat !== failRune.main.stat && CONFIG.runes.subRoll[sub.stat]);
    failRune.subs = failSubPool.slice(0, 4);

    // Pick a deterministic runeEnhanceRng value where the next roll at +14 -> +15 fails.
    const rate15 = runeEnhanceRate(15);
    let failSeed = 1;
    for (let candidate = 1; candidate < 10_000; candidate++) {
      const probe = { rng: candidate };
      if (random(probe) >= rate15) {
        failSeed = candidate;
        break;
      }
    }

    game.load(state);
    return {
      weaponId: weapon?.id ?? '',
      milestoneRuneId: milestoneRune.id,
      milestoneSlot: milestoneRune.slot,
      failRuneId: failRune.id,
      failSlot: failRune.slot,
      failSeed,
    };
  });
}

async function setRuneEnhanceSeed(page, seed) {
  await page.evaluate(async (nextSeed) => {
    const game = window.__game;
    const raw = JSON.parse(game.snapshot());
    raw.runeEnhanceRng = nextSeed;
    raw.gold = 5_000_000;
    game.load(raw);
  }, seed);
  // Let ManagementView pick up the new authority revision from its 200ms poll.
  await page.waitForTimeout(350);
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

    const ids = await seedProgressionState(page);
    await page.evaluate(() => window.__game.openPanel('heroes'));
    await freeze(page);

    // 1. Level-Up preview showing To next level and To cap projections.
    await page.evaluate(() => window.__management.openProgression('levelUp', 'wiz'));
    await page.locator('.level-previews').waitFor();
    const previewText = await page.locator('.level-previews').textContent();
    assert.ok(previewText?.includes('To next:') && previewText?.includes('To cap:'), `Missing previews: ${previewText}`);
    await shoot(page, `level-up-preview-${width}`);

    // 2. Level-Up feedback immediately after clicking To next level.
    await page.locator('[data-control="feed-next"]').click();
    await page.locator('.progression-feedback[data-tone="gain"]').waitFor();
    const feedBanner = await page.locator('.progression-feedback').textContent();
    assert.ok(feedBanner?.includes('Lv 8 →') && feedBanner?.includes('Power'), `Unexpected feed banner: ${feedBanner}`);
    await shoot(page, `level-up-feedback-${width}`);

    // 3. Evolve feedback immediately after confirming E1 -> E2 evolution.
    await page.evaluate(() => window.__management.openProgression('evolve', 'wiz'));
    await page.locator('[data-control="evolve-stone"]').click();
    await page.locator('[data-control="evolve-pay"]').waitFor();
    await page.locator('[data-control="evolve-pay"]').click();
    await page.locator('.progression-feedback[data-tone="gain"]').waitFor();
    const evoBanner = await page.locator('.progression-feedback').textContent();
    assert.ok(evoBanner?.includes('Evolved to E2') && evoBanner?.includes('Fireball'), `Unexpected evolve banner: ${evoBanner}`);
    await shoot(page, `evolve-feedback-${width}`);

    // 4. Rune enhancement milestone (+2 -> +3) with success banner and NEW substat badge.
    await page.evaluate(([slot, runeId]) => window.__management.openRunes('enhance', 'wiz', slot, runeId), [ids.milestoneSlot, ids.milestoneRuneId]);
    await page.locator('[data-action="rune-enhance-one"]').waitFor();
    await page.locator('[data-action="rune-enhance-one"]').click();
    await page.locator('.gear-enhance-feedback[data-outcome="success"]').waitFor();
    await page.locator('.rune-sub-badge').first().waitFor();
    const runeSuccessText = await page.locator('.gear-enhance-feedback').textContent();
    assert.ok(runeSuccessText?.includes('Enhanced to +3!'), `Unexpected rune success text: ${runeSuccessText}`);
    await shoot(page, `rune-enhance-milestone-${width}`);

    // Verify navigating back clears stale rune enhance feedback.
    await page.locator('[data-action="rune-enhance-back"]').click();
    await page.locator('.rune-drawer').waitFor();

    // 5. Rune enhancement deterministic failure (+14 -> +15) without vertical footer shift.
    await setRuneEnhanceSeed(page, ids.failSeed);
    await page.evaluate(([slot, runeId]) => window.__management.openRunes('enhance', 'wiz', slot, runeId), [ids.failSlot, ids.failRuneId]);
    await page.locator('[data-action="rune-enhance-one"]').waitFor();
    const footerTopBefore = await page.locator('.gear-enhance-screen > footer').evaluate(el => el.getBoundingClientRect().top);
    await page.locator('[data-action="rune-enhance-one"]').click();
    await page.locator('.gear-enhance-feedback[data-outcome="fail"]').waitFor();
    const footerTopAfter = await page.locator('.gear-enhance-screen > footer').evaluate(el => el.getBoundingClientRect().top);
    assert.ok(Math.abs(footerTopAfter - footerTopBefore) <= 1, `Footer shifted vertically: ${footerTopBefore} -> ${footerTopAfter}`);
    const runeFailText = await page.locator('.gear-enhance-feedback').textContent();
    assert.ok(runeFailText?.includes('Enhancement failed') && runeFailText?.includes('G spent'), `Unexpected rune fail text: ${runeFailText}`);
    await shoot(page, `rune-enhance-fail-${width}`);

    // Verify running Auto Enhance immediately after a failed single enhance clears stale banner/outcome.
    await page.locator('[data-action="rune-picker"]').click();
    await page.locator('[data-action="rune-auto"]').waitFor();
    await page.locator('[data-action="rune-auto"]').click();
    await page.locator('[data-action="rune-result-close"]').waitFor();
    assert.equal(await page.locator('.gear-enhance-feedback').getAttribute('data-outcome'), '');
    assert.equal((await page.locator('.gear-enhance-feedback').textContent())?.trim(), '');
    assert.equal(await page.locator('.gear-enhance-art').getAttribute('data-feedback'), '');
    await page.locator('[data-action="rune-result-close"]').click();
    assert.equal(await page.locator('.gear-enhance-feedback').getAttribute('data-outcome'), '');
    assert.equal(await page.locator('.gear-enhance-art').getAttribute('data-feedback'), '');

    // 6. Gear enhancement feedback after a single enhance attempt.
    await page.evaluate((gearId) => window.__management.openGear('enhance', 'mw1', 'weapon', gearId), ids.weaponId);
    await page.locator('[data-action="enhance-one"]').waitFor();
    await page.locator('[data-action="enhance-one"]').click();
    await page.locator('.gear-enhance-feedback[data-outcome="success"]').waitFor();
    await page.locator('.gear-enhance-art[data-feedback="success"]').waitFor();
    const gearSuccessText = await page.locator('.gear-enhance-feedback').textContent();
    assert.ok(gearSuccessText?.includes('Enhanced to +3!'), `Unexpected gear feedback: ${gearSuccessText}`);
    await shoot(page, `gear-enhance-feedback-${width}`);

    // Verify gear Auto Enhance clears prior single-enhance feedback.
    await page.locator('[data-action="enhance-picker"]').click();
    await page.locator('[data-action="enhance-auto"]').waitFor();
    await page.locator('[data-action="enhance-auto"]').click();
    await page.locator('[data-action="enhance-result-close"]').waitFor();
    assert.equal(await page.locator('.gear-enhance-feedback').getAttribute('data-outcome'), '');
    assert.equal((await page.locator('.gear-enhance-feedback').textContent())?.trim(), '');
    assert.equal(await page.locator('.gear-enhance-art').getAttribute('data-feedback'), '');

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
console.log('progression-enhance shots ok');
