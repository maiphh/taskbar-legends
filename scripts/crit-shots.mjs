/* global process, window, document, console, setTimeout, clearTimeout */
import { mkdir } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const shotDir = 'docs/screenshots/crit';
const videoOut = process.env.CRIT_VIDEO ?? '/workspace/vfx-research/crit-battle.mp4';
const tmpDir = resolve('.grok-run/crit/capture');
const BG = '0x101c27';
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH || '/usr/bin/google-chrome';

await mkdir(shotDir, { recursive: true });
await mkdir(tmpDir, { recursive: true });
await mkdir('/workspace/vfx-research', { recursive: true });

async function ensureVite() {
  if (process.env.BASE_URL) return { url: process.env.BASE_URL, child: null };
  const child = spawn('npx', ['vite', '--port', '5173', '--strictPort', '--host', '127.0.0.1'], {
    cwd: resolve('.'), stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((ok, err) => {
    const timer = setTimeout(() => err(new Error('vite start timeout')), 20000);
    const onData = (buf) => {
      if (String(buf).includes('localhost:5173') || String(buf).includes('127.0.0.1:5173')) {
        clearTimeout(timer); ok();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => { clearTimeout(timer); err(new Error(`vite exited ${code}`)); });
  });
  return { url: 'http://127.0.0.1:5173/', child };
}

const { url, child: vite } = await ensureVite();

function startFight(state) {
  const ids = ['mw1', 'hu1', 'wiz'];
  for (const id of ids) {
    const hero = state.roster.find(item => item.id === id);
    if (hero) { hero.level = 12; hero.stars = 2; }
    else state.roster.push({ id, level: 12, xp: 0, stars: 2, equipment: { weapon: null, armor: null, charm: null } });
  }
  state.partyIds = ids;
  state.highestCleared = 9;
  state.progress = { kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 };
  delete state.farmClock; delete state.encounterFarmContext;
  if (state.phase?.kind === 'farmPad') state.phase = { kind: 'rest', remainingTicks: 20, next: 'encounter' };
}

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});

async function battlePage(record) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
    ...(record ? { recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } } } : {}),
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  return { context, page };
}

async function ready(page, seed = 404) {
  await page.evaluate(async (seedValue) => {
    await window.__game.whenReady();
    window.__game.pause();
    window.__game.setSeed(seedValue);
    document.body.style.background = '#101c27';
    document.documentElement.style.background = '#101c27';
    const notice = document.getElementById('notice');
    if (notice) notice.textContent = '';
  }, seed);
}

async function canvasClip(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('#game, canvas');
    if (!canvas) throw new Error('missing canvas');
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.floor(rect.left)),
      y: Math.max(0, Math.floor(rect.top)),
      width: Math.min(1280, Math.ceil(rect.width)),
      height: Math.min(720, Math.ceil(rect.height)),
    };
  });
}

async function stageBattle(page, critChance) {
  return page.evaluate(async ({ chance }) => {
    const game = window.__game;
    const { skipGuide } = await import('/src/core/quests.ts');
    const state = game.getState();
    skipGuide(state, state.quests.step, true);
    // inline startFight
    const ids = ['mw1', 'hu1', 'wiz'];
    for (const id of ids) {
      const hero = state.roster.find(item => item.id === id);
      if (hero) { hero.level = 12; hero.stars = 2; }
      else state.roster.push({ id, level: 12, xp: 0, stars: 2, equipment: { weapon: null, armor: null, charm: null } });
    }
    state.partyIds = ids;
    state.highestCleared = 9;
    state.progress = { kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 };
    delete state.farmClock; delete state.encounterFarmContext;
    if (state.phase?.kind === 'farmPad') state.phase = { kind: 'rest', remainingTicks: 20, next: 'encounter' };
    game.load(state);
    game.input({ type: 'retry' });
    game.openPanel(null);
    document.getElementById('management')?.setAttribute('hidden', '');
    const live = game.getState();
    for (const hero of live.party) {
      hero.critChance = chance;
      hero.critDamage = 1.5;
      hero.mana = 80;
      hero.gauge = 50;
    }
    for (const enemy of live.enemies) { enemy.critChance = 0; enemy.hp = enemy.maxHp = Math.max(enemy.maxHp, 4000); }
    const tank = live.party[0], foe = live.enemies.find(unit => unit.boss) ?? live.enemies[0];
    if (tank && foe) { foe.moving = false; foe.x = tank.x + 72; }
    game.load(live);
    game.openPanel(null);
    let found = false;
    for (let i = 0; i < 900; i += 1) {
      game.step(1);
      const events = game.getEvents();
      const wantCrit = chance >= 1;
      found = events.some(event => event.data.type === 'hit' && !event.data.dot && event.data.attackerId.startsWith('hero-')
        && (wantCrit ? event.data.crit === true : !event.data.crit)
        && (event.combatTick ?? event.tick) >= game.getState().tick - 8);
      if (found) break;
    }
    const notice = document.getElementById('notice');
    if (notice) notice.textContent = '';
    document.body.style.background = '#101c27';
    return found;
  }, { chance: critChance, startFight: String(startFight) });
}

