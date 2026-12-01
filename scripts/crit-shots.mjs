/* global process, window, document, console, setTimeout, clearTimeout, localStorage */
import { mkdir } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const shotDir = 'docs/screenshots/crit';
const videoOut = process.env.CRIT_VIDEO ?? '/workspace/vfx-research/crit-battle-v2.mp4';
const tmpDir = resolve('.grok-run/crit/capture');
const BG = '0x101c27';
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH || '/usr/bin/google-chrome';
const PREFS_KEY = 'taskbar-legends:compact-window:v1';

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

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});

async function battlePage(record, sourceWidth = 640, viewport = { width: 1280, height: 720 }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
    ...(record ? { recordVideo: { dir: tmpDir, size: viewport } } : {}),
  });
  await context.addInitScript(({ key, sourceWidth: width }) => {
    localStorage.setItem(key, JSON.stringify({
      version: 1, sourceWidth: width, sourceHeight: 160, zoom: 1, placement: 'free', anchorX: 1, anchorY: 1,
    }));
  }, { key: PREFS_KEY, sourceWidth });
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

async function canvasClip(page, maxWidth = 1280) {
  return page.evaluate((cap) => {
    const canvas = document.querySelector('#game, canvas');
    if (!canvas) throw new Error('missing canvas');
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.floor(rect.left)),
      y: Math.max(0, Math.floor(rect.top)),
      width: Math.min(cap, Math.ceil(rect.width)),
      height: Math.min(720, Math.ceil(rect.height)),
    };
  }, maxWidth);
}

async function stageBattle(page, { chance, boss = true }) {
  return page.evaluate(async ({ chance: critChance, boss: wantBoss }) => {
    const game = window.__game;
    const { skipGuide } = await import('/src/core/quests.ts');
    const { beginEncounter, spawnWave } = await import('/src/core/combat.ts');
    const state = game.getState();
    skipGuide(state, state.quests.step, true);
    const ids = ['mw1', 'hu1', 'wiz'];
    for (const id of ids) {
      const hero = state.roster.find(item => item.id === id);
      if (hero) { hero.level = 12; hero.stars = 2; }
      else state.roster.push({ id, level: 12, xp: 0, stars: 2, equipment: { weapon: null, armor: null, charm: null } });
    }
    state.partyIds = ids;
    delete state.farmClock; delete state.encounterFarmContext;
    if (state.phase?.kind === 'farmPad') state.phase = { kind: 'rest', remainingTicks: 20, next: 'encounter' };
    if (wantBoss) {
      state.highestCleared = 9;
      state.progress = { kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 };
      game.load(state);
      game.input({ type: 'retry' });
    } else {
      state.highestCleared = 8;
      state.progress = { kind: 'PUSHING', stage: 9 };
      state.wave = 1;
      game.load(state);
      const live = game.getState();
      beginEncounter(live);
      spawnWave(live);
      if (live.enemies[0]) live.enemies = [live.enemies[0]];
      game.load(live);
    }
    game.openPanel(null);
    document.getElementById('management')?.setAttribute('hidden', '');
    const live = game.getState();
    for (const hero of live.party) {
      hero.critChance = critChance;
      hero.critDamage = 1.5;
      hero.mana = 80;
      hero.gauge = 50;
    }
    for (const enemy of live.enemies) { enemy.critChance = 0; enemy.hp = enemy.maxHp = Math.max(enemy.maxHp, 4000); }
    const tank = live.party[0], foe = live.enemies.find(unit => wantBoss ? unit.boss : true) ?? live.enemies[0];
    if (tank && foe) { foe.moving = false; foe.x = tank.x + 72; }
    game.load(live);
    game.openPanel(null);
    let found = false;
    for (let i = 0; i < 900; i += 1) {
      game.step(1);
      const now = game.getState().tick;
      const events = game.getEvents();
      const wantCrit = critChance >= 1;
      found = events.some((event) => {
        if (event.data.type !== 'hit' || event.data.dot || !event.data.attackerId.startsWith('hero-')) return false;
        if (wantCrit ? event.data.crit !== true : event.data.crit) return false;
        const age = now - (event.combatTick ?? event.tick);
        return age >= 4 && age <= 8;
      });
      if (found) break;
    }
    const notice = document.getElementById('notice');
    if (notice) notice.textContent = '';
    document.body.style.background = '#101c27';
    return found;
  }, { chance, boss });
}

