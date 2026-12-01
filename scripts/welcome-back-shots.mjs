/* global window, document, process, localStorage */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = 'docs/screenshots/welcome-back';
await mkdir(output, { recursive: true });
const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH ?? '/usr/bin/google-chrome' });

async function openWelcome(page, { width, awayMs, levelUps }) {
  await page.addInitScript(({ sourceWidth }) => {
    localStorage.setItem('taskbar-legends:compact-window:v1', JSON.stringify({ version: 1, sourceWidth, sourceHeight: 160, zoom: 1, placement: 'free', anchorX: 1, anchorY: 1 }));
  }, { sourceWidth: width });
  await page.goto(base, { waitUntil: 'networkidle' });
  const result = await page.evaluate(async ({ awayMs, levelUps }) => {
    const game = window.__game;
    await game.whenReady();
    await document.fonts.ready;
    game.pause();
    game.setSeed(4721);
    const state = game.getState();
    if (levelUps) {
      state.partyIds = state.partyIds.length === 3 ? state.partyIds : state.partyIds.slice(0, 3);
      for (const hero of state.roster) {
        if (state.partyIds.includes(hero.id)) { hero.level = 1; hero.xp = 0; }
      }
    }
    game.load(state);
    game.freezeClock(0);
    const away = game.away(awayMs);
    game.freezeClock(2_000_000);
    return away;
  }, { awayMs, levelUps });
  await page.waitForSelector('[data-control="welcome-collect"]');
  await page.evaluate(async () => {
    await document.fonts.ready;
    const toast = document.getElementById('legendary-toast');
    if (toast) toast.hidden = true;
  });
  await page.mouse.move(0, 0);
  return result;
}

try {
  const shots = [
    { name: 'welcome-back-1280.png', width: 1280, height: 720, awayMs: (2 * 3600 + 16 * 60) * 1000, levelUps: false },
    { name: 'welcome-back-960.png', width: 960, height: 640, awayMs: (2 * 3600 + 16 * 60) * 1000, levelUps: false },
    { name: 'welcome-back-640.png', width: 640, height: 640, awayMs: (2 * 3600 + 16 * 60) * 1000, levelUps: false },
    { name: 'welcome-back-1280-levelups.png', width: 1280, height: 720, awayMs: 8 * 3600 * 1000, levelUps: true },
  ];
  for (const shot of shots) {
    const page = await browser.newPage({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const away = await openWelcome(page, shot);
    assert.ok((away.gold ?? 0) + (away.xp ?? 0) + (away.chests ?? 0) + (away.tickets ?? 0) > 0, `${shot.name} earned something`);
    if (shot.levelUps) {
      const leveled = (away.heroes ?? []).filter(hero => hero.levelAfter > hero.levelBefore).length;
      assert.ok(leveled >= 2, `${shot.name} expected several level-ups, got ${leveled}: ${JSON.stringify(away.heroes)}`);
    }
    const app = page.locator('#app');
    const box = await app.boundingBox();
    assert.ok(box, 'app is visible');
    const collect = page.locator('[data-control="welcome-collect"]');
    const collectBox = await collect.boundingBox();
    assert.ok(collectBox && collectBox.x >= box.x && collectBox.x + collectBox.width <= box.x + box.width + 1, `Collect stays inside the app at ${shot.width}`);
    await app.screenshot({ path: `${output}/${shot.name}` });
    assert.deepEqual(errors, [], errors.join('\n'));
    await page.close();
  }
} finally {
  await browser.close();
}
