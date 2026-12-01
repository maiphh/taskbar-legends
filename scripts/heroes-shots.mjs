/* global window, document, process */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = 'docs/screenshots/heroes';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      const game = window.__game;
      await game.whenReady(); game.pause(); game.setSeed(4721);
      const state = game.getState();
      const { blankEquipment, chest, equip } = await import('/src/core/economy.ts');
      const { spawnParty } = await import('/src/core/combat.ts');
      const { skipGuide } = await import('/src/core/quests.ts');
      const { CONFIG } = await import('/src/config.ts');
      skipGuide(state, state.quests.step, true);
      state.roster = CONFIG.heroes.map((h, i) => ({ id: h.id, level: 5 + i, stars: 1 + i % 4, xp: 1250, equipment: blankEquipment() }));
      const captain = state.roster.find(h => h.id === 'fw');
      Object.assign(captain, { level: 32, stars: 6, anointRank: 1, skillRank: 2, xp: 7640 });
      state.partyIds = ['fw', 'priest', 'mw2'];
      state.materials.tomes = 3; state.gold = 73000;
      for (let i = 0; i < 20; i++) chest(state, 8);
      for (const slot of ['weapon', 'armor', 'charm']) {
        const item = state.inventory.filter(it => it.slot === slot).at(-1);
        item.level = slot === 'charm' ? 1 : 3;
        equip(state, 'fw', item.id);
      }
      spawnParty(state);
      game.load(state); game.openPanel('heroes'); window.__management.freezeAnimation(true);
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
        const m = main.getBoundingClientRect();
        const roster = main.querySelector('.hero-strip');
        if (!roster) return !!document.querySelector('.reveal-stage:not([hidden]) canvas');
        const strip = roster.getBoundingClientRect();
        const cardsFit = [...main.querySelectorAll('.hero-strip button,.card-power')].every(card => {
          const r = card.getBoundingClientRect();
          return r.top >= strip.top && r.bottom <= strip.bottom;
        });
        return cardsFit && [...main.querySelectorAll('.hero-profile,.hero-pane,.hero-actions,.roster-toolbar,.hero-strip')].every(el => {
          const r = el.getBoundingClientRect();
          return r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom;
        });
      }), `Heroes fits at ${width}`);
      await page.screenshot({ path: `${output}/heroes-${width}-${name}.png` });
    }
    await root.locator('.hero-profile img.px-portrait').waitFor();
    if (width === 1280) await capture('items');
    await click('detail-slot-weapon');
    await root.locator('.gear-deltas').getByText('Power', { exact: true }).waitFor();
    await click('equip-back');
    await click('open-skills');
    if (width === 1280) await capture('skills');
    await click('skill-review');
    await root.getByRole('dialog').getByText('Train rank 3?').waitFor();
    await page.keyboard.press('Escape');
    await click('open-stars'); await click('star-merge'); await click('star-back');
    await click('open-stats'); await capture('stats');
    assert.equal(await root.locator('.roster-order').textContent(), 'Order: Formation → Power');
    const strip = root.locator('.hero-strip');
    await strip.hover(); await page.mouse.wheel(0, 280);
    await page.waitForFunction(() => document.querySelector('.hero-strip').scrollLeft > 0);
    const beforeDrag = await strip.evaluate(el => el.scrollLeft);
    const bounds = await strip.boundingBox();
    await page.mouse.move(bounds.x + 240, bounds.y + 55); await page.mouse.down();
    await page.mouse.move(bounds.x + 95, bounds.y + 55, { steps: 6 }); await page.mouse.up();
    assert.ok(await strip.evaluate(el => el.scrollLeft) > beforeDrag);
    const selected = root.locator('.hero-card[aria-pressed="true"]');
    assert.equal(await selected.getAttribute('data-hero'), 'fw');
    await root.locator('.roster-rail').focus(); await page.keyboard.press('Home');
    await page.waitForFunction(() => document.querySelector('.hero-strip').scrollLeft === 0);
    await selected.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
    assert.notEqual(await selected.getAttribute('data-hero'), 'fw');
    assert.equal(await root.getByRole('tab', { name:'Stats' }).getAttribute('aria-selected'), 'true');
    await click('hero-fw'); await click('open-skills'); await click('skill-review'); await click('skill-pay');
    await root.locator('.profile-power [role="status"]').waitFor();
    assert.equal(await page.evaluate(() => window.__game.getState().roster.find(h => h.id === 'fw').skillRank), 3);
    await click('open-items'); await click('detail-slot-weapon'); await click('equip-upgrade');
    await root.getByRole('dialog').getByText(/Power \+/).waitFor();
    await page.keyboard.press('Escape'); await click('equip-upgrade');
    await click('confirm-upgrade'); await click('equip-back');
    await root.locator('.hero-items').getByText('Common +4', { exact:true }).waitFor();
    if (width === 1280) {
      await page.evaluate(async () => {
        const game = window.__game, state = game.getState();
        state.roster = state.roster.filter(h => ['mw2','priest','fw','mk2'].includes(h.id));
        state.partyIds = ['fw', 'priest', 'mw2'];
        state.eliteTickets = 10; state.shards = 120;
        game.load(state); game.openPanel('heroes');
      });
      await page.waitForFunction(() => document.querySelectorAll('.hero-card[data-hero]').length === 4);
      assert.deepEqual(await root.locator('.hero-card[data-hero]').evaluateAll(cards => cards.map(c => c.dataset.hero)), ['fw', 'priest', 'mw2', 'mk2']);
      await click('hero-mk2');
      await root.locator('.hero-profile[data-hero-frame="legendary"]').waitFor();
      await root.locator('.hero-strip').evaluate(el => el.scrollTo(0, 0));
      await capture('rarity');
      await click('hero-release'); await click('altar-review');
      await root.getByRole('dialog').getByText(/Release King 2/).waitFor();
      await page.keyboard.press('Escape');
      await root.locator('nav [data-tab="recruit"]').click(); await click('pull-one');
      await root.locator('[data-control="reveal-ok"]').waitFor();
      await page.waitForFunction(() => document.querySelectorAll('#recruit-result-description li').length === 1);
      await capture('summon');
      await root.locator('nav [data-tab="quests"]').click();
      await root.locator('nav [data-tab="quests"][aria-current="page"]').waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode()));
      });
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `${output}/heroes-1280-icons-nav.png` });
    }
    await page.evaluate(() => window.__game.openPanel(null));
    await page.setViewportSize({ width: 480, height: 180 });
    await page.waitForFunction(() => document.querySelector('#game').getBoundingClientRect().width === 480);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
