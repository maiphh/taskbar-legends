import { describe, expect, it } from 'vitest';
import { CONFIG, ticksForSeconds } from '../src/config';
import { autoEquip, chest, upgrade } from '../src/core/economy';
import { createState, step } from '../src/core/game';
import type { GameState, Progress } from '../src/core/model';
import { hallLabel } from '../src/core/halls';
import { expectedFarmRewards } from '../src/core/save';
import { affordability, betterUnequippedGear, campaignPresentation, compactBossAction, stageCue, stageIntel, upgradeDelta, upgradePopups } from '../src/core/selectors';
import { emit } from '../src/core/events';

function geared(): GameState {
  const state = createState(3);
  for (let index = 0; index < 6; index += 1) chest(state, 1);
  autoEquip(state); state.gold = 0; state.tickets = 0;
  return state;
}
describe('affordability selector', () => {
  it('flags nothing when broke, and each button when its action becomes possible', () => {
    const state = geared();
    expect(betterUnequippedGear(state)).toBeUndefined();
    expect(affordability(state)).toEqual({ heroes: false, gear: false, recruit: false, boss: false });
    state.gold = 1_000_000;
    expect(affordability(state)).toMatchObject({ heroes: true, gear: true });
    state.tickets = CONFIG.gacha.costTickets;
    expect(affordability(state).recruit).toBe(true);
  });
  it('flags Gear for a better unequipped drop even without gold', () => {
    const state = createState(3); state.gold = 0; chest(state, 1);
    expect(betterUnequippedGear(state)).toBeDefined();
    expect(affordability(state)).toMatchObject({ gear: true, heroes: false });
  });
  it('is pure', () => {
    const state = geared(); state.gold = 1_000_000; const before = structuredClone(state);
    const first = state.inventory[0]; if (!first) throw new Error('no gear');
    affordability(state); upgradeDelta(state, first.id, 1); stageCue(state); upgradePopups(state);
    expect(state).toEqual(before);
  });
});

describe('campaign presentation selector', () => {
  it('describes each progress kind, distinguishes boss target from farm stage, and explains retry behavior', () => {
    expect(campaignPresentation({ kind: 'PUSHING', stage: 3 }, false)).toMatchObject({ lane: 'Stage 1-3 · Pushing', action: null });
    expect(campaignPresentation({ kind: 'FARMING', stage: 9, failedStage: 10, retryAtTick: 50, failedPower: 0, failures: 1 }, false)).toMatchObject({ lane: 'Farming 1-9', management: expect.stringContaining('auto retries toward 1-10'), action: 'Push now' });
    expect(campaignPresentation({ kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 }, false)).toMatchObject({ lane: 'Boss 1-10 ready', management: expect.stringContaining('farming 1-9'), action: 'Fight boss' });
    expect(campaignPresentation({ kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 2 }, false)).toMatchObject({ action: 'Retry boss', management: expect.stringContaining('2 failed') });
    expect(campaignPresentation({ kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 1 }, false)).toMatchObject({ lane: 'Gorm, the Ashen Brute', action: null });
    expect(campaignPresentation({ kind: 'COMPLETE', stage: CONFIG.stages.length }, false)).toMatchObject({ lane: 'Campaign complete', management: expect.stringContaining('final stage'), action: null });
  });
  it('marks paused campaigns and does not mutate the supplied progress', () => {
    const progress = { kind: 'BOSS_READY' as const, stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 }, before = structuredClone(progress);
    expect(campaignPresentation(progress, true).management).toContain('Paused');
    expect(progress).toEqual(before);
  });
});

