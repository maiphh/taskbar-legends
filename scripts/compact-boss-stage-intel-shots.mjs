/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/compact-boss-stage-intel';
const port = process.env.SHOT_PORT ?? '5196';
const url = process.env.BASE_URL ?? `http://127.0.0.1:${port}/`;
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH ?? '/usr/bin/google-chrome';
assert.ok(chrome, 'CHROMIUM_EXECUTABLE_PATH is required');
await mkdir(out, { recursive: true });

let server;
if (!process.env.BASE_URL) {
  server = spawn('npx', ['vite', '--port', port, '--strictPort', '--host', '127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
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

const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const failures = [];

async function settle(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
  });
  await page.waitForTimeout(300);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.px-stage-detail') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .px-stage-unlock-pill, .px-stage-role-tag, .px-stage-status')) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const text = (el.textContent ?? '').trim().slice(0, 60);
      const scrolledAway = (node => {
        let parent = node.parentElement;
        while (parent && parent !== root) {
          const parentStyle = getComputedStyle(parent);
          if (/(auto|hidden|scroll)/.test(parentStyle.overflow + parentStyle.overflowX + parentStyle.overflowY)) {
            const parentBox = parent.getBoundingClientRect();
            if (rect.bottom < parentBox.top + 1 || rect.top > parentBox.bottom - 1 || rect.right < parentBox.left + 1 || rect.left > parentBox.right - 1) return true;
          }
          parent = parent.parentElement;
        }
        return false;
      })(el);
      if (!scrolledAway && (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1)) problems.push(`outside ${text}`);
      const style = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && style.overflowX !== 'visible' && style.overflow !== 'visible') problems.push(`clip ${text}`);
    }
    const main = root.querySelector('main');
    if (main && main.scrollHeight > main.clientHeight + 4) problems.push(`main-scroll ${main.scrollHeight - main.clientHeight}`);
    const imgs = [...root.querySelectorAll('.px-stage-detail img')];
    const broken = [...root.querySelectorAll('img')].filter(img => !img.complete || img.naturalWidth === 0).map(img => img.getAttribute('src'));
    for (const img of root.querySelectorAll('.px-stage-detail img.px-portrait')) {
      const rect = img.getBoundingClientRect();
      const scale = Number(img.dataset.scale);
      if (!Number.isInteger(scale) || scale < 1 || Math.abs(rect.width - img.naturalWidth * scale) > 0.5 || Math.abs(rect.height - img.naturalHeight * scale) > 0.5) {
        problems.push(`non-integer-portrait ${img.dataset.atlasKey ?? ''} ${rect.width.toFixed(1)}x${rect.height.toFixed(1)} vs ${img.naturalWidth}x${img.naturalHeight}x${scale}`);
      }
    }
    return { font, problems, broken, stageImgCount: imgs.length, preset: root.dataset.preset };
  });
  console.log(`AUDIT ${name} preset=${report.preset} font=${report.font} imgs=${report.stageImgCount}`);
  if (!report.font.includes('Galmuri11')) failures.push(`${name} font ${report.font}`);
  if (report.stageImgCount < 1) failures.push(`${name} missing stage images`);
  if (report.broken.length) failures.push(`${name} broken ${report.broken.join(',')}`);
  if (report.problems.length) {
    console.log(`AUDIT ${name} ${report.problems.join(' | ')}`);
    failures.push(`${name} ${report.problems.join(' | ')}`);
  }
}

async function seedBossReady(page, bossStage = 10, highestCleared = 9) {
  await page.evaluate(async ([targetBoss, cleared]) => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const { beginEncounter } = await import('/src/core/combat.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);
    state.highestCleared = cleared;
    state.progress = { kind: 'BOSS_READY', stage: Math.max(1, targetBoss - 1), bossStage: targetBoss, failedPower: 0, bossLosses: 0 };
    beginEncounter(state);
    game.load(state);
  }, [bossStage, highestCleared]);
}

async function seedPushing(page) {
  await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    game.load(createState(1));
  });
}

async function auditLane(page, name) {
  const report = await page.evaluate(() => {
    const problems = [];
    const app = document.getElementById('app').getBoundingClientRect();
    for (const id of ['goal-chip', 'compact-boss-button', 'compact-speed-button', 'compact-menu-button']) {
      const el = document.getElementById(id);
      if (!el || el.hidden) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) problems.push(`zero-size ${id}`);
      if (rect.right > app.right + 1 || rect.bottom > app.bottom + 1 || rect.left < app.left - 1 || rect.top < app.top - 1) problems.push(`outside ${id}`);
      if (getComputedStyle(el).fontFamily.indexOf('Galmuri11') < 0) problems.push(`font ${id}`);
    }
    const chip = document.getElementById('goal-chip'), menu = document.getElementById('compact-menu-bar');
    if (chip && !chip.hidden) {
      const a = chip.getBoundingClientRect(), b = menu.getBoundingClientRect();
      if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) problems.push('chip overlaps menu');
    }
    const boss = document.getElementById('compact-boss-button');
    return { problems, bossHidden: boss?.hidden ?? true, bossDisplay: boss ? getComputedStyle(boss).display : 'none', bossText: boss?.textContent ?? '' };
  });
  console.log(`LANE ${name} boss="${report.bossText}" display=${report.bossDisplay} ${report.problems.join(' | ') || 'ok'}`);
  if (report.problems.length) failures.push(`${name} ${report.problems.join(' | ')}`);
  return report;
}

