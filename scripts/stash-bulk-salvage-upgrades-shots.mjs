/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/stash-bulk-salvage-upgrades';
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
    const target = root.querySelector('.bulk-salvage-modal, .stash-header, .upgrades-header, .gear-collection') ?? root;
    const font = getComputedStyle(target).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];

    // Check Stash heading vs filters non-overlap when present.
    const stashHeader = root.querySelector('.stash-header');
    const filters = root.querySelector('.gear-collection-list .px-filters');
    if (stashHeader && filters) {
      const hRect = stashHeader.getBoundingClientRect();
      const fRect = filters.getBoundingClientRect();
      if (fRect.top < hRect.bottom - 1) problems.push(`filters-overlap-header top=${Math.round(fRect.top)} headerBottom=${Math.round(hRect.bottom)}`);
    }

    // Check gear collection does not overlap footer controls when modal is not open.
    const collection = root.querySelector('.gear-collection');
    const footer = root.querySelector('.px-footer');
    const modal = root.querySelector('.bulk-salvage-modal');
    if (collection && footer && !modal && footer.children.length) {
      const cRect = collection.getBoundingClientRect();
      const fRect = footer.getBoundingClientRect();
      if (cRect.bottom > fRect.top + 1) problems.push(`collection-overlap-footer bottom=${Math.round(cRect.bottom)} footerTop=${Math.round(fRect.top)}`);
    }

    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .stash-bag-count, .px-urow-party, .px-urow-rate, .upgrades-feedback')) {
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
      if (!scrolledAway && (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1)) {
        problems.push(`outside ${text}`);
      }
      const style = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && style.overflowX !== 'visible' && style.overflow !== 'visible') {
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

async function seed(page) {
  return page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    const { gearTemplateId, itemId } = await import('/src/core/model.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(11, { starterGear: false });
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.gold = 24500;

    // Add a bench hero so Upgrades shows both F1/F2/F3 and Bench rows.
    if (!state.roster.some(h => h.id === 'wiz')) {
      state.roster.push({ id: 'wiz', level: 8, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment(), runes: [null, null, null, null, null, null] });
    }
    for (const hero of state.roster) hero.equipment = blankEquipment();

    const makeGear = (slot, rarity, level, dropStage, stats, extras = {}) => ({
      id: itemId(state.seed, state.nextGearId++),
      templateId: gearTemplateId(slot, rarity),
      tradeable: false,
      acquiredAt: { tick: extras.tick ?? (state.nextGearId * 100), source: extras.source ?? 'drop' },
      slot,
      rarity,
      dropStage,
      level,
      spent: level > 0 ? level * 180 : 0,
      stats: { hp: 0, atk: 0, def: 0, hpPct: 0, atkPct: 0, speedPct: 0, critChance: 0, critDamage: 0, ...stats },
      ...(extras.locked ? { locked: true } : {}),
    });

    const [f1, f2, f3] = state.partyIds.map(id => state.roster.find(h => h.id === id));
    const bench = state.roster.find(h => h.id === 'wiz');

    // Equipped gear across F1/F2/F3 and Bench with varied levels, rarities, and costs.
    const eqF1Weapon = makeGear('weapon', 'epic', 3, 6, { atk: 44 });
    const eqF1Armor = makeGear('armor', 'rare', 6, 6, { hp: 320, def: 28 });
    const eqF2Weapon = makeGear('weapon', 'rare', 2, 4, { atk: 32 });
    const eqF2Charm = makeGear('charm', 'epic', 8, 8, { critChance: 0.14 });
    const eqF3Charm = makeGear('charm', 'legendary', 15, 10, { speedPct: 0.22 });
    const eqF3Armor = makeGear('armor', 'common', 1, 3, { hp: 165, def: 14 });
    const eqBenchWeapon = makeGear('weapon', 'epic', 4, 8, { atk: 52 });

    f1.equipment.weapon = eqF1Weapon.id;
    f1.equipment.armor = eqF1Armor.id;
    f2.equipment.weapon = eqF2Weapon.id;
    f2.equipment.charm = eqF2Charm.id;
    f3.equipment.charm = eqF3Charm.id;
    f3.equipment.armor = eqF3Armor.id;
    bench.equipment.weapon = eqBenchWeapon.id;

    // Unequipped gear: mix of Common/Rare/Epic/Legendary, locked, and +1+ enhanced.
    const freeShowcase = makeGear('weapon', 'rare', 0, 7, { atk: 39 }, { tick: 1900 });
    const freeCommon1 = makeGear('weapon', 'common', 0, 2, { atk: 11 }, { tick: 500 });
    const freeCommon2 = makeGear('armor', 'common', 0, 2, { hp: 84, def: 7 }, { tick: 600 });
    const freeCommon3 = makeGear('charm', 'common', 0, 3, { atkPct: 0.05 }, { tick: 700 });
    const freeCommon4 = makeGear('weapon', 'common', 0, 3, { atk: 13 }, { tick: 800 });
    const freeCommonPlus = makeGear('armor', 'common', 2, 4, { hp: 130, def: 11 }, { tick: 900 });
    const freeRare1 = makeGear('armor', 'rare', 0, 5, { hp: 210, def: 18 }, { tick: 1100 });
    const freeRare2 = makeGear('charm', 'rare', 0, 5, { speedPct: 0.08 }, { tick: 1200 });
    const freeRareLocked = makeGear('weapon', 'rare', 0, 6, { atk: 35 }, { tick: 1300, locked: true });
    const freeEpic1 = makeGear('armor', 'epic', 0, 7, { hp: 310, def: 26 }, { tick: 1400 });
    const freeEpicLocked = makeGear('charm', 'epic', 3, 8, { critDamage: 0.24 }, { tick: 1500, locked: true });
    const freeLegend = makeGear('weapon', 'legendary', 0, 10, { atk: 88 }, { tick: 1600 });

    state.inventory.push(
      eqF1Weapon, eqF1Armor, eqF2Weapon, eqF2Charm, eqF3Charm, eqF3Armor, eqBenchWeapon,
      freeShowcase, freeCommon1, freeCommon2, freeCommon3, freeCommon4, freeCommonPlus,
      freeRare1, freeRare2, freeRareLocked, freeEpic1, freeEpicLocked, freeLegend,
    );

    game.load(state);
    return { freeShowcaseId: freeShowcase.id };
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

    const { freeShowcaseId } = await seed(page);
    await page.evaluate(() => window.__game.openPanel('heroes'));
    await freeze(page);

    // 1. Stash screenshot with Bag X/50 header, non-overlapping filters + Sort: Score, and inline Salvage enabled.
    await page.locator('[data-gear-page="stash"]').click();
    await page.locator('.stash-header').waitFor();
    await page.locator(`[data-gear="${freeShowcaseId}"]`).click();
    await page.locator('[data-action="stash-salvage"]:not(:disabled)').waitFor();
    await shoot(page, `stash-${width}`);

    // 2. Bulk Salvage modal open (Rare & below, +0 only ON).
    await page.locator('[data-action="open-bulk-salvage"]').click();
    await page.locator('.bulk-salvage-modal').waitFor();
    // Verify safe defaults on open: Common selected + +0 only ON.
    const defaultCommon = await page.locator('[data-bulk-preset="common"]').getAttribute('aria-pressed');
    const defaultLv0 = await page.locator('[data-action="bulk-salvage-lv0"]').getAttribute('aria-checked');
    assert.equal(defaultCommon, 'true', 'Bulk salvage must default to Common preset');
    assert.equal(defaultLv0, 'true', 'Bulk salvage must default to +0 only ON');
    await page.locator('[data-bulk-preset="rare"]').click();
    await page.locator('[data-bulk-preset="rare"][aria-pressed="true"]').waitFor();
    await shoot(page, `stash-bulk-modal-${width}`);

    // Verify Escape dismisses bulk salvage modal cleanly without closing Management and restores focus.
    await page.locator('[data-action="bulk-salvage-cancel"]').focus();
    await page.keyboard.press('Escape');
    await page.locator('.bulk-salvage-modal').waitFor({ state: 'detached' });
    await page.locator('.stash-header').waitFor();
    const restoredFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-control'));
    assert.equal(restoredFocus, 'stash-bulk-salvage', 'Escape must restore focus to Salvage unused button');

    // 3. Upgrades list screenshot (Party -> Cost default, badges, stat preview, inline Enhance + feedback).
    await page.locator('[data-gear-page="loadouts"]').click();
    await page.locator('[data-gear-page="upgrades"]').click();
    await page.locator('.upgrades-header').waitFor();
    await page.locator('[data-action="upgrade-inline"]:not(:disabled)').click();
    await page.locator('.upgrades-feedback').waitFor();
    await shoot(page, `upgrades-${width}`);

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
console.log('stash-bulk-salvage-upgrades shots ok');
