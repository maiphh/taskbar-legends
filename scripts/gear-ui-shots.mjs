/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const out = 'docs/screenshots/gear-ui';
const video = '/workspace/vfx-research/gear-ui.mp4';
const url = process.env.BASE_URL ?? 'http://localhost:5173/';
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH;
assert.ok(chrome, 'CHROMIUM_EXECUTABLE_PATH is required');

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: chrome,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function seed(page) {
  const result = await page.evaluate(async () => {
    const { createState } = await import('/src/core/game.ts');
    const { blankEquipment, chest, equip, enhance, setLocked } = await import('/src/core/economy.ts');
    const { gearTemplateId } = await import('/src/core/model.ts');
    const { skipGuide } = await import('/src/core/quests.ts');
    const { CONFIG } = await import('/src/config.ts');
    let found = null;
    for (let n = 0; n < 40 && !found; n += 1) {
      const seed = 4721 + n;
      const probe = createState(seed);
      const weapon = probe.inventory.find(item => item.slot === 'weapon');
      weapon.level = 7;
      probe.gold = 1_000_000;
      const first = enhance(probe, weapon.id);
      const second = enhance(probe, weapon.id);
      if (first && second && (!first.success || !second.success)) found = { seed, expected: [first.success, second.success] };
    }
    if (!found) return { error: 'No seed produced a failed enhancement from +7' };
    const game = window.__game;
    await game.whenReady();
    game.pause();
    game.setSeed(found.seed);
    const state = game.getState();
    skipGuide(state, state.quests.step, true);
    for (const id of ['fw', 'hk1', 'mk1']) {
      if (!state.roster.some(hero => hero.id === id) && CONFIG.heroes.some(hero => hero.id === id)) {
        state.roster.push({ id, level: 10, xp: 0, stars: 2, equipment: blankEquipment() });
      }
    }
    const levels = { mw1: [28, 4], mw2: [22, 3], priest: [20, 3], hu1: [18, 2], wiz: [16, 2], fw: [12, 2], hk1: [11, 1], mk1: [9, 1] };
    for (const hero of state.roster) {
      const pair = levels[hero.id];
      if (pair) { hero.level = pair[0]; hero.stars = pair[1]; hero.xp = 0; }
    }
    let guard = 0;
    const count = slot => state.inventory.filter(item => item.slot === slot).length;
    while (guard < 80 && state.inventory.length < 32 && (state.inventory.length < 26 || ['weapon', 'armor', 'charm'].some(slot => count(slot) < 5))) {
      const before = state.inventory.length;
      chest(state, 6 + (guard % 3));
      guard += 1;
      if (state.inventory.length < before) break;
    }
    const worn = id => state.roster.some(hero => Object.values(hero.equipment).includes(id));
    const weakArmor = state.inventory.find(item => item.slot === 'armor');
    const weakCharm = state.inventory.find(item => item.slot === 'charm');
    const enhanceItem = state.inventory.filter(item => item.slot === 'weapon' && item.acquiredAt.source === 'drop')
      .sort((a, b) => b.stats.atk - a.stats.atk)[0] ?? state.inventory.find(item => item.slot === 'weapon');
    const mult = CONFIG.gear.rarityMult;
    const promote = (item, rarity) => {
      if (!item || item.rarity === rarity) return;
      const ratio = mult[rarity] / mult[item.rarity];
      item.rarity = rarity;
      item.templateId = gearTemplateId(item.slot, rarity);
      for (const key of Object.keys(item.stats)) {
        if (!item.stats[key]) continue;
        item.stats[key] = item.slot === 'charm' ? Math.round(item.stats[key] * ratio * 1000) / 1000 : Math.round(item.stats[key] * ratio);
      }
    };
    promote(enhanceItem, 'epic');
    enhanceItem.level = 7;
    const legendary = state.inventory.find(item => item.id !== enhanceItem.id && item.id !== weakArmor.id && item.id !== weakCharm.id && item.slot === 'weapon')
      ?? state.inventory.find(item => item.id !== enhanceItem.id && item.id !== weakArmor.id && item.id !== weakCharm.id);
    promote(legendary, 'legendary');
    let epics = state.inventory.filter(item => item.rarity === 'epic').length;
    for (const item of state.inventory) {
      if (epics >= 4) break;
      if (item.id === enhanceItem.id || item.id === weakArmor.id || item.id === weakCharm.id || item.rarity === 'legendary' || item.rarity === 'epic') continue;
      promote(item, 'epic');
      epics += 1;
    }
    weakArmor.stats.hp = 40;
    weakArmor.stats.def = 2;
    weakArmor.level = 0;
    weakCharm.stats = { hp: 0, atk: 0, def: 0, hpPct: 0, atkPct: 0.01, speedPct: 0, critChance: 0, critDamage: 0 };
    weakCharm.level = 0;
    const ladder = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12];
    let step = 0;
    for (const item of state.inventory) {
      if (item.id === enhanceItem.id || item.id === weakArmor.id || item.id === weakCharm.id) continue;
      item.level = ladder[step % ladder.length];
      step += 1;
    }
    for (const hero of state.roster) hero.equipment = blankEquipment();
    equip(state, 'mw1', enhanceItem.id);
    equip(state, 'mw1', weakArmor.id);
    equip(state, 'mw1', weakCharm.id);
    const wornWeapons = state.inventory.filter(item => item.slot === 'weapon' && item.id !== enhanceItem.id).slice(0, 3);
    ['mw2', 'hu1', 'wiz'].forEach((id, index) => { if (wornWeapons[index]) equip(state, id, wornWeapons[index].id); });
    const lockItem = state.inventory.find(item => item.id !== enhanceItem.id && !worn(item.id));
    if (lockItem) setLocked(state, lockItem.id, true);
    state.tick = 8000;
    state.gold = 2_500_000;
    for (const item of state.inventory.filter(entry => entry.acquiredAt.source === 'drop' && !worn(entry.id)).slice(0, 2)) item.acquiredAt.tick = state.tick - 500;
    try { game.load(state); }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
    const loaded = game.getState();
    return {
      seed: found.seed,
      expected: found.expected,
      heroId: 'mw1',
      enhanceId: enhanceItem.id,
      detailId: wornWeapons[0]?.id ?? enhanceItem.id,
      items: loaded.inventory.length,
      weapons: loaded.inventory.filter(item => item.slot === 'weapon').length,
      worn: wornWeapons.length,
      rate: Math.round((CONFIG.gear.upgrade.successRate[8] ?? 0) * 100),
    };
  });
  if (result.error) throw new Error(result.error);
  console.log('seeded', JSON.stringify(result));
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
}

