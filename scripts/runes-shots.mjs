/* global window, document, process, console, HTMLElement, getComputedStyle, localStorage */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const out = 'docs/screenshots/runes';
const video = '/workspace/vfx-research/runes.mp4';
const url = process.env.BASE_URL ?? 'http://localhost:5175/';
const chrome = process.env.CHROMIUM_EXECUTABLE_PATH;
assert.ok(chrome, 'CHROMIUM_EXECUTABLE_PATH is required');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

/** Seeds a mid-game rune state: hero A wears 4 Swift + 2 Fury (mixed levels), others wear a few, ~55 runes in the bag. */
async function seed(page) {
  const result = await page.evaluate(async () => {
    const { rollRune, equipRune, setRuneLocked, runeSlots } = await import('/src/core/runes.ts');
    const { CONFIG } = await import('/src/config.ts');
    const { skipGuide } = await import('/src/core/quests.ts');
    const game = window.__game;
    await game.whenReady();
    game.pause();
    const state = game.debugRunes(7);
    skipGuide(state, state.quests.step, true);
    for (const hero of state.roster) hero.runes = [null, null, null, null, null, null];
    state.runes = [];
    const make = (slot, set, rarity, level) => {
      const rune = rollRune(state, 12);
      rune.slot = slot; rune.set = set; rune.rarity = rarity; rune.level = level;
      const table = Object.entries(CONFIG.runes.mainBySlot[String(slot)]);
      const pick = table[(state.nextRuneId * 7 + slot) % table.length];
      const flat = ['atk', 'hp', 'def'].includes(pick[0]);
      rune.main = { stat: pick[0], value: Math.round((pick[1][0] + pick[1][1]) / 2 * CONFIG.runes.rarityMult[rarity] * (flat ? 1 + CONFIG.runes.flatStageGrowth * 11 : 1) * 1000) / 1000 };
      const want = CONFIG.runes.startingSubs[rarity] + Math.min(4 - CONFIG.runes.startingSubs[rarity], Math.floor(level / 3));
      const stats = Object.keys(CONFIG.runes.subRoll).filter(stat => stat !== rune.main.stat);
      rune.subs = [];
      for (let i = 0; i < want; i++) {
        const stat = stats[(slot * 3 + i * 2 + state.nextRuneId) % stats.length];
        if (rune.subs.some(sub => sub.stat === stat)) continue;
        const [lo, hi] = CONFIG.runes.subRoll[stat];
        const rolls = 1 + (i === 0 && level >= 12 ? 1 : 0);
        rune.subs.push({ stat, value: Math.round(((lo + hi) / 2) * rolls * 1000) / 1000, rolls });
      }
      state.runes.push(rune);
      return rune;
    };
    const rarities = ['common', 'rare', 'epic', 'legendary'];
    const sets = ['swift', 'might', 'ward', 'fury', 'vigor', 'focus', 'leech', 'bastion'];
    const heroA = state.partyIds[0], heroB = state.partyIds[1], heroC = state.partyIds[2] ?? state.partyIds[1];
    const loadout = [[1, 'swift', 'epic', 9], [2, 'swift', 'legendary', 12], [3, 'swift', 'rare', 6], [4, 'swift', 'epic', 3], [5, 'fury', 'rare', 6], [6, 'fury', 'epic', 9]];
    for (const [slot, set, rarity, level] of loadout) equipRune(state, heroA, make(slot, set, rarity, level).id);
    for (let i = 0; i < 48; i++) make(1 + (i % 6), sets[(i * 5) % 8], rarities[[0, 0, 1, 1, 2, 0, 1, 3][i % 8]], [0, 0, 3, 3, 6, 0, 9, 12, 0, 2][i % 10]);
    const bag = state.runes.filter(rune => !state.roster.some(hero => runeSlots(hero).includes(rune.id)));
    const forB = [1, 3, 5].map(slot => bag.find(rune => rune.slot === slot));
    forB.forEach(rune => rune && equipRune(state, heroB, rune.id));
    const forC = bag.filter(rune => rune.slot === 2).slice(1, 2);
    forC.forEach(rune => equipRune(state, heroC, rune.id));
    const lockable = bag.find(rune => rune.rarity === 'epic' && !forB.includes(rune));
    if (lockable) setRuneLocked(state, lockable.id, true);
    const detail = make(2, 'swift', 'legendary', 8);
    detail.subs = detail.subs.slice(0, 3);
    const enhance = make(4, 'fury', 'epic', 8);
    enhance.subs = enhance.subs.slice(0, 3);
    state.gold = 900_000;
    game.load(state);
    return { heroA, heroB, heroC, detailId: detail.id, enhanceId: enhance.id, runes: state.runes.length };
  });
  console.log('seeded', JSON.stringify(result));
  return result;
}
async function settle(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await document.fonts.ready; await document.fonts.load('16px Galmuri11');
    await Promise.all([...document.querySelectorAll('#management img')].map(img => img.decode().catch(() => undefined)));
  });
  await page.waitForTimeout(250);
}
async function audit(page, name) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('#management');
    const font = getComputedStyle(document.querySelector('.rune-layout, .gear-drawer, .gear-enhance-screen, .hero-book') ?? root).fontFamily;
    const box = root.getBoundingClientRect(); const problems = [];
    for (const el of root.querySelectorAll('.px-btn-label, h2, h3, p, small, b, td, th')) {
      const rect = el.getBoundingClientRect(); if (rect.width < 1 || rect.height < 1) continue;
      const text = (el.textContent ?? '').trim().slice(0, 48);
      if (rect.left < box.left - 1 || rect.top < box.top - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1) problems.push(`outside ${text}`);
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') problems.push(`clip ${text}`);
    }
    const broken = [...root.querySelectorAll('img')].filter(img => img.complete && img.naturalWidth === 0).map(img => img.getAttribute('src'));
    return { font, problems, broken };
  });
  if (!report.font.includes('Galmuri11')) console.log(`AUDIT ${name} font ${report.font}`);
  if (report.broken.length) console.log(`AUDIT ${name} broken images ${report.broken.join(',')}`);
  if (report.problems.length) console.log(`AUDIT ${name} ${report.problems.join(' | ')}`);
}
async function shoot(page, width, name) { await settle(page); await page.screenshot({ path: `${out}/runes-${width}-${name}.png` }); await audit(page, `${width}-${name}`); }

