/* global window, document, process, console, HTMLElement, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/combat-impact-juice';
const port = process.env.SHOT_PORT ?? '5196';
const url = process.env.BASE_URL ?? `http://127.0.0.1:${port}/`;
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH ?? '/usr/bin/google-chrome';
assert.ok(chrome, 'CHROMIUM_EXECUTABLE_PATH is required');
await mkdir(out, { recursive: true });

let server;
if (!process.env.BASE_URL) {
  server = spawn('npx', ['vite', '--port', port, '--strictPort', '--host', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let log = '';
  server.stdout?.on('data', chunk => { log += chunk; });
  server.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) break;
    } catch { /* vite is still binding the port */ }
    if (server.exitCode !== null) throw new Error(`vite exited ${server.exitCode}: ${log}`);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

const browser = await chromium.launch({
  executablePath: chrome,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const failures = [];

async function settle(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await document.fonts.load('700 12px Galmuri11');
    await document.fonts.load('16px Galmuri11');
  });
  await page.waitForTimeout(200);
}

async function shootLane(page, name, width) {
  await settle(page);
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: 0, y: 0, width, height: 160 } });
  const report = await page.evaluate(() => {
    const fontsReady = window.__game.getLayout().ui.fontsReady;
    const assetErrors = window.__game.getAssetErrors();
    const hasGalmuri = [...document.fonts].some(f => f.family.includes('Galmuri11') && f.status === 'loaded');
    const problems = [];
    if (!fontsReady) problems.push('ui fonts not ready');
    if (!hasGalmuri) problems.push('Galmuri11 not loaded');
    if (assetErrors.length) problems.push(`assets: ${assetErrors.join(',')}`);
    return problems;
  });
  console.log(`SHOT ${name} ${report.join(' | ') || 'ok'}`);
  if (report.length) failures.push(`${name}: ${report.join(' | ')}`);
}

async function seedShieldAbsorb(page) {
  const result = await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.tick = 100;
    state.phase = { kind: 'battle' };
    // Ensure enemies are in formation and ready to land deterministic impacts on tick 101.
    const hero0 = state.party[0];
    const hero1 = state.party[1];
    const enemy0 = state.enemies[0];
    const enemy1 = state.enemies[1] ?? state.enemies[0];
    if (!hero0 || !hero1 || !enemy0 || !enemy1) throw new Error('Missing units for shield shot');
    for (const enemy of state.enemies) {
      enemy.moving = false;
      enemy.x = Math.min(enemy.x, 420);
      enemy.atk = 42;
      enemy.critChance = 0;
    }
    hero0.hp = hero0.maxHp;
    hero0.def = 0;
    hero0.shield = 160;
    hero0.shieldTurns = 2;
    hero0.shieldUntilTick = 300;
    hero0.shieldProviderId = hero0.id;

    hero1.hp = hero1.maxHp;
    hero1.def = 0;
    hero1.shield = 18;
    hero1.shieldTurns = 2;
    hero1.shieldUntilTick = 300;
    hero1.shieldProviderId = hero0.id;

    // Schedule two simultaneous enemy attacks landing on tick 101:
    // enemy0 -> hero0 (full absorb, shield stays > 0 for lit rim + #d8f6ff flash)
    // enemy1 -> hero1 (partial absorb: BLK 18 + HP damage popup on same tick)
    enemy0.action = {
      state: 'windup',
      kind: 'attack',
      targetId: hero0.id,
      targetSide: 'hero',
      targetSlot: hero0.slot,
      startTick: 95,
      impactTick: 101,
      readyTick: 112,
      delivery: 'cast',
    };
    if (enemy1 !== enemy0) {
      enemy1.action = {
        state: 'windup',
        kind: 'attack',
        targetId: hero1.id,
        targetSide: 'hero',
        targetSlot: hero1.slot,
        startTick: 95,
        impactTick: 101,
        readyTick: 112,
        delivery: 'cast',
      };
    }
    game.load(state);
    const after = game.step(1);
    const absorbs = after.events.filter(e => e.data.type === 'shieldAbsorb');
    const hits = after.events.filter(e => e.data.type === 'hit' && e.data.targetId === hero1.id);
    return {
      absorbs: absorbs.map(e => e.data),
      partialHits: hits.map(e => e.data),
      hero0Shield: after.party[0]?.shield,
      hero1Shield: after.party[1]?.shield,
    };
  });
  console.log('SHIELD_SEED', JSON.stringify(result));
  assert.ok(result.absorbs.length >= 2, `Expected >=2 shieldAbsorb events, got ${result.absorbs.length}`);
  assert.ok(result.partialHits.length >= 1, `Expected partial-absorb hit on hero1, got ${result.partialHits.length}`);
  assert.ok((result.hero0Shield ?? 0) > 0, 'Expected hero0 to retain remaining shield for rim highlight');
}