async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.gear-drawer, .gear-enhance-screen, .hero-book')).fontFamily;
    const box = root.getBoundingClientRect();
    const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, td, th')) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const text = (el.textContent ?? '').trim().slice(0, 48);
      if (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1) problems.push(`outside ${text}`);
      if (el.classList.contains('px-btn-label') && el.scrollWidth > el.clientWidth + 1) problems.push(`clip ${text}`);
    }
    return { font, problems };
  });
  if (!report.font.includes('Galmuri11')) throw new Error(`${name} font is ${report.font}`);
  if (report.problems.length) console.log(name, report.problems.join(' | '));
}

async function shoot(page, width, name) {
  await settle(page);
  await page.screenshot({ path: `${out}/gear-ui-${width}-${name}.png` });
  await audit(page, `${width}-${name}`);
}

async function stills() {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    const world = await seed(page);
    const root = page.locator('#management');
    await page.evaluate(async ids => {
      await window.__management.openGear('drawer', 'mw1', 'weapon', ids.detailId);
      window.__management.freezeAnimation(true);
    }, world);
    await root.locator('.gear-drawer').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.gear-card-avatar img').length >= 2);
    await page.waitForTimeout(350);
    await root.locator('.gear-power-delta').filter({ hasText: 'Power' }).waitFor();
    const rate = await root.locator('.gear-drawer').innerText();
    assert.ok(rate.includes('Move from') || rate.includes('Equipped') || rate.includes('In stash'));
    await shoot(page, width, 'drawer');
    await root.locator(`.gear-drawer [data-equip-item="${world.enhanceId}"]`).click();
    await root.locator('.gear-power-delta').filter({ hasText: 'Power' }).waitFor();
    await shoot(page, width, 'detail');
    await page.evaluate(async id => { await window.__management.openGear('enhance', 'mw1', 'weapon', id); }, world.enhanceId);
    const success = await root.locator('.gear-enhance-rate').innerText();
    assert.ok(!success.includes('100%'), `expected a failing rate, saw ${success}`);
    assert.ok(success.includes('Success Rate'));
    await shoot(page, width, 'enhance');
    await page.evaluate(async id => { await window.__management.openGear('picker', 'mw1', 'weapon', id); }, world.enhanceId);
    await root.getByRole('dialog', { name: 'Select desired enhancement level' }).waitFor();
    await shoot(page, width, 'auto-picker');
    const nine = root.locator('[data-action="enhance-target"][data-value="9"]');
    const target = await nine.isDisabled() ? '12' : '9';
    await root.locator(`[data-action="enhance-target"][data-value="${target}"]`).click();
    await root.locator('[data-action="enhance-auto"]').click();
    await root.getByRole('dialog', { name: 'Enhancement result' }).waitFor();
    await shoot(page, width, 'auto-result');
    await root.locator('[data-action="enhance-result-close"]').click();
    await root.locator('[data-action="enhance-back"]').click();
    await root.locator('[data-equip-back]').click();
    await root.locator('.hero-items').waitFor();
    await root.locator('[data-action="quick-equip"]').click();
    await root.locator('.management-status').filter({ hasText: /items changed/ }).waitFor();
    const message = await root.locator('.management-status').innerText();
    assert.match(message, /[1-9]\d* items changed/);
    await shoot(page, width, 'quick-equip');
    await context.close();
    assert.deepEqual(errors, []);
  }
}

