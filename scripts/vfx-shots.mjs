/* global process, window, document, console */
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173/';
const shotDir = 'docs/screenshots/vfx';
const videoOut = process.env.VFX_VIDEO ?? '/workspace/vfx-research/pvfx-gameplay.mp4';
const tmpDir = resolve('.grok-run/vfx/capture');
const BG = '0x101c27';

await mkdir(shotDir, { recursive: true });
await mkdir(tmpDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});

const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  reducedMotion: 'no-preference',
  recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(async () => {
  await window.__game.whenReady();
  window.__game.pause();
  window.__game.setSeed(404);
  document.body.style.background = '#101c27';
  document.documentElement.style.background = '#101c27';
  const notice = document.getElementById('notice');
  if (notice) notice.textContent = '';
});

await page.evaluate(() => {
  const game = window.__game;
  const state = game.getState();
  const ids = ['mw2', 'ew1', 'priest'];
  for (const id of ids) {
    const hero = state.roster.find(item => item.id === id);
    if (hero) { hero.level = 10; hero.stars = 2; }
    else state.roster.push({ id, level: 10, xp: 0, stars: 2, equipment: { weapon: null, armor: null, charm: null } });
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
  const notice = document.getElementById('notice');
  if (notice) notice.textContent = '';
  const live = game.getState();
  for (const hero of live.party) { hero.mana = 80; hero.gauge = 50; }
  const tick = live.tick;
  const stamp = (unit, statuses) => {
    if (!unit) return;
    unit.statuses = statuses.map((status, index) => ({
      id: status.id, sourceId: status.sourceId ?? 'shot', targetId: unit.id,
      stacks: status.stacks ?? 1, magnitude: status.magnitude ?? 0, turnsLeft: status.turnsLeft,
      ...(status.display ? { display: status.display } : {}), appliedAtTick: tick + index,
    }));
  };
  const tank = live.party.find(unit => unit.sourceId === 'mw2');
  const debuffer = live.party.find(unit => unit.sourceId === 'ew1');
  const priest = live.party.find(unit => unit.sourceId === 'priest');
  const boss = live.enemies.find(unit => unit.boss) ?? live.enemies[0];
  stamp(tank, [
    { id: 'atkUp', magnitude: 0.15, turnsLeft: 3 },
    { id: 'dmgReduction', magnitude: 0.1, turnsLeft: 2 },
    { id: 'shield', magnitude: 0, turnsLeft: 2 },
  ]);
  stamp(priest, [{ id: 'hot', magnitude: 0.05, turnsLeft: 3 }]);
  stamp(debuffer, [
    { id: 'steadfast', magnitude: 1, turnsLeft: 2 },
    { id: 'atkDown', magnitude: 0.2, turnsLeft: 3 },
    { id: 'defDown', magnitude: 0.2, turnsLeft: 3 },
  ]);
  stamp(boss, [
    { id: 'atkDown', magnitude: 0.2, turnsLeft: 3 },
    { id: 'defDown', magnitude: 0.2, turnsLeft: 3, display: 'crushed' },
    { id: 'dot', magnitude: 0.04, turnsLeft: 2, stacks: 2 },
    { id: 'spdDown', magnitude: 0.2, turnsLeft: 2 },
  ]);
  if (boss) { boss.moving = false; if (tank) boss.x = tank.x + 64; }
  game.load(live);
  game.openPanel(null);
  document.getElementById('management')?.setAttribute('hidden', '');
  if (notice) notice.textContent = '';
  document.body.style.background = '#101c27';
});

const clip = await page.evaluate(() => {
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

await page.waitForTimeout(800);
await page.screenshot({ path: `${shotDir}/vfx-buffs-debuffs.png`, clip });

await page.evaluate(() => window.__game.resume());

let skillShot = false;
const started = Date.now();
while (Date.now() - started < 32_000) {
  await page.waitForTimeout(400);
  if (skillShot) continue;
  const acting = await page.evaluate(() => {
    const state = window.__game.getState();
    return [...state.party, ...state.enemies].some(unit => unit.action?.state === 'windup' || unit.action?.state === 'recovery' || unit.specialAction);
  });
  if (acting) {
    await page.screenshot({ path: `${shotDir}/vfx-skill-cast.png`, clip });
    skillShot = true;
  }
}
if (!skillShot) await page.screenshot({ path: `${shotDir}/vfx-skill-cast.png`, clip });

await page.close();
const video = page.video();
await context.close();
await browser.close();
const src = video ? await video.path() : null;
if (!src) throw new Error('Playwright did not record a video');

const crop = `crop=${clip.width}:${clip.height}:${clip.x}:${clip.y},scale=iw*2:ih*2:flags=neighbor,pad=1280:720:(1280-iw)/2:(720-ih)/2:${BG},format=yuv420p`;
const cut = spawnSync('ffmpeg', [
  '-y', '-ss', '1.40', '-i', src, '-t', '30',
  '-vf', crop,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  videoOut,
], { encoding: 'utf8' });
if (cut.status !== 0) throw new Error(`ffmpeg failed: ${cut.stderr}`);
for (const file of ['vfx-buffs-debuffs.png', 'vfx-skill-cast.png']) {
  const path = `${shotDir}/${file}`;
  const scaled = spawnSync('ffmpeg', ['-y', '-i', path, '-vf', 'scale=iw*2:ih*2:flags=neighbor', path + '.tmp.png'], { encoding: 'utf8' });
  if (scaled.status !== 0) throw new Error(`screenshot scale failed: ${scaled.stderr}`);
  spawnSync('mv', [path + '.tmp.png', path], { encoding: 'utf8' });
}
console.log(JSON.stringify({ shots: shotDir, video: videoOut, clip, source: src }, null, 2));
