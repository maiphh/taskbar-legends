/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/battle-report-clarity';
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
    const formation = root.querySelector('.px-home-formation');
    const font = getComputedStyle(formation ?? root).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, li, dt, dd, .br-seg, .br-pill, .br-totals, .br-name, .br-slot, .br-counts, .br-mlabel, .br-mval, .br-badge')) {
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
      if (!style.fontFamily.includes('Galmuri11')) problems.push(`font ${text} (${style.fontFamily})`);
    }
    if (formation) {
      const formBox = formation.getBoundingClientRect();
      if (formation.scrollHeight > formation.clientHeight + 1) {
        problems.push(`formation-v-overflow ${formation.scrollHeight - formation.clientHeight}`);
      }
      for (const child of formation.querySelectorAll('.br-row, .px-home-hero, .br-head, .br-meta')) {
        const rect = child.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        if (rect.bottom > formBox.bottom + 1 || rect.right > formBox.right + 1 || rect.left < formBox.left - 1 || rect.top < formBox.top - 1) {
          problems.push(`formation-child-oob ${child.className}`);
        }
      }
      for (const row of formation.querySelectorAll('.br-row')) {
        const ident = row.querySelector('.br-ident');
        const identTop = row.querySelector('.br-ident-top');
        const bars = row.querySelector('.br-bars');
        if (ident && bars) {
          const identBox = ident.getBoundingClientRect();
          const barsBox = bars.getBoundingClientRect();
          if (identBox.right > barsBox.left + 1) problems.push(`br-ident-overlap-bars ${identBox.right - barsBox.left}`);
          if (ident.scrollWidth > ident.clientWidth + 1) problems.push(`br-ident-overflow ${ident.scrollWidth - ident.clientWidth}`);
          if (identTop) {
            const topBox = identTop.getBoundingClientRect();
            if (topBox.right > identBox.right + 1 || identTop.scrollWidth > identTop.clientWidth + 1) {
              problems.push(`br-ident-top-overflow ${identTop.scrollWidth - identTop.clientWidth}`);
            }
          }
        }
      }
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

async function shoot(page, name) {
  await settle(page);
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

    // Seed a deterministic multi-wave run: finish Stage 1-1 clear, then advance into Stage 1-2 Wave 2 mid-battle.
    await page.evaluate(async () => {
      const { createState } = await import('/src/core/game.ts');
      const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
      const game = window.__game;
      await game.whenReady();
      game.pause();
      const state = createState(7);
      skipGuide(state, 0, true);
      claimQuest(state, 'graduate', 0);
      game.load(state);
      game.pause();

      // Step through Stage 1-1 clear so `last` holds a completed 3-wave encounter with rich stats.
      for (let i = 0; i < 4000; i += 1) {
        game.step(1);
        if (window.__management.snapshot().battleReport.last !== null) break;
      }
      // Continue stepping into Stage 1-2 until Wave 2 mid-fight with live damage, heals/shields, and taken populated.
      const lastEnc = window.__management.snapshot().battleReport.last.encounter;
      for (let i = 0; i < 2000; i += 1) {
        game.step(1);
        const live = window.__management.snapshot().battleReport.live;
        if (live.encounter > lastEnc && live.wave >= 2 && live.totals.damageDealt > 0 && live.totals.damageTaken > 0) {
          game.step(25);
          break;
        }
      }
    });

    // 1. Home in default Formation view showing Formation | Battle Report toggle.
    await page.evaluate(() => window.__game.openPanel('home'));
    await freeze(page);
    await page.locator('[data-home-panel="formation"][aria-pressed="true"]').waitFor();
    await shoot(page, `home-formation-${width}`);

    // 2. Switch to Battle Report -> Last fight via click.
    await page.locator('[data-home-panel="report"]').click();
    await page.locator('[data-report-mode="last"][aria-pressed="true"]').waitFor();
    await page.locator('.br-pill[data-outcome="clear"]').waitFor();
    await page.locator('.br-badge.br-mvp').waitFor();
    await shoot(page, `battle-report-last-${width}`);

    // 3. Switch to Live via keyboard/click.
    await page.locator('[data-report-mode="live"]').focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-report-mode="live"][aria-pressed="true"]').waitFor();
    await page.locator('.br-pill[data-outcome="live"]').waitFor();
    await shoot(page, `battle-report-live-${width}`);

    // 4. Verify interactive acceptance criteria once (at 1280):
    if (width === 1280) {
      // Clicking a hero row in Battle Report opens that hero's dossier in Heroes.
      const heroId = await page.locator('.br-row').first().getAttribute('data-open-hero');
      assert.ok(heroId, 'expected hero row with data-open-hero');
      await page.locator('.br-row').first().click();
      await page.locator('main[data-view="heroes"]').waitFor();

      // Verify live combat ticks do not rebuild DOM on Heroes tab during 200ms polling.
      const stable = await page.evaluate(async () => {
        const marker = document.querySelector('#management main h2, #management main .hero-pane');
        if (!marker) return false;
        window.__game.step(15);
        await new Promise(resolve => setTimeout(resolve, 300));
        return marker.isConnected;
      });
      assert.ok(stable, 'Heroes DOM should remain stable during live combat ticks');

      // Verify empty Last fight state before any encounter finishes + Switch to Live button.
      await page.evaluate(async () => {
        window.__game.setSeed(42);
        await window.__management.openBattleReport('last');
      });
      await page.locator('.br-empty').waitFor();
      await page.locator('.br-empty [data-report-mode="live"]').click();
      await page.locator('[data-report-mode="live"][aria-pressed="true"]').waitFor();
      await page.locator('.br-row').first().waitFor();
    }

    // 5. Verify long hero name (Fantasy Warrior) + MVP + KO badges stay bounded with ellipsis at both widths.
    const longNameCheck = await page.evaluate(async () => {
      const { createState } = await import('/src/core/game.ts');
      const { beginEncounter } = await import('/src/core/combat.ts');
      const { blankEquipment, setParty } = await import('/src/core/economy.ts');
      const { emptyRunes } = await import('/src/core/model.ts');
      const { skipGuide, claimQuest } = await import('/src/core/quests.ts');
      const game = window.__game;
      game.pause();
      const state = createState(77);
      skipGuide(state, 0, true);
      claimQuest(state, 'graduate', 0);
      state.roster.push({ id: 'fw', level: 20, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment(), runes: emptyRunes() });
      setParty(state, ['fw', 'mw1', 'priest']);
      state.highestCleared = 18;
      state.progress = { kind: 'PUSHING', stage: 19 };
      beginEncounter(state);
      const fwUnit = state.party.find(unit => unit.heroId === 'fw');
      if (fwUnit) fwUnit.hp = Math.max(1, Math.floor(fwUnit.maxHp * 0.08));
      game.load(state);
      game.pause();
      for (let i = 0; i < 1200; i += 1) {
        game.step(1);
        const snap = window.__management.snapshot().battleReport;
        const enc = snap.last ?? snap.live;
        const fw = enc.heroes.find(h => h.heroId === 'fw');
        if (fw && enc.mvpHeroId === 'fw' && fw.deaths > 0) break;
      }
      const report = window.__management.snapshot().battleReport;
      await window.__management.openBattleReport(report.last ? 'last' : 'live');
      await new Promise(resolve => setTimeout(resolve, 60));
      const row = document.querySelector('#management .br-row[data-open-hero="fw"]');
      if (!row) return { ok: false, reason: 'missing fw row' };
      const ident = row.querySelector('.br-ident');
      const identTop = row.querySelector('.br-ident-top');
      const nameEl = row.querySelector('.br-name');
      const bars = row.querySelector('.br-bars');
      const mvp = row.querySelector('.br-badge.br-mvp');
      const ko = row.querySelector('.br-badge.br-ko');
      if (!ident || !identTop || !nameEl || !bars || !mvp || !ko) {
        return {
          ok: false,
          reason: 'missing badges or columns',
          hasMvp: Boolean(mvp),
          hasKo: Boolean(ko),
          enc: report.last ?? report.live,
        };
      }
      const identBox = ident.getBoundingClientRect();
      const topBox = identTop.getBoundingClientRect();
      const barsBox = bars.getBoundingClientRect();
      const nameStyle = getComputedStyle(nameEl);
      const koBox = ko.getBoundingClientRect();
      return {
        ok: identBox.right <= barsBox.left + 1
          && topBox.right <= identBox.right + 1
          && koBox.right <= identBox.right + 1
          && ident.scrollWidth <= ident.clientWidth + 1
          && identTop.scrollWidth <= identTop.clientWidth + 1
          && nameEl.getAttribute('title') === 'Fantasy Warrior'
          && nameStyle.textOverflow === 'ellipsis'
          && nameStyle.overflow === 'hidden',
        identRight: identBox.right,
        barsLeft: barsBox.left,
        koRight: koBox.right,
        identOverflow: ident.scrollWidth - ident.clientWidth,
        topOverflow: identTop.scrollWidth - identTop.clientWidth,
        title: nameEl.getAttribute('title'),
        textOverflow: nameStyle.textOverflow,
      };
    });
    console.log(`AUDIT long-name-${width} ok=${longNameCheck.ok} identOverflow=${longNameCheck.identOverflow} topOverflow=${longNameCheck.topOverflow}`);
    if (!longNameCheck.ok) failures.push(`${width} long-name-check ${JSON.stringify(longNameCheck)}`);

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
console.log('battle-report shots ok');