async function clip() {
  const temp = await mkdtemp(join(tmpdir(), 'gear-ui-video-'));
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: 'en-US',
      recordVideo: { dir: temp, size: { width: 1280, height: 720 } },
    });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage();
    const started = Date.now();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    const world = await seed(page);
    await page.evaluate(async () => { await window.__management.openGear('items', 'mw1'); });
    await page.locator('#management .hero-items').waitFor();
    await page.evaluate(async () => { await document.fonts.ready; });
    const setupSec = (Date.now() - started) / 1000;
    const root = page.locator('#management');
    const hold = ms => page.waitForTimeout(ms);
    await hold(1200);
    await root.locator('[data-hero="mw1"]').click();
    await hold(900);
    await root.locator('.hero-items [data-loadout-slot="weapon"]').click();
    await root.locator('.gear-drawer').waitFor();
    await hold(2600);
    await root.locator(`.gear-drawer [data-equip-item="${world.detailId}"]`).click();
    await root.locator('.gear-power-delta').filter({ hasText: 'Power' }).waitFor();
    await hold(1800);
    await root.locator(`.gear-drawer [data-equip-item="${world.enhanceId}"]`).click();
    await hold(1400);
    await root.locator('[data-action="equip-upgrade"]').click();
    await root.locator('.gear-enhance-screen').waitFor();
    await hold(1400);
    for (const success of world.expected) {
      await root.locator('[data-action="enhance-one"]').click();
      const feedback = root.locator('.gear-enhance-feedback');
      await feedback.filter({ hasText: success ? 'Enhancement success!' : 'Enhancement failed' }).waitFor();
      await hold(1700);
    }
    await root.locator('[data-action="enhance-picker"]').click();
    await root.getByRole('dialog', { name: 'Select desired enhancement level' }).waitFor();
    await hold(1200);
    const nine = root.locator('[data-action="enhance-target"][data-value="9"]');
    const target = await nine.isDisabled() ? '12' : '9';
    await root.locator(`[data-action="enhance-target"][data-value="${target}"]`).click();
    await hold(900);
    await root.locator('[data-action="enhance-auto"]').click();
    await root.getByRole('dialog', { name: 'Enhancement result' }).waitFor();
    await hold(2600);
    await root.locator('[data-action="enhance-result-close"]').click();
    await hold(700);
    await root.locator('[data-action="enhance-back"]').click();
    await hold(600);
    await root.locator('[data-equip-back]').click();
    await root.locator('.hero-items').waitFor();
    await hold(700);
    await root.locator('[data-action="quick-equip"]').click();
    await root.locator('.management-status').filter({ hasText: /items changed/ }).waitFor();
    await hold(2000);
    const walkSec = (Date.now() - started) / 1000 - setupSec;
    assert.ok(walkSec >= 20 && walkSec <= 30, `walkthrough was ${walkSec.toFixed(2)}s`);
    const recording = page.video();
    await context.close();
    assert.deepEqual(errors, []);
    await mkdir(dirname(video), { recursive: true });
    const duration = Math.min(30, Math.max(20, walkSec));
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', await recording.path(), '-ss', setupSec.toFixed(3), '-t', duration.toFixed(3),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video], { stdio: 'inherit' });
    console.log(`clip setup ${setupSec.toFixed(2)}s walk ${walkSec.toFixed(2)}s`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

try {
  await stills();
  if (!process.env.GEAR_UI_STILLS_ONLY) await clip();
} finally {
  await browser.close();
}
