/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage, fetch, setTimeout */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = 'docs/screenshots/rune-drawer-clarity';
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

async function seed(page) {
  return page.evaluate(async () => {
    const { rollRune, equipRune, setRuneLocked } = await import('/src/core/runes.ts');
    const { CONFIG } = await import('/src/config.ts');
    const { skipGuide } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = game.debugRunes(7);
    skipGuide(state, state.quests.step, true);
    for (const hero of state.roster) {
      hero.level = Math.max(hero.level, 18);
      hero.runes = [null, null, null, null, null, null];
    }
    state.runes = [];

    const make = (slot, set, rarity, level, mainStat, opts = {}) => {
      const rune = rollRune(state, 12);
      rune.slot = slot;
      rune.set = set;
      rune.rarity = rarity;
      rune.level = level;
      rune.spent = opts.spent ?? level * 420;
      const table = CONFIG.runes.mainBySlot[String(slot)];
      const chosenStat = mainStat ?? Object.keys(table)[0];
      const [lo, hi] = table[chosenStat];
      const flat = ['atk', 'hp', 'def'].includes(chosenStat);
      rune.main = {
        stat: chosenStat,
        value: Math.round(((lo + hi) / 2) * CONFIG.runes.rarityMult[rarity] * (flat ? 1 + CONFIG.runes.flatStageGrowth * 11 : 1) * 1000) / 1000,
      };
      rune.subs = opts.subs ?? [];
      if (!opts.subs) {
        const want = CONFIG.runes.startingSubs[rarity] + Math.min(4 - CONFIG.runes.startingSubs[rarity], Math.floor(level / 3));
        const stats = Object.keys(CONFIG.runes.subRoll).filter(stat => stat !== rune.main.stat);
        for (let i = 0; i < want; i++) {
          const stat = stats[(slot * 3 + i * 2 + state.nextRuneId) % stats.length];
          if (rune.subs.some(sub => sub.stat === stat)) continue;
          const [slo, shi] = CONFIG.runes.subRoll[stat];
          const rolls = 1 + (i === 0 && level >= 12 ? 1 : 0);
          rune.subs.push({ stat, value: Math.round(((slo + shi) / 2) * rolls * 1000) / 1000, rolls });
        }
      }
      state.runes.push(rune);
      return rune;
    };

    const heroA = state.partyIds[0];
    const heroB = state.partyIds[1];
    const heroC = state.partyIds[2] ?? state.partyIds[1];

    // Hero A: 4pc Swift (slots 1-4) + 2pc Fury (slots 5-6).
    // Slot 2 worn rune is a worst-case card: +15 Legendary SPD, locked, worn avatar.
    const a1 = make(1, 'swift', 'epic', 9, 'atk');
    const a2 = make(2, 'swift', 'legendary', 15, 'spd', {
      subs: [
        { stat: 'atkPct', value: 0.021, rolls: 2 },
        { stat: 'critChance', value: 0.012, rolls: 2 },
        { stat: 'hpPct', value: 0.014, rolls: 1 },
        { stat: 'defPct', value: 0.011, rolls: 1 },
      ],
    });
    const a3 = make(3, 'swift', 'rare', 6, 'hp');
    const a4 = make(4, 'swift', 'epic', 6, 'atkPct', {
      subs: [
        { stat: 'spd', value: 2, rolls: 1 },
        { stat: 'critChance', value: 0.008, rolls: 1 },
      ],
    });
    const a5 = make(5, 'fury', 'rare', 6, 'def');
    const a6 = make(6, 'fury', 'epic', 9, 'critDamage');
    for (const r of [a1, a2, a3, a4, a5, a6]) equipRune(state, heroA, r.id);
    setRuneLocked(state, a2.id, true);

    // Unworn Slot 2 Fury rune (breaks 4pc Swift, shifts Fury 2/4 -> 3/4, swaps SPD -> ATK%).
    const slot2Break = make(2, 'fury', 'legendary', 12, 'atkPct', {
      spent: 8400,
      subs: [
        { stat: 'critChance', value: 0.018, rolls: 2 },
        { stat: 'critDamage', value: 0.032, rolls: 2 },
        { stat: 'hpPct', value: 0.016, rolls: 1 },
        { stat: 'spd', value: 2, rolls: 1 },
      ],
    });
    // Additional Slot 2 cards showing SPD, HP%, DEF%, locked, and worn-by-other-hero states.
    const slot2Transfer = make(2, 'bastion', 'legendary', 12, 'spd', {
      subs: [
        { stat: 'hpPct', value: 0.022, rolls: 2 },
        { stat: 'defPct', value: 0.019, rolls: 2 },
        { stat: 'critChance', value: 0.01, rolls: 1 },
      ],
    });
    equipRune(state, heroB, slot2Transfer.id);
    setRuneLocked(state, slot2Transfer.id, true);

    const slot2Ward = make(2, 'ward', 'epic', 9, 'hpPct', { spent: 3900 });
    const slot2Might = make(2, 'might', 'epic', 6, 'defPct', { spent: 2100 });
    const slot2Vigor = make(2, 'vigor', 'rare', 3, 'spd', { spent: 750 });
    const slot2Salvage = make(2, 'leech', 'epic', 6, 'atkPct', { spent: 2500 });

    // Slot 4 runes: mix of free + worn + CRIT / CDMG / ATK% / HP% / DEF%.
    const slot4CritBest = make(4, 'fury', 'legendary', 12, 'critChance', {
      spent: 9200,
      subs: [
        { stat: 'critDamage', value: 0.035, rolls: 2 },
        { stat: 'atkPct', value: 0.018, rolls: 2 },
        { stat: 'spd', value: 3, rolls: 1 },
        { stat: 'hpPct', value: 0.012, rolls: 1 },
      ],
    });
    const slot4CritEpic = make(4, 'swift', 'epic', 9, 'critChance', { spent: 4100 });
    const slot4CritWorn = make(4, 'might', 'legendary', 15, 'critChance', { spent: 14000 });
    equipRune(state, heroC, slot4CritWorn.id);
    setRuneLocked(state, slot4CritWorn.id, true);

    const slot4Cdmg = make(4, 'fury', 'legendary', 9, 'critDamage', { spent: 5600 });
    const slot4Hp = make(4, 'ward', 'rare', 3, 'hpPct', { spent: 600 });
    const slot4Def = make(4, 'bastion', 'epic', 6, 'defPct', { spent: 1800 });

    // Extra filler runes across slots.
    const sets = ['swift', 'might', 'ward', 'fury', 'vigor', 'focus', 'leech', 'bastion'];
    const rarities = ['common', 'rare', 'epic', 'legendary'];
    for (let i = 0; i < 18; i++) {
      make(1 + (i % 6), sets[(i * 3) % sets.length], rarities[i % 4], [0, 3, 6, 9][i % 4]);
    }

    state.gold = 450_000;
    game.load(state);
    return {
      heroA,
      heroB,
      heroC,
      slot2BreakId: slot2Break.id,
      slot2TransferId: slot2Transfer.id,
      slot2SalvageId: slot2Salvage.id,
      slot2WardId: slot2Ward.id,
      slot2MightId: slot2Might.id,
      slot2VigorId: slot2Vigor.id,
      slot4CritBestId: slot4CritBest.id,
      slot4CritEpicId: slot4CritEpic.id,
      slot4CritWornId: slot4CritWorn.id,
      slot4CdmgId: slot4Cdmg.id,
      slot4HpId: slot4Hp.id,
      slot4DefId: slot4Def.id,
    };
  });
}

