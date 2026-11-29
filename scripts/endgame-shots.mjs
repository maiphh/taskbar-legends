/* global process, window, document */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = 'docs/screenshots/endgame';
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
