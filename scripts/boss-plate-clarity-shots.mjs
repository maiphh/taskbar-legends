/* global window, document, process, console, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/boss-plate-clarity';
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
    } catch { /* vite is still binding */ }
    if (server.exitCode !== null) throw new Error(`vite exited ${server.exitCode}: ${log}`);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

const browser = await chromium.launch({
  executablePath: chrome,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('700 12px Galmuri11');
    await document.fonts.load('12px Galmuri11');
  });
  await page.waitForTimeout(150);
}

async function captureLane(page, filename, width) {
  await settle(page);
  const layout = await page.evaluate(() => window.__game.getLayout());
  assert.equal(layout.width, width, `Expected canvas logical width ${width}, got ${layout.width}`);
  await page.screenshot({ path: `${out}/${filename}`, clip: { x: 0, y: 0, width, height: 160 } });
  console.log(`CAPTURED ${filename} (${layout.width}x${layout.height})`);
}

/**
 * Scene 1: Campaign Stage 1-10 (Gorm, the Ashen Brute) mid-fight:
 * - 0:14 normal cream countdown
 * - 30% enrage threshold notch
 * - Boss HP delayed damage trail after a chunk hit (frozen while paused)
 * - Tank mw2 with a proportional cyan shield segment inside its HP bar
 */
async function setupCampaignActive(page) {
  return page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { beginEncounter } = await import('/src/core/combat.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { ticksForSeconds } = await import('/src/config.ts');
    const { bossHpBar } = await import('/src/core/selectors.ts');
    const { enemyFormationX } = await import('/src/core/party-combat.ts');

    const game = window.__game;
    await game.whenReady();
    game.pause();

    const state = createState(101);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 9;
    state.progress = { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 };
    for (const hero of state.roster) { hero.level = 12; hero.evolve = 2; }
    beginEncounter(state);

    // Put boss and adds in formation, mid-fight at 8s elapsed (0:14 remaining).
    state.stageStartedTick = 0;
    state.tick = ticksForSeconds(8);
    const boss = state.enemies.find(unit => unit.boss);
    if (!boss) throw new Error('Expected campaign boss');
    for (const enemy of state.enemies) {
      enemy.moving = false;
      enemy.x = enemyFormationX(enemy.slot);
      enemy.action = { state: 'idle' };
      enemy.gauge = 3200;
    }
    boss.hp = Math.round(boss.maxHp * 0.78);

    const tank = state.party.find(unit => unit.sourceId === 'mw2');
    const striker = state.party.find(unit => unit.sourceId === 'mw1');
    const priest = state.party.find(unit => unit.sourceId === 'priest');
    if (!tank || !striker || !priest) throw new Error('Expected starter party');

    // Tank has partial HP + proportional cyan shield segment.
    tank.hp = Math.round(tank.maxHp * 0.76);
    tank.shield = Math.round(tank.maxHp * 0.38);
    tank.shieldTurns = 2;
    tank.shieldUntilTick = state.tick + ticksForSeconds(8);
    tank.gauge = 6800;

    // Striker is poised to land a chunk hit on the boss on the very next tick.
    striker.atk = Math.max(striker.atk, Math.round(boss.maxHp * 0.24));
    striker.critChance = 0;
    striker.gauge = 9000;
    striker.action = {
      state: 'windup',
      kind: 'attack',
      targetId: boss.id,
      targetSide: 'enemy',
      targetSlot: boss.slot,
      targetCount: state.enemies.length,
      startTick: state.tick - 6,
      impactTick: state.tick + 1,
      delivery: 'leap',
    };
    priest.gauge = 5200;

    // Frame 1 (loaded while paused) anchors boss HpTrailTracker at 78% HP.
    game.load(state);
    // Step 1 tick while paused: striker lands the chunk hit, dropping boss HP while trail stays frozen at 78%.
    const after = game.step(1);
    const bar = bossHpBar(after);
    const afterTank = after.party.find(unit => unit.sourceId === 'mw2');
    return {
      bar,
      tankShield: afterTank?.shield ?? 0,
      bossBeforeHp: boss.hp,
      bossAfterHp: bar?.hp ?? 0,
    };
  });
}

