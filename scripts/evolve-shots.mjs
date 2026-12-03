/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/evolve';
const port = process.env.SHOT_PORT ?? '5191';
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

async function seed(page) {
  const result = await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide } = await import('/src/core/quests.ts');
    const { xpToNext } = await import('/src/core/hero-progression.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1, { starterGear: false });
    skipGuide(state, state.quests.step, true);
    const ensure = (id) => {
      let hero = state.roster.find(entry => entry.id === id);
      if (!hero) {
        hero = { id, level: 1, xp: 0, evolve: 0, stones: 0, equipment: { weapon: null, armor: null, charm: null }, runes: [null, null, null, null, null, null] };
        state.roster.push(hero);
      }
      return hero;
    };
    const wiz = ensure('wiz');
    wiz.level = 32; wiz.xp = xpToNext(32) - 1500; wiz.evolve = 3; wiz.stones = 2;
    const mw2 = ensure('mw2');
    mw2.level = 18; mw2.xp = 600; mw2.evolve = 1; mw2.stones = 1;
    const mw1 = ensure('mw1');
    mw1.level = 12; mw1.xp = 200; mw1.evolve = 0; mw1.stones = 0;
    const priest = ensure('priest');
    priest.level = 50; priest.xp = 0; priest.evolve = 6; priest.stones = 3;
    state.materials.rations = { basic: 14, fine: 5, rich: 2 };
    state.gold = 250000;
    state.stats.pulls += 1;
    state.eventSeq += 1;
    state.events.push({
      seq: state.eventSeq,
      tick: state.tick,
      data: { type: 'pull', ticket: 'normal', heroId: 'priest', rarity: 'rare', duplicate: true, reward: 'stone', pity: false },
    });
    game.load(state);
    return { id: wiz.id };
  });
  console.log('seeded', result.id);
  return result;
}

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
    const font = getComputedStyle(document.querySelector('.level-up, .evolve-screen, .hero-book') ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd')) {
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
    const pane = root.querySelector('.hero-pane');
    if (pane && pane.scrollHeight > pane.clientHeight + 8) problems.push(`pane-scroll ${pane.scrollHeight - pane.clientHeight}`);
    const broken = [...root.querySelectorAll('img')].filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src'));
    return { font, problems, broken, preset: root.dataset.preset };
  });
  console.log(`AUDIT ${name} preset=${report.preset} font=${report.font}`);
  if (!report.font.includes('Galmuri11')) failures.push(`${name} font ${report.font}`);
  if (report.broken.length) failures.push(`${name} broken ${report.broken.join(',')}`);
  if (report.problems.length) {
    console.log(`AUDIT ${name} ${report.problems.join(' | ')}`);
    failures.push(`${name} ${report.problems.join(' | ')}`);
  }
}

async function shoot(page, name) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await audit(page, name);
}

async function open(page, tab, heroId, confirm = false) {
  await page.evaluate(async ([next, id, sheet]) => {
    await window.__management.openProgression(next, id, sheet);
    window.__management.freezeAnimation(true);
  }, [tab, heroId, confirm]);
}

try {
  for (const [width, height, names] of [
    [1280, 720, ['level-up', 'evolve-track', 'evolve-confirm', 'roster-cards', 'dupe-pull']],
    [960, 640, ['level-up-960', 'evolve-track-960']],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    const seeded = await seed(page);
    if (names.includes('level-up') || names.includes('level-up-960')) {
      await open(page, 'levelUp', seeded.id);
      await page.locator('.level-up').waitFor();
      await page.locator('.ration-pill').nth(2).waitFor();
      await shoot(page, names.find(name => name.startsWith('level-up')));
    }
    if (names.includes('evolve-track') || names.includes('evolve-track-960')) {
      await open(page, 'evolve', seeded.id);
      await page.locator('.evolve-track').waitFor();
      await page.getByText('Fireball splash hits harder').waitFor();
      await shoot(page, names.find(name => name.startsWith('evolve-track')));
    }
    if (names.includes('roster-cards')) {
      await open(page, 'roster', 'mw2');
      await page.locator('.card-meta').first().waitFor();
      await shoot(page, 'roster-cards');
    }
    if (names.includes('dupe-pull')) {
      await page.evaluate(() => window.__game.openPanel('recruit'));
      await page.getByText('+1 Priest Stone').waitFor();
      await page.locator('.px-history .hero-stone').waitFor();
      await shoot(page, 'dupe-pull');
    }
    if (names.includes('evolve-confirm')) {
      await open(page, 'evolve', seeded.id, true);
      const dialog = page.getByRole('dialog', { name: 'Confirm evolve' });
      await dialog.waitFor();
      await shoot(page, 'evolve-confirm');
      await dialog.locator('[data-control="evolve-cancel"]').focus();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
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
console.log('evolve shots ok');
