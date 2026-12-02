/* global process, window, document, localStorage */
import { chromium } from 'playwright';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const out = 'docs/screenshots/turns';
const video = '/workspace/vfx-research/turns-battle.mp4';
const temp = await mkdtemp(join(tmpdir(), 'turns-video-'));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] });
const url = process.env.BASE_URL ?? 'http://localhost:5173/';

async function open(width, record = false) {
  const viewport = { width, height: 720 };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1,
    ...(record ? { recordVideo: { dir: temp, size: viewport } } : {}) });
  await context.addInitScript(width => localStorage.setItem('taskbar-legends:compact-window:v1', JSON.stringify({
    version: 1, sourceWidth: width / 2, sourceHeight: 160, zoom: 2, placement: 'free', anchorX: 1, anchorY: 1,
  })), width);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    await window.__game.whenReady();
    window.__game.pause();
    window.__game.setSeed(404);
    await document.fonts.ready;
  });
  return { context, page };
}

async function battle(page, boss = false) {
  await page.evaluate(async bossFight => {
    const game = window.__game, state = game.getState();
    const { skipGuide } = await import('/src/core/quests.ts');
    const { beginEncounter } = await import('/src/core/combat.ts');
    skipGuide(state, state.quests.step, true);
    state.partyIds = ['mw1', 'hu1', 'wiz'];
    for (const hero of state.roster) { hero.level = 12; hero.stars = 2; }
    state.highestCleared = bossFight ? 9 : 8;
    state.progress = bossFight ? { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 } : { kind: 'PUSHING', stage: 9 };
    beginEncounter(state);
    for (const unit of state.enemies) unit.hp = unit.maxHp = 5000;
    game.load(state);
    game.openPanel(null);
    for (let i = 0; i < 600; i++) {
      const live = game.step(1);
      const casting = live.party.some(unit => unit.action?.state === 'recovery' && unit.action.impactTick === live.tick);
      if (casting && live.party.some(unit => Object.values(unit.cooldowns ?? {}).some(left => left > 0))) return;
    }
    throw new Error('No hero signature impact in capture window');
  }, boss);
}

async function stats(page) {
  await page.evaluate(async () => {
    const game = window.__game;
    const state = game.getState();
    const { equip } = await import('/src/core/economy.ts');
    const { skipGuide } = await import('/src/core/quests.ts');
    skipGuide(state, state.quests.step, true);
    state.partyIds = ['mw1', 'mw2', 'priest'];
    const charm = state.inventory.find(item => item.slot === 'charm');
    charm.stats.atkPct = 0;
    charm.stats.speedPct = 0.06;
    equip(state, 'mw1', charm.id);
    game.load(state);
    game.openPanel('heroes');
    window.__management.freezeAnimation(true);
  });
  const root = page.locator('#management');
  await root.locator('[data-control="open-stats"]').click();
  const spd = root.locator('.hero-stats div').filter({ has: page.getByText('SPD', { exact: true }) });
  if (!(await spd.innerText()).includes('100 + 6')) throw new Error('Incorrect SPD split in Stats tab');
  await page.mouse.move(0, 0);
}

try {
  for (const width of [1280, 960]) {
    const { page, context } = await open(width);
    await battle(page);
    const lane = page.locator('#game');
    await lane.screenshot({ path: out + '/turns-' + width + '-battle.png' });
    if (width === 1280) {
      await battle(page, true);
      await lane.screenshot({ path: out + '/turns-1280-boss.png' });
    }
    await stats(page);
    await page.locator('#management').screenshot({ path: out + '/turns-' + width + '-stats.png' });
    await context.close();
  }
  if (!process.env.TURNS_STILLS_ONLY) {
    const { page, context } = await open(1280, true);
    await battle(page);
    const rect = await page.locator('#game').boundingBox();
    await page.evaluate(() => window.__game.resume());
    await page.waitForTimeout(25000);
    const recording = page.video();
    await context.close();
    await mkdir(dirname(video), { recursive: true });
    const crop = 'crop=' + [rect.width, rect.height, rect.x, rect.y].map(Math.floor).join(':');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-sseof', '-24', '-i', await recording.path(), '-t', '24',
      '-vf', crop + ',pad=1280:720:(ow-iw)/2:(oh-ih)/2:0x101c27', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video]);
  }
} finally {
  await browser.close();
  await rm(temp, { recursive: true, force: true });
}