async function stills() {
  for (const [width, height] of [[1280, 720], [960, 640]]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    const w = await seed(page); const root = page.locator('#management');
    const open = (step, slot, id) => page.evaluate(async ([s, h, sl, i]) => { await window.__management.openRunes(s, h, sl, i); window.__management.freezeAnimation?.(true); }, [step, w.heroA, slot, id]);
    await open('tab', 1); await root.locator('.rune-layout').waitFor(); await shoot(page, width, 'tab');
    await open('drawer', 2); await root.locator('.rune-drawer').waitFor(); await shoot(page, width, 'drawer');
    await root.locator(`[data-rune-item="${w.detailId}"]`).click(); await root.locator('.rune-detail').waitFor(); await shoot(page, width, 'detail');
    await open('enhance', 4, w.enhanceId); await root.locator('.gear-enhance-screen').waitFor(); await shoot(page, width, 'enhance');
    await root.locator('[data-action="rune-picker"]').click();
    await root.locator('[data-action="rune-target"][data-value="12"]').click();
    await root.locator('[data-action="rune-auto"]').click();
    await root.getByRole('dialog', { name: 'Rune enhancement result' }).waitFor(); await shoot(page, width, 'auto-result');
    await page.evaluate(async h => { await window.__management.openRunes('tab', h, 1); }, w.heroC);
    await root.locator('.rune-layout').waitFor();
    await root.locator('[data-action="rune-best"]').click();
    await page.waitForFunction(() => /runes? changed/.test(document.querySelector('#management')?.textContent ?? ''));
    await shoot(page, width, 'use-best');
    await context.close();
    if (errors.length) console.log('PAGE ERRORS', errors.join(' | '));
  }
}

async function clip() {
  const temp = await mkdtemp(join(tmpdir(), 'runes-video-'));
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: 'en-US', recordVideo: { dir: temp, size: { width: 1280, height: 720 } } });
    await context.addInitScript(() => localStorage.clear());
    const page = await context.newPage(); const started = Date.now();
    await page.goto(url, { waitUntil: 'networkidle' });
    const w = await seed(page); const root = page.locator('#management'); const hold = ms => page.waitForTimeout(ms);
    await page.evaluate(async h => { await window.__management.openRunes('tab', h, 1); }, w.heroA);
    await root.locator('.rune-layout').waitFor(); await page.evaluate(async () => { await document.fonts.ready; });
    const setup = (Date.now() - started) / 1000;
    await hold(1800);
    await root.locator('[data-rune-slot="4"]').click(); await root.locator('.rune-drawer').waitFor(); await hold(1800);
    // remove the worn Swift (set drops to 3/4), filter Swift, then equip the best Swift card (back to 4/4)
    await root.locator('[data-action="rune-remove"]').click(); await hold(1500);
    await root.locator('[data-rune-filter="swift"]').click(); await hold(1400);
    await root.locator('.rune-drawer-card').first().click(); await hold(1400);
    await root.locator('[data-action="rune-equip"]').click(); await hold(2000);
    await root.locator('[data-action="rune-enhance-open"]').click(); await root.locator('.gear-enhance-screen').waitFor(); await hold(1400);
    for (let i = 0; i < 3; i++) { await root.locator('[data-action="rune-enhance-one"]').click(); await hold(1300); }
    await root.locator('[data-action="rune-picker"]').click(); await hold(1100);
    const t12 = root.locator('[data-action="rune-target"][data-value="12"]');
    await (await t12.isDisabled() ? root.locator('[data-action="rune-target"][data-value="15"]') : t12).click(); await hold(800);
    await root.locator('[data-action="rune-auto"]').click(); await root.getByRole('dialog', { name: 'Rune enhancement result' }).waitFor(); await hold(2600);
    await root.locator('[data-action="rune-result-close"]').click(); await hold(500);
    await root.locator('[data-action="rune-enhance-back"]').click(); await hold(600);
    await page.keyboard.press('Escape'); await hold(900);
    await root.locator('[data-action="rune-best"]').click(); await hold(2400);
    const walk = (Date.now() - started) / 1000 - setup;
    const recording = page.video(); await context.close();
    await mkdir(dirname(video), { recursive: true });
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', await recording.path(), '-ss', setup.toFixed(3), '-t', Math.min(32, walk).toFixed(3), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video], { stdio: 'inherit' });
    console.log(`clip walk ${walk.toFixed(1)}s`);
  } finally { await rm(temp, { recursive: true, force: true }); }
}
try { if (!process.env.RUNES_CLIP_ONLY) await stills(); if (!process.env.RUNES_STILLS_ONLY) await clip(); } finally { await browser.close(); }