async function seedStageClearBanner(page) {
  await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 1;
    state.progress = { kind: 'PUSHING', stage: 2 };
    state.phase = { kind: 'rest', remainingTicks: 10, next: 'encounter' };
    state.tick = 104;
    state.eventSeq += 1;
    state.events.push({
      seq: state.eventSeq,
      tick: 102,
      data: { type: 'clear', stage: 1, first: true, durationSeconds: 18 },
    });
    game.load(state);
  });
}

async function seedBossReadyBanner(page) {
  await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 9;
    state.progress = { kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 };
    state.tick = 104;
    state.eventSeq += 1;
    state.events.push({
      seq: state.eventSeq,
      tick: 102,
      data: { type: 'clear', stage: 9, first: true, durationSeconds: 20 },
    });
    game.load(state);
  });
}

async function seedBiome(page, kind) {
  await page.evaluate(async biomeKind => {
    const { createState } = await import('/src/core/game.ts');
    const { beginEncounter } = await import('/src/core/combat.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    if (biomeKind === 'boss') {
      state.highestCleared = 9;
      state.progress = { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 };
    } else if (biomeKind === 'hexes') {
      state.highestCleared = 20;
      state.progress = {
        kind: 'HALL',
        stage: 11,
        hall: 'hexes',
        floor: 1,
        activeFloor: 1,
        campaign: { kind: 'COMPLETE', stage: 20 },
      };
    } else if (biomeKind === 'chapter2') {
      state.highestCleared = 10;
      state.progress = { kind: 'PUSHING', stage: 11 };
    }
    beginEncounter(state);
    for (const enemy of state.enemies) {
      enemy.moving = false;
      enemy.x = Math.min(enemy.x, 420);
    }
    state.tick = 201; // tick % 7 === 5 -> calm flame state; wait: tick 203 % 7 === 0 -> bright flicker frame
    state.tick = 203;
    game.load(state);
  }, kind);
}

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      locale: 'en-US',
    });
    await context.addInitScript(sourceWidth => {
      localStorage.clear();
      localStorage.setItem('taskbar-legends:compact-window:v1', JSON.stringify({
        version: 1,
        sourceWidth,
        sourceHeight: 160,
        zoom: 1,
        placement: 'free',
        anchorX: 1,
        anchorY: 1,
      }));
    }, width);
    const page = await context.newPage();
    await page.route('**/favicon.ico', route => route.fulfill({ status: 204 }));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
    });
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    await page.goto(url, { waitUntil: 'networkidle' });

    await seedShieldAbsorb(page);
    await shootLane(page, `shield-absorb-${width}`, width);

    await seedStageClearBanner(page);
    await shootLane(page, `stage-clear-banner-${width}`, width);

    await seedBossReadyBanner(page);
    await shootLane(page, `boss-ready-banner-${width}`, width);

    await seedBiome(page, 'boss');
    await shootLane(page, `biome-boss-arena-${width}`, width);

    await seedBiome(page, 'hexes');
    await shootLane(page, `biome-hall-hexes-${width}`, width);

    await seedBiome(page, 'chapter2');
    await shootLane(page, `biome-chapter2-${width}`, width);

    if (errors.length) failures.push(`${width} errors: ${errors.join(' | ')}`);
    await context.close();
  }
} finally {
  await browser.close();
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill('SIGTERM'); }
  }
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('combat-impact-juice shots ok');