async function settle(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready;
    await document.fonts.load('16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
  });
  await page.waitForTimeout(250);
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const drawer = root.querySelector('.rune-drawer');
    const font = getComputedStyle(drawer ?? root).fontFamily;
    const rootBox = root.getBoundingClientRect();
    const drawerBox = drawer.getBoundingClientRect();
    const problems = [];

    // Check font on key surfaces.
    for (const sel of ['.rune-drawer', '.rune-detail', '.rune-drawer-footer', '.rune-card-stat']) {
      const el = root.querySelector(sel);
      if (el && !getComputedStyle(el).fontFamily.includes('Galmuri11')) {
        problems.push(`font ${sel}: ${getComputedStyle(el).fontFamily}`);
      }
    }

    // Check footer controls fit cleanly without overflow/clipping.
    const footer = drawer.querySelector('.rune-drawer-footer');
    if (footer) {
      if (footer.scrollWidth > footer.clientWidth + 1) {
        problems.push(`footer-overflow ${footer.scrollWidth}>${footer.clientWidth}`);
      }
      for (const btn of footer.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.right > drawerBox.right + 1 || r.left < drawerBox.left - 1 || r.bottom > drawerBox.bottom + 1) {
          problems.push(`footer-btn-outside ${(btn.textContent ?? '').trim()}`);
        }
        const label = btn.querySelector('.px-btn-label');
        if (label && label.scrollWidth > label.clientWidth + 2) {
          problems.push(`footer-btn-clip ${(label.textContent ?? '').trim()}`);
        }
      }
    }

    // Check pinned actions stay visible inside detail container without clipping.
    const detailPanel = drawer.querySelector('.gear-drawer-detail');
    const actions = drawer.querySelector('.rune-detail .gear-actions');
    if (detailPanel && actions) {
      const dBox = detailPanel.getBoundingClientRect();
      for (const btn of actions.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.bottom > dBox.bottom + 1 || r.top < dBox.top - 1 || r.right > dBox.right + 1 || r.left < dBox.left - 1) {
          problems.push(`action-outside ${(btn.textContent ?? '').trim()}`);
        }
        const label = btn.querySelector('.px-btn-label');
        if (label && label.scrollWidth > label.clientWidth + 2) {
          problems.push(`action-clip ${(label.textContent ?? '').trim()}`);
        }
      }
    }

    // Check zero pairwise overlay overlap on every visible rune card.
    const grid = drawer.querySelector('.gear-drawer-grid');
    const gridBox = grid.getBoundingClientRect();
    const overlaps = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    for (const card of grid.querySelectorAll('.rune-drawer-card')) {
      const cBox = card.getBoundingClientRect();
      if (cBox.bottom < gridBox.top + 2 || cBox.top > gridBox.bottom - 2) continue;
      const parts = [
        ['stat', card.querySelector('.rune-card-stat')],
        ['lvl', card.querySelector('b')],
        ['lock', card.querySelector('.px-lock')],
        ['set', card.querySelector('small')],
        ['pips', card.querySelector('.gear-pips')],
        ['avatar', card.querySelector('.gear-card-avatar')],
      ].filter(([, el]) => el !== null);
      for (let i = 0; i < parts.length; i++) {
        const [n1, e1] = parts[i];
        const r1 = e1.getBoundingClientRect();
        for (let j = i + 1; j < parts.length; j++) {
          const [n2, e2] = parts[j];
          const r2 = e2.getBoundingClientRect();
          if (overlaps(r1, r2)) {
            problems.push(`card-overlap ${card.dataset.runeItem}:${n1}+${n2}`);
          }
        }
      }
    }

    // Check no visible text outside #management.
    for (const el of drawer.querySelectorAll('.px-btn-label, h2, h3, td, th')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const scrollParent = el.closest('.rune-detail-scroll, .gear-drawer-grid');
      if (scrollParent) {
        const sp = scrollParent.getBoundingClientRect();
        if (r.bottom < sp.top + 1 || r.top > sp.bottom - 1) continue;
      }
      if (r.left < rootBox.left - 1 || r.right > rootBox.right + 1 || r.top < rootBox.top - 1 || r.bottom > rootBox.bottom + 1) {
        problems.push(`outside ${(el.textContent ?? '').trim().slice(0, 40)}`);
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

async function shoot(page, filename) {
  await settle(page);
  await page.locator('#management').screenshot({ path: `${out}/${filename}` });
  await audit(page, filename);
}

try {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });

    const w = await seed(page);
    const root = page.locator('#management');

    // 1. Slot 2 drawer on hero wearing 4pc Swift + 2pc Fury, selecting unworn Fury rune that breaks 4pc Swift.
    await page.evaluate(async ([heroId, runeId]) => {
      await window.__management.openRunes('drawer', heroId, 2, runeId);
      window.__management.freezeAnimation?.(true);
    }, [w.heroA, w.slot2BreakId]);
    await root.locator('.rune-drawer').waitFor();
    await root.locator('.rune-set-chip.px-red').first().waitFor();
    await root.locator('.rune-main-filters').waitFor();
    await shoot(page, `rune-drawer-${width}-slot2-set-break.png`);

    // 2. Slot 4 drawer with Free enabled and CRIT main-stat filter active.
    await root.locator('[data-rune-select="4"]').click();
    await root.locator('[data-action="rune-free"]').click();
    await root.locator('[data-rune-main="critChance"]').click();
    await root.locator(`[data-rune-item="${w.slot4CritBestId}"]`).waitFor();
    // Verify worn CRIT rune is hidden when Free is active.
    assert.equal(await root.locator(`[data-rune-item="${w.slot4CritWornId}"]`).count(), 0, 'Free filter must hide worn runes');
    await root.locator(`[data-rune-item="${w.slot4CritBestId}"]`).click();
    await shoot(page, `rune-drawer-${width}-slot4-filtered.png`);

    // Quick verification: switching to fixed Slot 1 hides main-stat filter and resets it.
    await root.locator('[data-rune-select="1"]').click();
    assert.equal(await root.locator('.rune-main-filters').count(), 0, 'Fixed slot 1 must hide main-stat filter pills');
    await root.locator('[data-rune-select="4"]').click();
    assert.equal(await root.locator('[data-rune-main="all"]').getAttribute('aria-pressed'), 'true', 'Switching slots must reset main-stat filter to All');

    // 3. Salvage inline confirmation on an unworn, unlocked rune.
    await root.locator('[data-rune-select="2"]').click();
    await root.locator(`[data-rune-item="${w.slot2SalvageId}"]`).click();
    await root.locator('[data-action="rune-salvage"]').click();
    await root.locator('[data-action="rune-salvage-confirm"]').waitFor();
    await shoot(page, `rune-drawer-${width}-salvage-confirm.png`);

    // Verify Escape cancels salvage review without closing the drawer (re-focus after settle() blur).
    await root.locator('[data-action="rune-salvage-cancel"]').focus();
    await page.keyboard.press('Escape');
    await root.locator('[data-action="rune-salvage"]').waitFor();
    assert.equal(await root.locator('.rune-drawer').count(), 1, 'Escape during salvage review must keep drawer open');

    // 4. Transfer & equip view for a rune worn by another hero.
    // Turn off Free filter so worn runes are shown.
    await root.locator('[data-action="rune-free"]').click();
    await root.locator(`[data-rune-item="${w.slot2TransferId}"]`).click();
    await root.getByRole('button', { name: 'Transfer & equip' }).waitFor();
    await shoot(page, `rune-drawer-${width}-transfer.png`);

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
console.log('rune-drawer-clarity shots ok');
