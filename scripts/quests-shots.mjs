/* global window, document, process */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = 'docs/screenshots/quests';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      const game = window.__game; await game.whenReady(); game.pause(); game.setSeed(12);
      while (game.getState().gold < 500) game.step(100);
      game.openPanel('formation'); window.__management.freezeAnimation(true);
    });
    const root = page.locator('#management');
    const click = id => root.locator(`[data-control="${id}"]`).click();
    const nav = id => root.locator(`nav [data-tab="${id}"]`).click();
    const guided = selector => root.locator(`${selector}.guide-target`).waitFor();
    async function capture(name) {
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode()));
      });
      await page.screenshot({ path: `${output}/quests-${width}-${name}.png` });
    }
    await guided('[data-action="auto-party"]');
    await capture('walkthrough');
    await click('auto-party');
    await nav('recruit');
    await guided('[data-action="pull-one"]');
    await click('pull-one');
    await click('reveal-ok');
    await nav('gear');
    await guided('[data-equip-slot="weapon"]');
    await click('equip-slot-weapon');
    await guided('[data-action="equip-selected"]');
    await root.locator('[data-action="equip-selected"]').click();
    await guided('[data-action="equip-upgrade"]');
    await root.locator('[data-action="equip-upgrade"]').click();
    await nav('quests');
    await guided('[data-claim="battle"]');
    await click('claim-battle');
    await root.locator('[data-claim="graduate"]').waitFor();
    assert.ok(await root.locator('nav [data-tab="quests"] .px-pip').isVisible());
    if (width === 1280) await capture('journal');
    await click('quests-Daily');
    assert.equal(await root.locator('.quest-row').count(), 4);
    await click('quests-Milestones');
    assert.equal(await root.locator('.quest-row').count(), 6);
    await click('quests-Newbie');
    await click('claim-graduate');
    await nav('recruit'); await click('pool-elite');
    if (width === 1280) await capture('recruit');
    await click('pull-ten'); await click('bulk-cancel');
    assert.equal(await page.evaluate(() => window.__game.getState().eliteTickets), 10);
    await click('pull-ten'); await click('bulk-confirm');
    await root.locator('[data-control="reveal-ok"]').waitFor();
    await root.locator('[data-wallet] [aria-label="0 Elite tickets"]').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#recruit-result-description li').length === 10);
    assert.ok(await root.locator('#recruit-result-description li').filter({ hasText: /legendary/i }).count());
    if (width === 1280) await capture('elite-result');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