describe('upgrade feedback', () => {
  it('reports the equipped hero stat gain from the logged upgrade event, then expires', () => {
    const state = geared(); state.gold = 1_000_000;
    const weapon = state.inventory.find(item => item.slot === 'weapon' && state.roster.some(hero => hero.equipment.weapon === item.id));
    if (!weapon) throw new Error('no equipped weapon');
    upgrade(state, weapon.id);
    expect(state.events.at(-1)?.data).toMatchObject({ type: 'upgrade', gearId: weapon.id, level: 1 });
    const [popup] = upgradePopups(state);
    expect(popup?.delta.atk).toBeGreaterThan(0);
    expect(popup?.delta.label).toMatch(/^\+\d+ ATK/);
    expect(popup?.delta.heroId).toBe(state.roster.find(hero => hero.equipment.weapon === weapon.id)?.id);
    // Two-colour popup: stat segment(s) green, DPS blue; label joins them with two spaces (ui.md §10).
    expect(popup?.delta.segments[0]).toMatchObject({ kind: 'stat', text: expect.stringMatching(/^\+\d+ ATK$/) });
    expect(popup?.delta.segments.filter(segment => segment.kind === 'dps').every(segment => /^\+[\d.]+% DPS$/.test(segment.text))).toBe(true);
    expect(popup?.delta.label).toBe(popup?.delta.segments.map(segment => segment.text).join('  '));
    step(state, ticksForSeconds(CONFIG.view.upgradePopupSeconds));
    expect(upgradePopups(state)).toEqual([]);
  });
  it('falls back to a level label for unequipped gear', () => {
    const state = createState(3); chest(state, 1); state.gold = 1_000_000;
    const item = state.inventory.find(value => !state.roster.some(hero => Object.values(hero.equipment).includes(value.id))); if (!item) throw new Error('no unequipped item');
    upgrade(state, item.id);
    expect(upgradeDelta(state, item.id, 1)).toMatchObject({ heroId: null, label: '+1 LV (now +1)', segments: [{ kind: 'stat', text: '+1 LV (now +1)' }] });
  });
});

describe('stage cues', () => {
  it('shows a clear banner on a first clear for stageCueSeconds', () => {
    const state = createState(1); state.tick = 20; emit(state, { type: 'clear', stage: 1, first: true, durationSeconds: 4 });
    expect(stageCue(state)).toMatchObject({ kind: 'clear', stage: 1 });
    step(state, ticksForSeconds(CONFIG.view.stageCueSeconds));
    expect(stageCue(state)?.kind === 'clear' && stageCue(state)?.stage === 1).toBe(false);
  });
  it('announces boss ready when the boss gate opens, and Boss is flagged until it is attempted', () => {
    const state = createState(1); state.tick = 20; state.highestCleared = 9; state.progress = { kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 };
    emit(state, { type: 'clear', stage: 9, first: true, durationSeconds: 4 });
    const cue = stageCue(state);
    expect(cue).toMatchObject({ kind: 'boss', clearedStage: state.highestCleared });
    expect(affordability(state).boss).toBe(true);
  });
});

describe('compactBossAction selector', () => {
  it('returns null when no manual boss or hall retry is waiting', () => {
    const cases: Progress[] = [
      { kind: 'PUSHING', stage: 3 },
      { kind: 'FARMING', stage: 4, failedStage: 5, retryAtTick: 100, failedPower: 0, failures: 1 },
      { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 },
      { kind: 'COMPLETE', stage: CONFIG.stages.length },
      { kind: 'HALL', hall: 'embers', floor: 2, activeFloor: 2, stage: 10, campaign: { kind: 'PUSHING', stage: 11 } },
    ];
    for (const progress of cases) expect(compactBossAction(progress)).toBeNull();
  });

  it('returns Boss on first attempt and Retry after losses in BOSS_READY', () => {
    expect(compactBossAction({ kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 }))
      .toEqual({ label: 'Boss', ariaLabel: 'Fight Boss 1-10', tone: 'boss' });
    expect(compactBossAction({ kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 2 }))
      .toEqual({ label: 'Retry', ariaLabel: 'Retry Boss 1-10', tone: 'boss' });
  });

  it('returns Retry with hall tone when a pinned Hall floor fell back to farming', () => {
    const progress: Progress = { kind: 'HALL', hall: 'embers', floor: 2, activeFloor: 1, stage: 9, campaign: { kind: 'PUSHING', stage: 11 } };
    const before = structuredClone(progress);
    expect(compactBossAction(progress))
      .toEqual({ label: 'Retry', ariaLabel: `Retry ${hallLabel('embers', 2)}`, tone: 'hall' });
    expect(progress).toEqual(before);
  });
});