/**
 * Scene 2: Campaign Stage 1-10 critical state:
 * - 0:04 red critical countdown
 * - Boss HP near enrage (35%, warm orange notch) + CLEAVE! telegraph
 * - Recent shieldAbsorb event highlighting tank HP bar with a cyan rim pulse (even at shield === 0)
 */
async function setupUrgentAbsorb(page) {
  return page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { beginEncounter } = await import('/src/core/combat.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { ticksForSeconds } = await import('/src/config.ts');
    const { bossHpBar } = await import('/src/core/selectors.ts');
    const { enemyFormationX } = await import('/src/core/party-combat.ts');

    const game = window.__game;
    await game.whenReady();
    game.pause();

    const state = createState(102);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 9;
    state.progress = { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 };
    for (const hero of state.roster) { hero.level = 12; hero.evolve = 2; }
    beginEncounter(state);

    // 18s elapsed -> 4s remaining (0:04), tick=360 -> Math.floor(360/4)%2 === 0 -> crisp #ff6b68 red.
    state.stageStartedTick = 0;
    state.tick = ticksForSeconds(18);
    const boss = state.enemies.find(unit => unit.boss);
    const tank = state.party.find(unit => unit.sourceId === 'mw2');
    const striker = state.party.find(unit => unit.sourceId === 'mw1');
    if (!boss || !tank || !striker) throw new Error('Expected boss and party');

    state.enemies = [boss];
    boss.moving = false;
    boss.x = enemyFormationX(boss.slot);
    boss.hp = Math.round(boss.maxHp * 0.35);
    boss.gauge = 8500;
    boss.specialAction = {
      state: 'areaMark',
      targetId: tank.id,
      centerX: tank.x,
      radius: 36,
      startTick: state.tick - 4,
      impactTick: state.tick + 12,
      abilityId: 'boss-ch1-cleave',
    };

    // Tank shield just broke to 0 on a shieldAbsorb event -> cyan rim highlight around tank's HP bar.
    tank.hp = Math.round(tank.maxHp * 0.64);
    tank.shield = 0;
    tank.gauge = 7400;
    striker.hp = Math.round(striker.maxHp * 0.82);
    striker.shield = Math.round(striker.maxHp * 0.25);
    striker.shieldTurns = 2;
    striker.shieldUntilTick = state.tick + ticksForSeconds(6);
    state.events.push({
      seq: ++state.eventSeq,
      tick: state.tick,
      combatTick: state.tick,
      combatEncounter: state.encounter,
      data: {
        type: 'shieldAbsorb',
        attackerId: boss.id,
        targetId: tank.id,
        providerId: tank.id,
        amount: 210,
      },
    });

    const loaded = game.load(state);
    return { bar: bossHpBar(loaded) };
  });
}

/**
 * Scene 3: Reliquary Hall Hexes F10 (Nyx Echo · Hexes F10):
 * - 0:08 amber warning countdown
 * - 55% Hall enrage notch
 * - Boss status icons + HP text + telegraph + long Hall name cleanly laid out
 */
