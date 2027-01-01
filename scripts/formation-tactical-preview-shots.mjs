/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/formation-tactical-preview';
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

async function settle(page, blur = true, waitMs = 150) {
  if (blur) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
  });
  if (waitMs > 0) await page.waitForTimeout(waitMs);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const view = root.querySelector('.px-formation-view') ?? root;
    const font = getComputedStyle(view).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];

    const overlaps = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, .px-formation-power, .px-formation-power-delta, .px-formation-turn-order, .px-coverage, .px-slot-name, .px-slot-stats, .px-slot-pending, .px-name, .px-card-stats, .px-formation-diff, .px-formation-diff-main')) {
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
      if (!scrolledAway && (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1)) {
        problems.push(`outside ${text}`);
      }
      const style = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && style.overflowX !== 'visible' && style.overflow !== 'visible') {
        problems.push(`clip ${text} (${el.scrollWidth}>${el.clientWidth})`);
      }
    }

    // Check slot badge collisions (index vs pending vs grip vs lock)
    for (const slot of root.querySelectorAll('.px-wide-formation')) {
      const parts = ['.px-index', '.px-slot-pending', '.px-drag-grip', '.px-lock']
        .map(sel => [sel, slot.querySelector(sel)])
        .filter(([, el]) => el && el.getBoundingClientRect().width > 0);
      for (let i = 0; i < parts.length; i += 1) {
        for (let j = i + 1; j < parts.length; j += 1) {
          if (overlaps(parts[i][1].getBoundingClientRect(), parts[j][1].getBoundingClientRect())) {
            problems.push(`slot-overlap ${parts[i][0]}<->${parts[j][0]}`);
          }
        }
      }
    }

    // Check roster card collisions (role vs stats vs lv vs grip)
    for (const card of root.querySelectorAll('.px-formation-roster .px-card')) {
      const rect = card.getBoundingClientRect();
      const rosterBox = root.querySelector('.px-formation-roster').getBoundingClientRect();
      if (rect.bottom > rosterBox.bottom + 1 || rect.top < rosterBox.top - 1) continue;
      const role = card.querySelector('.px-v2-role');
      const stats = card.querySelector('.px-card-stats');
      const lv = card.querySelector('.px-card-lv');
      const grip = card.querySelector('.px-drag-grip');
      if (lv && grip && overlaps(lv.getBoundingClientRect(), grip.getBoundingClientRect())) {
        problems.push(`card-overlap lv<->grip ${card.dataset.hero}`);
      }
      if (role && stats) {
        const r = role.getBoundingClientRect();
        const s = stats.getBoundingClientRect();
        // Check that text start (s.left + paddingLeft) is clear of role badge right edge
        const padLeft = parseFloat(getComputedStyle(stats).paddingLeft) || 0;
        if (s.left + padLeft < r.right) {
          problems.push(`card-overlap role<->stats ${card.dataset.hero}`);
        }
      }
    }

    // Check assign footer does not overlap roster cards or toolbar
    const assign = root.querySelector('.px-formation-assign');
    const roster = root.querySelector('.px-formation-roster');
    const summary = root.querySelector('.px-formation-summary');
    const toolbar = root.querySelector('.px-formation-toolbar');
    if (assign && roster && overlaps(assign.getBoundingClientRect(), roster.getBoundingClientRect())) {
      problems.push('assign-overlaps-roster');
    }
    if (summary && toolbar && overlaps(summary.getBoundingClientRect(), toolbar.getBoundingClientRect())) {
      problems.push('summary-overlaps-toolbar');
    }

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

async function seed(page) {
  await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = createState(1);
    skipGuide(state, 0, true);
    claimQuest(state, 'graduate', 0);

    const extras = [
      { id: 'wiz', level: 10, evolve: 1 },
      { id: 'hu1', level: 9, evolve: 1 },
      { id: 'mk1', level: 8, evolve: 0 },
      { id: 'hk1', level: 7, evolve: 0 },
      { id: 'ew1', level: 6, evolve: 0 },
      { id: 'mh2', level: 8, evolve: 0 },
    ];
    for (const hero of state.roster) {
      if (hero.id === 'mw2') hero.level = 7;
      if (hero.id === 'mw1') hero.level = 8;
      if (hero.id === 'priest') hero.level = 6;
    }
    for (const spec of extras) {
      const existing = state.roster.find(hero => hero.id === spec.id);
      if (existing) {
        existing.level = spec.level;
        existing.evolve = spec.evolve;
      } else {
        state.roster.push({
          id: spec.id,
          level: spec.level,
          xp: 0,
          evolve: spec.evolve,
          stones: 0,
          equipment: { weapon: null, armor: null, charm: null },
          skillRank: 0,
        });
      }
    }
    state.partyIds = ['mw2', 'mw1', 'priest'];
    state.partyPreset = 'balanced';
    game.load(state);
    game.pause();
  });
}

async function shoot(page, name, blur = true, waitMs = 150) {
  await settle(page, blur, waitMs);
  await page.locator('#management').screenshot({ path: `${out}/${name}.png` });
  await audit(page, name);
}

const freeze = page => page.evaluate(() => window.__management.freezeAnimation(true));

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    await seed(page);

    // Check Formation Power parity against Heroes tab first
    await page.evaluate(() => window.__game.openPanel('heroes'));
    await freeze(page);
    await page.locator('.book-heading b').waitFor();
    const heroesPower = await page.locator('.book-heading b').textContent();

    // 1. Default Formation overview
    await page.locator('nav [data-tab="formation"]').click();
    await page.locator('.px-formation-summary').waitFor();
    const formationPower = await page.locator('.px-formation-power b').textContent();
    assert.equal(formationPower, heroesPower, `Formation Power (${formationPower}) must equal Heroes Formation Power (${heroesPower})`);
    const assignDisabled = await page.locator('[data-assign]').isDisabled();
    assert.equal(assignDisabled, true, 'Assign button should be disabled when selected hero is already in the selected slot');
    await shoot(page, `formation-overview-${width}`);

    // 2. Live Swap Diff preview (hover/focus bench hero wiz over targeted Front slot holding sole tank mw2)
    await page.locator('[data-party-slot="0"]').click();
    const wizCard = page.locator('.px-formation-roster [data-hero="wiz"]');
    await wizCard.focus();
    await page.locator('[data-formation-preview]').getByText(/Drops tank/i).waitFor();
    await page.locator('[data-formation-preview]').getByText(/Fireball/i).waitFor();
    await shoot(page, `formation-swap-diff-${width}`, false, 80);

    // 3. Pending NEXT FIGHT badge + updated turn order + Formation Power delta flash immediately after swap while paused
    await wizCard.click();
    await page.locator('.px-slot-pending').waitFor();
    await page.locator('.px-formation-power-delta').waitFor();
    // Move pointer away and dismiss hover tooltip so the formation slots remain unobstructed
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const tip = document.querySelector('#px-management-tooltip');
      if (tip instanceof HTMLElement) tip.hidden = true;
    });
    const pendingCount = await page.locator('.px-slot-pending').count();
    assert.equal(pendingCount, 1, 'Only the replaced Front slot should display NEXT FIGHT');
    const turnText = await page.locator('.px-formation-turn-order').textContent();
    assert.ok(turnText && turnText.includes('2nd') && turnText.includes('Wizard'), `Expected updated turn order with Wizard 2nd, got: ${turnText}`);
    await shoot(page, `formation-pending-next-fight-${width}`, true, 40);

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
console.log('formation-tactical-preview shots ok');