function scaleShot(path) {
  const tmp = `${path}.tmp.png`;
  const scaled = spawnSync('ffmpeg', ['-y', '-i', path, '-vf', 'scale=iw*2:ih*2:flags=neighbor', tmp], { encoding: 'utf8' });
  if (scaled.status !== 0) throw new Error(`screenshot scale failed: ${scaled.stderr}`);
  spawnSync('mv', [tmp, path], { encoding: 'utf8' });
}

const found = {};
async function captureSet(sourceWidth, viewportWidth, prefix) {
  let clip = null;
  const shots = [
    [`${prefix}-battle-normal.png`, { chance: 0, boss: true }],
    [`${prefix}-battle-crit.png`, { chance: 1, boss: true }],
    [`${prefix}-battle-grunt-crit.png`, { chance: 1, boss: false }],
  ];
  for (const [name, opts] of shots) {
    const { context, page } = await battlePage(false, sourceWidth, { width: viewportWidth, height: 720 });
    await ready(page);
    clip = await canvasClip(page, viewportWidth);
    found[name] = await stageBattle(page, opts);
    const dest = `${shotDir}/${name}`;
    await page.screenshot({ path: dest, clip });
    scaleShot(dest);
    await context.close();
  }
  return clip;
}

const clip = await captureSet(640, 1280, 'crit-1280');
await captureSet(960, 960, 'crit-960');

async function stageBurst(page) {
  found['setup'] = await stageBattle(page, { chance: 1, boss: true });
  return page.evaluate(() => {
    const game = window.__game;
    const live = game.getState();
    const foe = live.enemies.find(unit => unit.boss) ?? live.enemies[0];
    const hero = live.party[0];
    if (!foe || !hero) return false;
    const now = live.tick;
    let seq = live.eventSeq;
    const hits = [
      { age: 12, amount: 95, crit: true },
      { age: 10, amount: 31, crit: false },
      { age: 6, amount: 71, crit: true },
      { age: 5, amount: 18, crit: false },
      { age: 1, amount: 48, crit: true },
      { age: 0, amount: 63, crit: false },
    ];
    for (const hit of hits) {
      const tick = Math.max(0, now - hit.age);
      live.events.push({
        seq: ++seq, tick, combatTick: tick, combatEncounter: live.encounter,
        data: { type: 'hit', attackerId: hero.id, targetId: foe.id, damage: hit.amount, side: 'hero', crit: hit.crit },
      });
    }
    live.eventSeq = seq;
    foe.hp = Math.max(foe.hp, 2000);
    game.load(live);
    game.openPanel(null);
    document.getElementById('management')?.setAttribute('hidden', '');
    return true;
  });
}

for (const [sourceWidth, viewportWidth, name] of [[640, 1280, 'crit-1280-battle-burst.png'], [960, 960, 'crit-960-battle-burst.png']]) {
  const { context, page } = await battlePage(false, sourceWidth, { width: viewportWidth, height: 720 });
  await ready(page, 909);
  const burstClip = await canvasClip(page, viewportWidth);
  found[name] = await stageBurst(page);
  const dest = `${shotDir}/${name}`;
  await page.screenshot({ path: dest, clip: burstClip });
  scaleShot(dest);
  await context.close();
}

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

if (process.env.CRIT_STILLS_ONLY) {
  if (vite) { vite.stdout?.destroy(); vite.stderr?.destroy(); vite.kill('SIGTERM'); }
  const missingEarly = Object.entries(found).filter(([, ok]) => !ok).map(([name]) => name);
  if (missingEarly.length) console.warn(JSON.stringify({ warning: 'missing label', missing: missingEarly }));
  console.log(JSON.stringify({ shots: shotDir, video: null, clip, found }, null, 2));
  process.exit(0);
}
const { context: vidCtx, page: vidPage } = await battlePage(true, 640, { width: 1280, height: 720 });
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
  for (const hero of live.party) { hero.critChance = 0.55; hero.critDamage = 1.5; hero.mana = 80; hero.attackTicks = Math.min(hero.attackTicks, 10); hero.gauge = 70; }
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
if (vite) { vite.stdout?.destroy(); vite.stderr?.destroy(); vite.kill('SIGTERM'); }
const missing = Object.entries(found).filter(([, ok]) => !ok).map(([name]) => name);
if (missing.length) console.warn(JSON.stringify({ warning: 'missing label', missing }));
console.log(JSON.stringify({ shots: shotDir, video: videoOut, clip, found, source: src }, null, 2));
