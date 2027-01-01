/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout, requestAnimationFrame */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/recruit-pool-altar-clarity';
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
    } catch { /* vite is still binding */ }
    if (server.exitCode !== null) throw new Error(`vite exited ${server.exitCode}: ${log}`);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const failures = [];
const gameTime = 20000;

async function settle(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForTimeout(250);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.recruit-pool-modal, .altar-offer, .pool-options') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, h4, p, small, b, li, dt, dd')) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (el.closest('[inert], [hidden], .px-sr')) continue;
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
      if (!scrolledAway && (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1)) {
        problems.push(`outside ${text}`);
      }
      const style = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && style.overflowX !== 'visible' && style.overflow !== 'visible' && style.textOverflow !== 'ellipsis') {
        problems.push(`clip ${text}`);
      }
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

async function seedRichState(page, options = {}) {
  await page.evaluate(async ({ gameTime, options }) => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    const { emptyRunes } = await import('/src/core/model.ts');
    const { altarShelf } = await import('/src/core/shard-altar.ts');
    const { utcDay } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(options.seed ?? 4721);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    // Find a seed/refresh combination that shows both rationBasic and rationFine on the current UTC day.
    const day = utcDay(Date.now());
    let chosenRefresh = 0;
    for (let r = 0; r < 8; r++) {
      const shelf = altarShelf({ seed: state.seed, altar: { day, refresh: r, sold: {} } }, day);
      const ids = shelf.offers.map(o => o.id);
      if (ids.includes('rationBasic') && ids.includes('rationFine')) { chosenRefresh = r; break; }
    }
    state.altar = { day, refresh: chosenRefresh, sold: {} };
    state.gold = options.gold ?? 50000;
    state.shards = options.shards ?? 240;
    state.tickets = options.tickets ?? 25;
    state.eliteTickets = options.eliteTickets ?? 25;
    state.materials.rations = { basic: 18, fine: 7, rich: 2 };
    state.materials.tomes = 4;
    if (options.pity !== undefined) state.pity = options.pity;
    if (options.pityLegendary !== undefined) state.pityLegendary = options.pityLegendary;
    if (options.elitePity !== undefined) state.elite.pity = options.elitePity;
    if (options.eliteFoundLegendary !== undefined) state.elite.foundLegendary = options.eliteFoundLegendary;
    if (options.extraHeroes !== false) {
      const extras = [
        { id: 'priest', level: 18, evolve: 2, stones: 3 },
        { id: 'hk2', level: 15, evolve: 1, stones: 2 },
        { id: 'fw', level: 12, evolve: 0, stones: 1 },
        { id: 'mk2', level: 22, evolve: 1, stones: 4 },
        { id: 'mw1', level: 10, evolve: 1, stones: 0 },
      ];
      for (const extra of extras) {
        const existing = state.roster.find(h => h.id === extra.id);
        if (existing) {
          existing.level = extra.level; existing.evolve = extra.evolve; existing.stones = extra.stones;
        } else {
          state.roster.push({
            id: extra.id, level: extra.level, xp: 0, evolve: extra.evolve, stones: extra.stones,
            equipment: blankEquipment(), runes: emptyRunes(),
          });
        }
      }
      const lead = state.roster.find(h => h.id === state.partyIds[0]);
      if (lead) { lead.level = 20; lead.evolve = 2; lead.stones = 2; }
    }
    game.load(state);
    game.freezeClock(gameTime);
    window.__management.freezeAnimation(true);
    game.openPanel('recruit');
  }, { gameTime, options });
  await page.locator('main[data-view="recruit"]').waitFor();
  await page.waitForFunction(expected => {
    const wallet = document.querySelector('[data-wallet]');
    return wallet && wallet.innerHTML.includes(`aria-label="${expected.gold} gold"`) && wallet.innerHTML.includes(`aria-label="${expected.shards} shards"`);
  }, { gold: options.gold ?? 50000, shards: options.shards ?? 240 });
}