const { context: shotCtx, page: shotPage } = await battlePage(false);
await ready(shotPage);
const clip = await canvasClip(shotPage);
const normalFound = await stageBattle(shotPage, 0);
await shotPage.waitForTimeout(80);
await shotPage.screenshot({ path: `${shotDir}/crit-1280-battle-normal.png`, clip });
const critFound = await stageBattle(shotPage, 1);
await shotPage.waitForTimeout(80);
await shotPage.screenshot({ path: `${shotDir}/crit-1280-battle-crit.png`, clip });
if (!normalFound || !critFound) console.warn(JSON.stringify({ warning: 'missing label', normalFound, critFound }));
await shotCtx.close();

async function statsShot(width, height, name) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const game = window.__game;
    await game.whenReady(); game.pause(); game.setSeed(4721);
    const state = game.getState();
    const { blankEquipment, chest, equip } = await import('/src/core/economy.ts');
    const { skipGuide } = await import('/src/core/quests.ts');
    skipGuide(state, state.quests.step, true);
    const hero = state.roster.find(item => item.id === 'hu1') ?? state.roster[0];
    hero.level = 20; hero.stars = 3; hero.xp = 1000; hero.equipment = blankEquipment();
    state.partyIds = [hero.id, 'priest', 'mw2'];
    for (let i = 0; i < 12; i += 1) chest(state, 4);
    let charm = state.inventory.find(item => item.slot === 'charm');
    if (!charm) throw new Error('no charm from chests');
    charm.rarity = 'rare';
    charm.templateId = 'gear.charm.rare';
    charm.level = 2;
    charm.stats = { hp: 0, atk: 0, def: 0, atkPct: 0, hpPct: 0, speedPct: 0, critChance: 0.04, critDamage: 0.2 };
    equip(state, hero.id, charm.id);
    game.load(state);
    game.openPanel('heroes');
    window.__management.freezeAnimation(true);
  });
  const root = page.locator('#management');
  await root.locator('.hero-profile img.px-portrait').waitFor();
  await root.locator('[data-control="open-stats"]').click();
  await root.getByText('Crit chance').waitFor();
  await page.mouse.move(0, 0);
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.screenshot({ path: `${shotDir}/${name}` });
  await page.close();
}

await statsShot(1280, 720, 'crit-1280-stats.png');
await statsShot(960, 640, 'crit-960-stats.png');

const { context: vidCtx, page: vidPage } = await battlePage(true);
await ready(vidPage, 808);
await vidPage.evaluate(async () => {
  const game = window.__game;
  const { skipGuide } = await import('/src/core/quests.ts');
  const state = game.getState();
  skipGuide(state, state.quests.step, true);
  const ids = ['mw1', 'hu1', 'wiz'];
  for (const id of ids) {
    const hero = state.roster.find(item => item.id === id);
    if (hero) { hero.level = 14; hero.stars = 3; }
    else state.roster.push({ id, level: 14, xp: 0, stars: 3, equipment: { weapon: null, armor: null, charm: null } });
  }
  state.partyIds = ids;
  state.highestCleared = 9;
  state.progress = { kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 };
  delete state.farmClock; delete state.encounterFarmContext;
  game.load(state);
  game.input({ type: 'retry' });
  const live = game.getState();
  for (const hero of live.party) { hero.critChance = 0.45; hero.critDamage = 1.5; hero.mana = 80; }
  for (const enemy of live.enemies) { enemy.hp = enemy.maxHp = Math.max(enemy.maxHp * 8, 8000); }
  game.load(live);
  game.openPanel(null);
  document.getElementById('management')?.setAttribute('hidden', '');
  const notice = document.getElementById('notice');
  if (notice) notice.textContent = '';
  document.body.style.background = '#101c27';
  game.resume();
});
await vidPage.waitForTimeout(21000);
const video = vidPage.video();
await vidPage.close();
await vidCtx.close();
await browser.close();
const src = video ? await video.path() : null;
if (!src) throw new Error('Playwright did not record a video');
const crop = `crop=${clip.width}:${clip.height}:${clip.x}:${clip.y},scale=iw*2:ih*2:flags=neighbor,pad=1280:720:(1280-iw)/2:(720-ih)/2:${BG},format=yuv420p`;
const cut = spawnSync('ffmpeg', [
  '-y', '-ss', '1.0', '-i', src, '-t', '20',
  '-vf', crop,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  videoOut,
], { encoding: 'utf8' });
if (cut.status !== 0) throw new Error(`ffmpeg failed: ${cut.stderr}`);
for (const file of ['crit-1280-battle-normal.png', 'crit-1280-battle-crit.png']) {
  const path = `${shotDir}/${file}`;
  const scaled = spawnSync('ffmpeg', ['-y', '-i', path, '-vf', 'scale=iw*2:ih*2:flags=neighbor', path + '.tmp.png'], { encoding: 'utf8' });
  if (scaled.status !== 0) throw new Error(`screenshot scale failed: ${scaled.stderr}`);
  spawnSync('mv', [path + '.tmp.png', path], { encoding: 'utf8' });
}
if (vite) { vite.stdout?.destroy(); vite.stderr?.destroy(); vite.kill('SIGTERM'); }
console.log(JSON.stringify({ shots: shotDir, video: videoOut, clip, normalFound, critFound, source: src }, null, 2));
