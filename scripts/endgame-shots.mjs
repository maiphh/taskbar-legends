/* global process, window, document */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = 'docs/screenshots/endgame';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const skillOnly = process.argv.includes('--skill-tomes');
const altarOnly = process.argv.includes('--shard-altar');
const starOnly = process.argv.includes('--star-anoint');

async function altarShots(page, width) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-11-30T12:00:00Z'));
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const game = window.__game;
    await game.whenReady();
    game.pause(); game.setSeed(1);
    const state = game.getState();
    const { CONFIG } = await import('/src/config.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    for (const hero of CONFIG.heroes) {
      if (!state.roster.some(owned => owned.id === hero.id)) {
        state.roster.push({ id: hero.id, stars: 3, level: 21, xp: 0, equipment: blankEquipment() });
      }
    }
    state.highestCleared = 20;
    state.progress = { kind: 'COMPLETE', stage: 20 };
    state.gold = 94000; state.shards = 160;
    game.load(state); game.openPanel('recruit'); window.__management.freezeAnimation(true);
  });
  const root = page.locator('#management');
  const click = id => root.locator(`[data-control="${id}"]`).click();
  async function capture(name) {
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode()));
    });
    assert.ok(await root.locator('main').evaluate(main => {
      const bounds = main.getBoundingClientRect();
      return main.scrollWidth <= main.clientWidth && [...main.querySelectorAll('.gear-panel, .altar-toolbar, .altar-shelf-head, button:not(.altar-row)')].every(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= bounds.left && rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      });
    }), `Altar fits at ${width}`);
    if (width === 1280) await page.screenshot({ path: `${output}/shard-altar-1280-${name}.png` });
  }
  await click('altar-open');
  await click('dd-altar-rarity'); await click('dd-altar-rarity-epic');
  await click('altar-hero-fw');
  await root.locator('.altar-preview').getByText('+50 shards · +1 Tome').waitFor();
  await capture('release');
  await click('altar-review');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__game.getState().shards), 160);
  await click('altar-review'); await click('altar-confirm');
  await page.waitForFunction(() => !window.__game.getState().roster.some(h => h.id === 'fw'));
  assert.deepEqual(await page.evaluate(() => {
    const s = window.__game.getState(); return [s.shards, s.materials.tomes];
  }), [210, 1]);

  await click('altar-shop');
  await capture('shop');
  await click('altar-buy-tome');
  await root.getByRole('dialog', { name: 'Buy Skill Tome?' }).waitFor();
  await capture('purchase');
  await click('altar-confirm');
  await page.waitForFunction(() => window.__game.getState().materials.tomes === 2);
  assert.ok(await root.locator('[data-control="altar-buy-tome"]').isDisabled());
  await click('altar-refresh'); await click('altar-cancel');
  assert.equal(await page.evaluate(() => window.__game.getState().gold), 79000);
  await click('altar-refresh'); await click('altar-confirm');
  await page.waitForFunction(() => window.__game.getState().altar.refresh === 1);
  assert.deepEqual(await page.evaluate(() => {
    const s = window.__game.getState(); return [s.shards, s.gold];
  }), [130, 74000]);
  await click('altar-back');
  await root.locator('[data-action="pull-one"]').waitFor();
  await page.evaluate(async () => {
    const game = window.__game, state = game.getState();
    const { CONFIG } = await import('/src/config.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    state.roster = CONFIG.heroes.map(hero => ({ id: hero.id, stars: 6, anointRank: 3, level: 35, xp: 0, equipment: blankEquipment() }));
    state.tickets = 10;
    game.load(state); game.openPanel('recruit');
  });
  await root.locator('[data-action="pull-ten"]').click();
  await root.locator('[data-action="bulk-confirm"]').click();
  await root.locator('[data-control="reveal-ok"]').waitFor();
  assert.equal(await root.locator('#recruit-result-description li').filter({ hasText: /Duplicate, \+\d+ shards/ }).count(), 10);
  await click('reveal-ok');
  assert.equal(await root.locator('.px-history li .px-badge').filter({ hasText: 'SHARDS' }).count(), 10);
  assert.deepEqual(errors, []);
}