async function shoot(page, name, audited = true) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  if (audited) await audit(page, name);
}

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. Recruit tab with View pool button + gold pip on Shard Altar.
    await seedRichState(page);
    await page.locator('[data-control="recruit-pool-open"]').waitFor();
    assert.equal(await page.locator('[data-control="altar-open"] .px-pip[data-pip="gold"]').count(), 1, 'Expected gold pip on Shard Altar button');
    await shoot(page, `recruit-${width}`);

    // Verify Normal pool excludes Legendaries, has role="dialog" aria-modal="true", inert backdrop, Escape closes & restores focus.
    await page.locator('[data-control="recruit-pool-open"]').click();
    await page.locator('.recruit-pool-modal[role="dialog"][aria-modal="true"]').waitFor();
    assert.equal(await page.locator('.recruit-pool-backdrop[inert]').count(), 1, 'Expected inert backdrop');
    assert.equal(await page.locator('.recruit-pool-tier[data-rarity="legendary"]').count(), 0, 'Normal pool must exclude Legendary');
    assert.equal(await page.locator('.recruit-pool-tier').count(), 3, 'Normal pool must have 3 rarity tiers');
    await page.keyboard.press('Tab');
    const focusedInside = await page.evaluate(() => Boolean(document.activeElement?.closest('.recruit-pool-modal')));
    assert.equal(focusedInside, true, 'Tab should keep focus inside pool modal');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.recruit-pool-modal').count(), 0, 'Escape should close pool modal');
    assert.equal(await page.locator('#management').isVisible(), true, 'Escape should not close management sheet');
    const restoredFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-control'));
    assert.equal(restoredFocus, 'recruit-pool-open', 'Escape should restore focus to View pool button');

    // 2. Elite Recruit Pool modal screenshot + hero jump verification.
    await page.locator('[data-control="pool-elite"]').click();
    await page.locator('[data-control="recruit-pool-open"]').click();
    await page.locator('.recruit-pool-tier[data-rarity="legendary"]').waitFor();
    assert.equal(await page.locator('.recruit-pool-tier').count(), 4, 'Elite pool must have all 4 rarity tiers');
    assert.equal(await page.locator('.recruit-pool-card').count(), 18, 'Elite pool must display all 18 heroes');
    assert.equal(await page.locator('button[data-pool-hero="mk2"]').count(), 1, 'Owned legendary should be clickable button');
    assert.equal(await page.locator('div.recruit-pool-card.is-unowned').count(), 10, 'Unowned heroes must be non-interactive divs');
    await shoot(page, `recruit-pool-${width}`);

    // Clicking owned hero jumps to Heroes dossier with items tab active and filters reset.
    await page.locator('[data-control="pool-hero-mk2"]').click();
    await page.locator('main[data-view="heroes"]').waitFor();
    assert.equal(await page.locator('.hero-profile h2').textContent(), 'King 2');
    assert.equal(await page.locator('#hero-tab-items').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('[data-dropdown="hero-role"]').getAttribute('data-value'), 'all');
    assert.equal(await page.locator('[data-dropdown="hero-rarity"]').getAttribute('data-value'), 'all');

    // 3. Shard Altar Daily shop screenshot + ration icons + Owned counts + affordability pip checks.
    await page.locator('[data-tab="recruit"]').first().click();
    await page.locator('[data-control="altar-open"]').click();
    await page.locator('[data-control="altar-shop"]').click();
    await page.locator('.altar-offers').waitFor();
    assert.equal(await page.locator('[data-control="altar-shop"] .px-pip[data-pip="gold"]').count(), 1, 'Expected gold pip on Daily shop tab');
    assert.equal(await page.locator('.altar-ration-basic').count(), 1, 'Expected basic ration icon');
    assert.equal(await page.locator('.altar-ration-fine').count(), 1, 'Expected fine ration icon');
    assert.equal(await page.locator('.altar-offer .px-portrait').count(), 0, 'Zero priest portraits on altar offers');
    assert.equal(await page.locator('.altar-owned').count(), 3, 'Expected Owned count on all 3 offers');
    await shoot(page, `shard-altar-shop-${width}`);

    // Verify pip disappears when gold or shards are insufficient.
    await seedRichState(page, { gold: 0, shards: 500 });
    assert.equal(await page.locator('[data-control="altar-open"] .px-pip').count(), 0, 'No pip when gold is insufficient');
    await seedRichState(page, { gold: 50000, shards: 0 });
    assert.equal(await page.locator('[data-control="altar-open"] .px-pip').count(), 0, 'No pip when shards are insufficient');

    // 4. Settled x1 Summoning Reveal (with PITY badge) showing View Hero, Again x1, Back to Recruit.
    await seedRichState(page, { seed: 4721, pityLegendary: 59, eliteFoundLegendary: true, extraHeroes: true });
    await page.locator('[data-control="pool-elite"]').click();
    await page.locator('[data-action="pull-one"]').click();
    await page.locator('[data-control="reveal-hero"]').waitFor();
    assert.equal(await page.locator('[data-control="reveal-stage-skip"]').count(), 0, 'Skip hotspot must not exist once settled');
    const x1Pull = await page.evaluate(() => window.__game.getManagementReveal());
    assert.equal(x1Pull.count, 1);
    assert.equal(x1Pull.done, true);
    assert.equal(x1Pull.pulls[0].pity, true, 'Expected PITY badge on x1 reveal');
    await shoot(page, `reveal-x1-view-hero-${width}`, false);

    // Click View Hero -> jumps straight to the pulled hero in Heroes.
    await page.locator('[data-control="reveal-hero"]').click();
    await page.locator('main[data-view="heroes"]').waitFor();
    assert.equal(await page.locator('.reveal-stage').isHidden(), true, 'Reveal should close after View Hero click');
    assert.equal(await page.locator('#hero-tab-items').getAttribute('aria-selected'), 'true');

    // 5. Settled x10 Summoning Reveal showing 10 clickable cards & hint (plus verify !done has skip and no card hotspots).
    await seedRichState(page, { seed: 4721, pityLegendary: 56, eliteFoundLegendary: true, extraHeroes: true });
    await page.evaluate(() => window.__management.freezeAnimation(false));
    await page.locator('[data-control="pool-elite"]').click();
    await page.locator('[data-action="pull-ten"]').click();
    await page.locator('[data-action="bulk-confirm"]').click();
    await page.locator('[data-control="reveal-skip"]').waitFor();
    assert.equal(await page.locator('[data-control="reveal-stage-skip"]').count(), 1, 'Skip hotspot must exist while !done');
    assert.equal(await page.locator('[data-control="reveal-card-0"]').count(), 0, 'Card hotspots must not exist while !done');
    await page.locator('[data-control="reveal-skip"]').click();
    await page.locator('[data-control="reveal-card-9"]').waitFor();
    assert.equal(await page.locator('[data-control="reveal-stage-skip"]').count(), 0, 'Skip hotspot must disappear when done');
    for (let i = 0; i < 10; i++) {
      assert.equal(await page.locator(`[data-control="reveal-card-${i}"]`).count(), 1, `Missing reveal-card-${i}`);
    }
    await page.evaluate(() => window.__management.freezeAnimation(true));
    await shoot(page, `reveal-x10-cards-${width}`, false);

    // Click reveal-card-0 -> jumps to that pulled hero in Heroes.
    const tenReveal = await page.evaluate(() => window.__game.getManagementReveal());
    assert.equal(tenReveal.pulls.length, 10);
    await page.locator('[data-control="reveal-card-0"]').click();
    await page.locator('main[data-view="heroes"]').waitFor();
    assert.equal(await page.locator('.reveal-stage').isHidden(), true, 'Reveal should close after card click');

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
console.log('recruit-pool-altar-clarity shots & e2e assertions ok');