async function setupHallHexes(page) {
  return page.evaluate(async () => {
    const { createState, input } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { ticksForSeconds } = await import('/src/config.ts');
    const { bossHpBar } = await import('/src/core/selectors.ts');
    const { enemyFormationX } = await import('/src/core/party-combat.ts');

    const game = window.__game;
    await game.whenReady();
    game.pause();

    const state = createState(103);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = 20;
    state.progress = { kind: 'COMPLETE', stage: 20 };
    state.halls.best.hexes = Array.from({ length: 9 }, () => 26);
    for (const hero of state.roster) { hero.level = 35; hero.evolve = 6; }
    input(state, { type: 'pinHall', hall: 'hexes', floor: 10 });

    // 26s elapsed out of 34s -> 0:08 amber warning countdown.
    state.stageStartedTick = 0;
    state.tick = ticksForSeconds(26);
    if (state.farmClock) state.farmClock.elapsedTicks = ticksForSeconds(26);
    const boss = state.enemies.find(unit => unit.boss);
    const tank = state.party.find(unit => unit.sourceId === 'mw2');
    if (!boss || !tank) throw new Error('Expected Hall boss and tank');

    for (const enemy of state.enemies) {
      enemy.moving = false;
      enemy.x = enemyFormationX(enemy.slot);
      enemy.action = { state: 'idle' };
      enemy.gauge = 4500;
    }
    boss.hp = Math.round(boss.maxHp * 0.72);
    boss.specialAction = {
      state: 'areaMark',
      targetId: tank.id,
      centerX: tank.x,
      radius: 40,
      startTick: state.tick - 3,
      impactTick: state.tick + 14,
      abilityId: 'boss-ch2-cleave',
    };
    boss.statuses = [
      { id: 'defDown', sourceId: tank.id, targetId: boss.id, stacks: 1, magnitude: 0.25, turnsLeft: 2, appliedAtTick: state.tick - 10 },
      { id: 'atkDown', sourceId: tank.id, targetId: boss.id, stacks: 1, magnitude: 0.2, turnsLeft: 1, appliedAtTick: state.tick - 12 },
      { id: 'dot', sourceId: 'mw1', targetId: boss.id, stacks: 3, magnitude: 0.08, turnsLeft: 2, appliedAtTick: state.tick - 8 },
      { id: 'spdDown', sourceId: 'priest', targetId: boss.id, stacks: 1, magnitude: 0.2, turnsLeft: 3, appliedAtTick: state.tick - 6 },
    ];
    tank.hp = Math.round(tank.maxHp * 0.85);
    tank.shield = Math.round(tank.maxHp * 0.30);
    tank.shieldTurns = 2;
    tank.shieldUntilTick = state.tick + ticksForSeconds(8);

    const loaded = game.load(state);
    return { bar: bossHpBar(loaded) };
  });
}

const failures = [];
try {
  for (const width of [1280, 960]) {
    const context = await browser.newContext({
      viewport: { width, height: 240 },
      deviceScaleFactor: 1,
      locale: 'en-US',
      reducedMotion: 'no-preference',
    });
    await context.addInitScript(w => {
      localStorage.clear();
      localStorage.setItem('taskbar-legends:compact-window:v1', JSON.stringify({
        version: 1,
        sourceWidth: w,
        sourceHeight: 160,
        zoom: 1,
        placement: 'free',
        anchorX: 1,
        anchorY: 1,
      }));
    }, width);

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    const s1 = await setupCampaignActive(page);
    assert.equal(s1.bar?.secondsRemaining, 14, `Scene 1 expected 0:14, got ${JSON.stringify(s1.bar)}`);
    assert.equal(s1.bar?.enrageHpPct, 0.3, `Scene 1 expected 0.3 enrageHpPct`);
    assert.ok(s1.bossAfterHp < s1.bossBeforeHp, `Scene 1 expected boss HP drop for trail: ${s1.bossBeforeHp} -> ${s1.bossAfterHp}`);
    assert.ok(s1.tankShield > 0, `Scene 1 expected tank shield > 0`);
    await captureLane(page, `boss-campaign-active-${width}.png`, width);

    const s2 = await setupUrgentAbsorb(page);
    assert.equal(s2.bar?.secondsRemaining, 4, `Scene 2 expected 0:04, got ${JSON.stringify(s2.bar)}`);
    assert.equal(s2.bar?.telegraph, 'CLEAVE!', `Scene 2 expected CLEAVE! telegraph`);
    await captureLane(page, `boss-urgent-absorb-${width}.png`, width);

    const s3 = await setupHallHexes(page);
    assert.equal(s3.bar?.name, 'Nyx Echo · Hexes F10', `Scene 3 expected Nyx Echo · Hexes F10`);
    assert.equal(s3.bar?.secondsRemaining, 8, `Scene 3 expected 0:08, got ${JSON.stringify(s3.bar)}`);
    assert.equal(s3.bar?.enrageHpPct, 0.55, `Scene 3 expected 0.55 enrageHpPct`);
    await captureLane(page, `boss-hall-hexes-${width}.png`, width);

    const assetErrors = await page.evaluate(() => window.__game.getAssetErrors());
    if (assetErrors.length) failures.push(`${width} assetErrors: ${assetErrors.join(' | ')}`);
    if (errors.length) failures.push(`${width} pageerror: ${errors.join(' | ')}`);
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
console.log('boss-plate-clarity shots ok');