async function skillShots(page, width) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const game = window.__game;
    await game.whenReady();
    game.pause(); game.setSeed(31);
    const state = game.getState();
    const { blankEquipment } = await import('/src/core/economy.ts');
    state.roster.push({ id: 'fw', stars: 6, level: 35, xp: 0, skillRank: 2, equipment: blankEquipment() });
    state.highestCleared = 20;
    state.progress = { kind: 'COMPLETE', stage: 20 };
    state.gold = 150000;
    state.materials.tomes = 3;
    game.load(state); game.openPanel('heroes'); window.__management.freezeAnimation(true);
  });
  const root = page.locator('#management');
  const click = id => root.locator(`[data-control="${id}"]`).click();
  const capture = async name => {
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode()));
    });
    assert.ok(await root.locator('main').evaluate(main => {
      const bounds = main.getBoundingClientRect();
      return [...main.querySelectorAll('.gear-panel, .skill-effects dd, .hall-inventory, button')].every(el => {
        const r = el.getBoundingClientRect();
        return r.top >= bounds.top && r.bottom <= bounds.bottom && r.left >= bounds.left && r.right <= bounds.right;
      }) && main.scrollWidth <= main.clientWidth;
    }), `Skill screen fits at ${width}`);
    if (width === 1280) await page.screenshot({ path: `${output}/skill-tomes-1280-${name}.png` });
  };
  await click('hero-fw'); await click('open-skills');
  await root.getByText('Rank 2 / 4').waitFor();
  await capture('preview');
  await click('skill-review');
  await root.getByRole('dialog').getByText('Train rank 3?').waitFor();
  await capture('confirm');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__game.getState().materials.tomes), 3);
  await click('skill-review'); await click('skill-pay');
  await root.getByText('Rank 3 / 4').waitFor();
  assert.ok(await root.locator('[data-control="skill-review"]').isDisabled());
  await root.getByText('Need 20,000 more gold.').waitFor();
  assert.equal(await page.evaluate(() => window.__game.getState().materials.tomes), 2);
  await capture('trained');
  await click('skill-back'); await click('details-close');
  await root.locator('[data-control="hero-fw"]').getByText('Skill 3').waitFor();

  // Exercise the live ten-pull reveal and accessible summary on an account capped at six stars.
  await page.evaluate(async () => {
    const game = window.__game, state = game.getState();
    const { CONFIG } = await import('/src/config.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    state.roster = CONFIG.heroes.map(hero => ({ id: hero.id, stars: 6, level: 35, xp: 0, equipment: blankEquipment() }));
    state.tickets = 10;
    game.load(state); game.openPanel('recruit');
  });
  await root.locator('[data-action="pull-ten"]').click();
  await root.locator('[data-action="bulk-confirm"]').click();
  await root.locator('[data-control="reveal-ok"]').waitFor();
  assert.equal(await root.locator('#recruit-result-description li').filter({ hasText: '+1 Skill Tome' }).count(), 10);
  assert.equal(await page.evaluate(() => window.__game.getState().materials.tomes), 12);
  await click('reveal-ok');
  assert.equal(await root.getByText('+1 TOME', { exact: true }).count(), 10);
  assert.deepEqual(errors, []);
}

