/* global process, window, document */
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = process.env.OUT ?? '/workspace/icon-trial';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-11-30T12:00:00Z'));
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5174/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const game = window.__game; await game.whenReady(); game.pause(); game.setSeed(3);
    const state = game.getState();
    const { CONFIG } = await import('/src/config.ts');
    const { blankEquipment } = await import('/src/core/economy.ts');
    for (const hero of CONFIG.heroes) if (!state.roster.some(o => o.id === hero.id)) state.roster.push({ id: hero.id, stars: 3, level: 18, xp: 0, equipment: blankEquipment() });
    state.highestCleared = 20; state.progress = { kind: 'COMPLETE', stage: 20 };
    state.gold = 184000; state.tickets = 12; state.eliteTickets = 10; state.shards = 160;
    if (state.materials) state.materials.tomes = 3;
    game.load(state); game.step(100);
  });
  await page.screenshot({ path: `${output}/8-taskbar-strip.png`, clip: { x: 0, y: 0, width: 512, height: 128 } });
  await page.evaluate(() => { window.__game.openPanel('home'); window.__management.freezeAnimation(true); });
  const root = page.locator('#management');
  const nav = id => root.locator(`nav [data-tab="${id}"]`).click();
  async function capture(name, clip) {
    await page.mouse.move(0, 0);
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => {}))); });
    await page.screenshot({ path: `${output}/${name}.png`, clip });
  }
  const skip = root.locator('[data-control="skip-guide"]');
  if (await skip.count()) await skip.first().click();
  await capture('1-home-nav-1280');
  const wallet = await root.locator('[data-wallet]').first().boundingBox();
  if (wallet) await page.screenshot({ path: `${output}/4-currency-strip-closeup.png`, clip: { x: wallet.x - 8, y: wallet.y - 8, width: wallet.width + 16, height: wallet.height + 16 } });
  const navBox = await root.locator('nav').first().boundingBox();
  if (navBox) await page.screenshot({ path: `${output}/4b-nav-closeup.png`, clip: navBox });
  await nav('heroes'); await capture('2-heroes-1280');
  await nav('recruit'); await capture('3-recruit-normal-1280');
  const elite = root.locator('[data-control="pool-elite"]');
  if (await elite.count()) { await elite.click(); await capture('3b-recruit-elite-1280'); }
  const altar = root.locator('[data-control="altar-open"]');
  if (await altar.count()) {
    await altar.click();
    const shop = root.locator('[data-control="altar-shop"]');
    if (await shop.count()) await shop.click();
    await capture('6-altar-shop-1280');
  }
  await nav('quests'); await capture('5-quests-1280');
  const ms = root.locator('[data-control="quests-Milestones"]');
  if (await ms.count()) { await ms.click(); await capture('5b-quests-milestones-1280'); }
  await nav('formation'); await capture('7-formation-roles-1280');
} finally {
  await browser.close();
  console.log('errors', JSON.stringify(errors));
}