describe('stageIntel selector', () => {
  it('reports Ch. 1 normal stage 1-1 lineup, rewards, and no unlocks', () => {
    const intel = stageIntel(1);
    expect(intel.waveCount).toBe(3);
    expect(intel.isBoss).toBe(false);
    expect(intel.timeoutSec).toBeNull();
    expect(intel.boss).toBeNull();
    expect(intel.unlocks).toEqual([]);
    expect(intel.enemies).toEqual([
      { id: 'grunt', name: 'Goblin', count: 9, atlasKey: CONFIG.view.enemyAssets.grunt, roleTag: 'Melee', isBoss: false, isHazard: false },
    ]);
    expect(intel.rewards).toEqual(expectedFarmRewards(1));
  });

  it('reports Ch. 1 boss 1-10 mechanics, portrait key, unlocks, and rewards', () => {
    const intel = stageIntel(10);
    expect(intel.waveCount).toBe(1);
    expect(intel.isBoss).toBe(true);
    expect(intel.timeoutSec).toBe(22);
    expect(intel.enemies).toEqual([
      { id: 'boss_ch1', name: 'Gorm, the Ashen Brute', count: 1, atlasKey: CONFIG.enemies.boss_ch1.heroSprite, roleTag: 'Boss', isBoss: true, isHazard: true },
    ]);
    expect(intel.boss).toEqual({
      name: 'Gorm, the Ashen Brute',
      cleaveEvery: 4,
      cleaveLabel: CONFIG.enemies.boss_ch1.skills.cleave.telegraphLabel,
      enrageHpPct: 0.3,
      enrageAtkMult: 1.5,
      timeoutSec: 22,
    });
    expect(intel.unlocks).toEqual(['Runes', CONFIG.halls.embers.name]);
    expect(intel.rewards).toEqual(expectedFarmRewards(10));
  });

  it('surfaces Ch. 2 Assassin on 2-1 and both Assassin and Bomber on 2-2', () => {
    const stage11 = stageIntel(11);
    expect(stage11.enemies.some(e => e.id === 'assassin' && e.isHazard && e.roleTag === 'Targets rear')).toBe(true);
    expect(stage11.enemies.some(e => e.id === 'bomber')).toBe(false);
    expect(stage11.rewards).toEqual(expectedFarmRewards(11));

    const stage12 = stageIntel(12);
    expect(stage12.enemies.some(e => e.id === 'assassin' && e.isHazard && e.roleTag === 'Targets rear')).toBe(true);
    expect(stage12.enemies.some(e => e.id === 'bomber' && e.isHazard && e.roleTag === 'AoE blast')).toBe(true);
    expect(stage12.rewards).toEqual(expectedFarmRewards(12));
  });

  it('reports Ch. 2 boss 2-10 lineup with Goblin add, mechanics, and Hall of Hexes unlock', () => {
    const intel = stageIntel(20);
    expect(intel.isBoss).toBe(true);
    expect(intel.enemies.map(e => [e.id, e.name, e.count])).toEqual([
      ['boss_ch2', 'Nyx, the Hex Sovereign', 1],
      ['grunt', 'Goblin', 1],
    ]);
    expect(intel.boss).toMatchObject({
      name: 'Nyx, the Hex Sovereign',
      cleaveEvery: 4,
      enrageHpPct: 0.3,
      enrageAtkMult: 1.5,
      timeoutSec: 21,
    });
    expect(intel.unlocks).toEqual([CONFIG.halls.hexes.name]);
    expect(intel.rewards).toEqual(expectedFarmRewards(20));
  });

  it('matches expectedFarmRewards and valid atlas keys across all campaign stages', () => {
    const validAtlasKeys = new Set<string>([
      ...Object.values(CONFIG.view.enemyAssets),
      CONFIG.enemies.boss_ch1.heroSprite,
      CONFIG.enemies.boss_ch2.heroSprite,
    ]);
    for (let stage = 1; stage <= CONFIG.stages.length; stage += 1) {
      const intel = stageIntel(stage);
      expect(intel.rewards).toEqual(expectedFarmRewards(stage));
      expect(intel.enemies.length).toBeGreaterThan(0);
      for (const enemy of intel.enemies) {
        expect(enemy.atlasKey.length).toBeGreaterThan(0);
        expect(validAtlasKeys.has(enemy.atlasKey)).toBe(true);
      }
    }
  });
});