async function starShots(page, width) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const game = window.__game;
    await game.whenReady();
    game.pause(); game.setSeed(4721);
    const state = game.getState();
    const { blankEquipment } = await import('/src/core/economy.ts');
    state.roster.push({ id: 'mk2', level: 35, xp: 0, stars: 5, equipment: blankEquipment() });
    state.roster.find(h => h.id === 'hu1').stars = 5;
    state.roster.find(h => h.id === 'mw1').stars = 5;
    Object.assign(state.materials.acolytes, { 2: 32, 3: 18, 4: 10, 5: 6, 6: 4 });
    state.gold = 400000;
    game.load(state); game.openPanel('heroes'); window.__management.freezeAnimation(true);
  });
  const root = page.locator('#management');
  const click = id => root.locator(`[data-control="${id}"]`).click();
  const capture = async name => {
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode()));
    });
    assert.ok(await root.locator('main').evaluate(main => {
      const bounds = main.getBoundingClientRect();
      return [...main.querySelectorAll('.star-grid, .hall-inventory, .star-confirm, button:not(.star-spare)')].every(el => {
        const r = el.getBoundingClientRect();
        return r.top >= bounds.top && r.bottom <= bounds.bottom && r.left >= bounds.left && r.right <= bounds.right;
      }) && main.scrollWidth <= main.clientWidth;
    }), `Star panel fits at ${width}`);
    if (width === 1280) await page.screenshot({ path: `${output}/star-anoint-1280-${name}.png` });
  };
  await click('hero-mk2'); await click('open-stars'); await click('spare-hu1');
  await capture('food');
  await click('star-review');
  await root.getByRole('dialog').getByText(/Permanently release/).waitFor();
  await click('star-cancel');
  assert.equal(await page.evaluate(() => window.__game.getState().gold), 400000);
  await click('star-review'); await click('star-pay');
  await page.waitForFunction(() => window.__game.getState().gold === 280000);
  assert.equal(await page.evaluate(() => window.__game.getState().roster.some(h => h.id === 'hu1')), false);
  assert.ok(await root.locator('[data-control="star-review"]').isDisabled());
  await click('star-merge'); await click('star-tier-5');
  await capture('merge');
  await click('star-review'); await click('star-pay');
  await page.waitForFunction(() => window.__game.getState().materials.acolytes[6] === 5);
  await click('star-promote'); await click('star-review');
  await root.getByRole('dialog', { name: 'Confirm Anoint I', exact: true }).waitFor();
  await capture('anoint');
  await click('star-pay');
  await page.waitForFunction(() => window.__game.getState().roster.find(h => h.id === 'mk2').anointRank === 1);
  assert.equal(await page.evaluate(() => window.__game.getState().gold), 0);
  await click('star-back'); await click('details-close');
  await root.locator('[data-control="hero-mk2"]').getByText(/Anoint I/).waitFor();
  assert.deepEqual(errors, []);
}
try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    if (!starOnly && !skillOnly) await altarShots(page, width);
    if (!starOnly && !altarOnly) await skillShots(page, width);
    if (!skillOnly && !altarOnly) await starShots(page, width);
    if (starOnly || skillOnly || altarOnly) {
      await page.evaluate(() => window.__game.openPanel(null));
      await page.setViewportSize({ width: 480, height: 180 });
      await page.waitForFunction(() => document.getElementById('game').getBoundingClientRect().width === 480);
      await page.close();
      continue;
    }
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      const game = window.__game;
      await game.whenReady();
      game.pause(); game.setSeed(4721);
      const state = game.getState();
      state.highestCleared = 10;
      state.progress = { kind: 'PUSHING', stage: 11 };
      for (const hero of state.roster) { hero.level = 25; hero.stars = 4; }
      game.load(state);
      const { step, input } = await import('/src/core/game.ts');
      const s = game.getState();
      for (let floor = 1; floor <= 4; floor++) {
        input(s, { type: 'pinHall', hall: 'embers', floor });
        for (let i = 0; !s.halls.best.embers[floor - 1] && i < 1000; i++) step(s);
        if (!s.halls.best.embers[floor - 1]) throw new Error('Failed to earn floor ' + floor);
      }
      const { applyOffline } = await import('/src/core/save.ts');
      applyOffline(s, 2 * 3600_000);
      input(s, { type: 'unpinHall' });
      game.load(s);
      game.openPanel('stages'); window.__management.freezeAnimation(true);
    });
    const root = page.locator('#management');
    const capture = async name => {
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode()));
      });
      if (width === 1280) await page.screenshot({ path: `${output}/halls-1280-${name}.png` });
    };
    await root.locator('[data-hall-page="overview"]').click();
    await root.getByText('Skill Tomes · Locked · Clear 2-10').waitFor();
    await capture('overview');
    await root.locator('[data-hall-page="embers"]').click();
    await root.locator('[data-action="pin-hall"]').click();
    await page.waitForFunction(() => window.__game.getState().progress.floor === 5);
    await page.evaluate(() => window.__game.step(800));
    await root.locator('[data-hall-floor="5"]').getByText('Pinned · Cleared').waitFor();
    const fits = await root.locator('.hall-inventory').evaluate(el => {
      const main = el.closest('main'), rect = el.getBoundingClientRect(), bounds = main.getBoundingClientRect();
      return rect.bottom <= bounds.bottom && rect.right <= bounds.right && main.scrollWidth <= main.clientWidth;
    });
    assert.ok(fits, `Layout at ${width}x${height}`);
    await capture('pin');
    await page.evaluate(async () => {
      const game = window.__game;
      game.openPanel(null);
      const { step } = await import('/src/core/game.ts');
      const s = game.getState();
      for (let i = 0; i < 1000; i++) {
        step(s);
        const boss = s.enemies.find(e => e.boss);
        if (boss?.specialAction?.state === 'areaMark' && boss.hp > 0) break;
      }
      game.load(s); game.pause();
    });
    assert.equal(await page.evaluate(() => window.__game.getState().enemies.find(e => e.boss)?.specialAction?.state), 'areaMark');
    // Center the real 2x taskbar strip on a neutral field for the full-size combat frame.
    if (width === 1280) {
      await page.evaluate(() => window.__game.setShowcaseZoom(2));
      const backdrop = await page.addStyleTag({ content: 'body { min-height:100vh; display:grid; align-items:center; background:#181c27 }' });
      await capture('echo');
      await backdrop.evaluate(el => el.remove());
      await page.evaluate(() => window.__game.setShowcaseZoom(1));
    }
    await page.setViewportSize({ width: 480, height: 180 });
    await page.waitForFunction(() => document.getElementById('game').getBoundingClientRect().width === 480);
    assert.ok(await page.evaluate(() => window.__game.getState().progress.kind === 'HALL'));
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