async function shoot(page, name) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await audit(page, name);
}

const freeze = page => page.evaluate(() => window.__management.freezeAnimation(true));

try {
  // Compact 640-width layout check (acceptance criterion: fits cleanly at 640, 960, 1280).
  {
    const context = await browser.newContext({ viewport: { width: 640, height: 320 }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });
    await seedPushing(page);
    await settle(page);
    const hiddenCheck = await page.evaluate(() => {
      const btn = document.getElementById('compact-boss-button');
      return { hidden: btn.hidden, display: getComputedStyle(btn).display, width: btn.getBoundingClientRect().width };
    });
    assert.equal(hiddenCheck.hidden, true, 'compact-boss-button should be hidden in PUSHING');
    assert.equal(hiddenCheck.display, 'none', 'compact-boss-button should have display:none when hidden');
    assert.equal(hiddenCheck.width, 0, 'compact-boss-button should have zero width when hidden');

    await seedBossReady(page, 10, 9);
    await settle(page);
    const lane640 = await auditLane(page, 'compact-boss-ready-640');
    assert.equal(lane640.bossHidden, false);
    assert.equal(lane640.bossText, 'Boss');
    await context.close();
  }

  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. Compact lane with BOSS_READY (1-10) + click interaction verification.
    await seedBossReady(page, 10, 9);
    await page.locator('#compact-boss-button:not([hidden])').waitFor();
    await settle(page);
    const laneInfo = await auditLane(page, `compact-boss-ready-${width}`);
    assert.equal(laneInfo.bossHidden, false);
    assert.equal(laneInfo.bossText, 'Boss');
    await page.screenshot({ path: `${out}/compact-boss-ready-${width}.png`, clip: { x: 0, y: 0, width, height: 160 } });

    // Click #compact-boss-button and verify BOSS_FIGHT + immediate hide (display: none).
    await page.locator('#compact-boss-button').click();
    const afterClick = await page.evaluate(() => {
      const btn = document.getElementById('compact-boss-button');
      return {
        kind: window.__game.getState().progress.kind,
        hidden: btn.hidden,
        display: getComputedStyle(btn).display,
      };
    });
    assert.equal(afterClick.kind, 'BOSS_FIGHT', 'Clicking compact Boss button should enter BOSS_FIGHT');
    assert.equal(afterClick.hidden, true, 'compact Boss button should hide immediately after click');
    assert.equal(afterClick.display, 'none', 'compact Boss button should have display:none after click');

    // 2. Stages tab: Ch. 1 Boss 1-10 intel (in BOSS_READY).
    await seedBossReady(page, 10, 9);
    await page.evaluate(() => window.__game.openPanel('stages'));
    await freeze(page);
    await page.locator('[data-stage-node="10"]').click();
    await page.getByText('Gorm, the Ashen Brute').first().waitFor();
    await page.getByText('Hall of Embers').first().waitFor();
    await page.getByText('Runes').first().waitFor();
    await shoot(page, `stages-ch1-boss-intel-${width}`);

    // 3. Stages tab: Ch. 2 specials 2-2 intel (Assassin + Bomber).
    await page.locator('[data-chapter="2"]').click();
    await page.locator('[data-stage-node="12"]').click();
    await page.getByText('Assassin').first().waitFor();
    await page.getByText('Targets rear').first().waitFor();
    await page.getByText('Bomber').first().waitFor();
    await page.getByText('AoE blast').first().waitFor();
    await shoot(page, `stages-ch2-specials-intel-${width}`);

    // 3b. Overflow & integer-portrait audit on 5-enemy stage 2-5 (Goblin, Skeleton, Assassin, Mushroom, Bomber).
    await page.locator('[data-stage-node="15"]').click();
    await page.getByText('Mushroom').first().waitFor();
    await page.getByText('Bomber').first().waitFor();
    await settle(page);
    await audit(page, `stages-ch2-2-5-audit-${width}`);

    // 4. Stages tab: Ch. 2 Boss 2-10 intel (Nyx + Goblin add + Hall of Hexes).
    await page.locator('[data-stage-node="20"]').click();
    await page.getByText('Nyx, the Hex Sovereign').first().waitFor();
    await page.getByText('Goblin').first().waitFor();
    await page.getByText('Hall of Hexes').first().waitFor();
    await shoot(page, `stages-ch2-boss-intel-${width}`);

    if (errors.length) failures.push(`${width} pageerror ${errors.join(' | ')}`);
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
console.log('compact-boss-stage-intel shots ok');
