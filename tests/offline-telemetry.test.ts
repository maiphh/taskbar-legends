import { describe, expect, it } from 'vitest';
import { CONFIG, ticksForSeconds } from '../src/config';
import { beginEncounter } from '../src/core/combat';
import { createState, input, step } from '../src/core/game';
import { hallDrops } from '../src/core/halls';
import { addRune } from '../src/core/runes';
import { applyOffline, expectedFarmRewards, hallFloorForecast, offlineProjection } from '../src/core/save';
import { hasWelcomeExtras, type WelcomeData } from '../src/pixel-ui';

const HOUR = 3_600_000;

function strongAccount(highest = 20) {
  const state = createState(1);
  state.highestCleared = highest;
  state.progress = highest === CONFIG.stages.length ? { kind: 'COMPLETE', stage: highest } : { kind: 'PUSHING', stage: highest + 1 };
  for (const hero of state.roster) { hero.level = 35; hero.evolve = 6; }
  beginEncounter(state);
  return state;
}

function earnHallFloor(state: ReturnType<typeof createState>, hall: 'embers' | 'hexes', floor: number) {
  for (let f = 1; f <= floor; f += 1) {
    input(state, { type: 'pinHall', hall, floor: f });
    for (let i = 0; i < ticksForSeconds(45) && !state.halls.best[hall][f - 1]; i += 1) step(state);
  }
}

describe('offline telemetry and hall forecasts', () => {
  it('returns zeroed material and rune totals when elapsedMs <= 0', () => {
    const state = strongAccount(12);
    for (const elapsed of [0, -5000]) {
      expect(applyOffline(state, elapsed)).toMatchObject({
        seconds: 0,
        rations: { basic: 0, fine: 0, rich: 0 },
        tomes: 0,
        runes: 0,
        runesSalvaged: 0,
      });
    }
  });

  it('reports exact Campaign rations and runes (pre-unlock, post-unlock, and full-bag overflow)', () => {
    // Before stage 10: Basic rations accrue, zero runes.
    const early = strongAccount(5);
    const beforeBasic = early.materials.rations.basic;
    const earlyResult = applyOffline(early, 1 * HOUR); // < 2h so 0 chests
    expect(earlyResult.chests).toBe(0);
    expect(earlyResult.rations).toEqual({ basic: early.materials.rations.basic - beforeBasic, fine: 0, rich: 0 });
    expect(earlyResult.rations.basic).toBeGreaterThan(0);
    expect(earlyResult.tomes).toBe(0);
    expect(earlyResult.runes).toBe(0);
    expect(earlyResult.runesSalvaged).toBe(0);

    // After stage 10 with an earned Campaign farm proof on stage 10+: kept runes match bag growth.
    const mid = strongAccount(12);
    mid.progress = { kind: 'FARMING', stage: 12, failedStage: 13, retryAtTick: 999_999, failedPower: 0, failures: 1 };
    beginEncounter(mid);
    step(mid, ticksForSeconds(60));
    const beforeMidBasic = mid.materials.rations.basic;
    const beforeMidRunes = mid.runes.length;
    const midResult = applyOffline(mid, 8 * HOUR);
    expect(midResult.rations.basic).toBe(mid.materials.rations.basic - beforeMidBasic - midResult.chests * CONFIG.heroProgression.chestBasic);
    expect(midResult.rations.fine).toBe(0);
    expect(midResult.rations.rich).toBe(0);
    expect(midResult.tomes).toBe(0);
    expect(midResult.runes).toBe(mid.runes.length - beforeMidRunes);
    expect(midResult.runes).toBeGreaterThan(0);
    expect(midResult.runesSalvaged).toBe(0);

    // Full locked rune bag: every offline rune drop auto-salvages rather than claiming kept.
    const full = strongAccount(12);
    full.progress = { kind: 'FARMING', stage: 12, failedStage: 13, retryAtTick: 999_999, failedPower: 0, failures: 1 };
    beginEncounter(full);
    step(full, ticksForSeconds(60));
    while (full.runes.length < CONFIG.runes.inventoryCap) addRune(full, 12);
    for (const rune of full.runes) rune.locked = true;
    const bagSizeBefore = full.runes.length;
    const fullResult = applyOffline(full, 8 * HOUR);
    expect(full.runes.length).toBe(bagSizeBefore);
    expect(fullResult.runes).toBe(0);
    expect(fullResult.runesSalvaged).toBeGreaterThan(0);
  });

  it('reports exact Hall of Embers rations and Hall of Hexes tomes', () => {
    const embers = strongAccount(20);
    earnHallFloor(embers, 'embers', 8);
    const beforeEmbers = { ...embers.materials.rations };
    const beforeEmbersTomes = embers.materials.tomes;
    const embersResult = applyOffline(embers, 8 * HOUR);
    expect(embersResult.rations.basic).toBe(embers.materials.rations.basic - beforeEmbers.basic - embersResult.chests * CONFIG.heroProgression.chestBasic);
    expect(embersResult.rations.fine).toBe(embers.materials.rations.fine - beforeEmbers.fine);
    expect(embersResult.rations.rich).toBe(embers.materials.rations.rich - beforeEmbers.rich);
    expect(embersResult.rations.basic).toBeGreaterThan(0);
    expect(embersResult.rations.fine).toBeGreaterThan(0);
    expect(embersResult.rations.rich).toBeGreaterThan(0);
    expect(embersResult.tomes).toBe(0);
    expect(embers.materials.tomes).toBe(beforeEmbersTomes);
    expect(embersResult.runes).toBeGreaterThan(0);

    const hexes = strongAccount(20);
    earnHallFloor(hexes, 'hexes', 4);
    const beforeHexesTomes = hexes.materials.tomes;
    const hexesResult = applyOffline(hexes, 8 * HOUR);
    expect(hexesResult.tomes).toBe(hexes.materials.tomes - beforeHexesTomes);
    expect(hexesResult.tomes).toBeGreaterThan(0);
    expect(hexesResult.rations).toEqual({ basic: 0, fine: 0, rich: 0 });
    expect(hexesResult.runes).toBeGreaterThan(0);
  });

  it('computes offlineProjection material/rune rates without offlineEfficiency and keeps campaignBaseline on Campaign', () => {
    // Below rune unlock stage: runesPerHour is 0, campaignBaseline is null when highestCleared === 0.
    const fresh = createState(1);
    const freshProj = offlineProjection(fresh);
    const freshClearsPerHour = 3600 / freshProj.clearSeconds;
    expect(freshProj.rationsPerHour.basic).toBeCloseTo(freshClearsPerHour * CONFIG.heroProgression.stageBasicChance, 6);
    expect(freshProj.rationsPerHour.fine).toBe(0);
    expect(freshProj.rationsPerHour.rich).toBe(0);
    expect(freshProj.tomesPerHour).toBe(0);
    expect(freshProj.runesPerHour).toBe(0);
    expect(freshProj.campaignBaseline).toBeNull();

    // Earn a Campaign clear on 2-4 (stage 14), then pin Hall of Embers F8.
    const state = strongAccount(20);
    state.progress = { kind: 'FARMING', stage: 14, failedStage: 15, retryAtTick: 999_999, failedPower: 0, failures: 1 };
    beginEncounter(state);
    step(state, ticksForSeconds(60));
    const campOnly = offlineProjection(state);
    expect(campOnly.earned).toBe(true);
    expect(campOnly.stageId).toBe('2-4');
    expect(campOnly.campaignBaseline).toEqual({
      stage: 14,
      stageId: '2-4',
      goldPerHour: campOnly.goldPerHour,
      earned: true,
    });

    earnHallFloor(state, 'embers', 8);
    // Confirm material/rune rates are independent of offlineEfficiency.
    const prevEff = CONFIG.idle.offlineEfficiency;
    try {
      CONFIG.idle.offlineEfficiency = 0.5;
      const proj = offlineProjection(state);
      const clearsPerHour = 3600 / proj.clearSeconds;
      const drops = hallDrops('embers', 8);
      expect(proj.stageId).toBe('Embers F8');
      expect(proj.rationsPerHour.basic).toBeCloseTo(clearsPerHour * (drops.rations[0] ?? 0), 6);
      expect(proj.rationsPerHour.fine).toBeCloseTo(clearsPerHour * (drops.rations[1] ?? 0), 6);
      expect(proj.rationsPerHour.rich).toBeCloseTo(clearsPerHour * (drops.rations[2] ?? 0), 6);
      expect(proj.tomesPerHour).toBe(0);
      expect(proj.runesPerHour).toBeCloseTo(clearsPerHour * CONFIG.runes.offlineDropChance, 6);
      // campaignBaseline remains anchored to Campaign 2-4 even while Embers F8 is pinned.
      expect(proj.campaignBaseline).not.toBeNull();
      expect(proj.campaignBaseline?.stage).toBe(14);
      expect(proj.campaignBaseline?.stageId).toBe('2-4');
      expect(proj.campaignBaseline?.earned).toBe(true);
      expect(proj.campaignBaseline?.goldPerHour).toBeCloseTo(campOnly.goldPerHour * 0.5, 4);
    } finally {
      CONFIG.idle.offlineEfficiency = prevEff;
    }
  });

  it('computes measured and estimated hallFloorForecast with Campaign comparison', () => {
    const fresh = createState(1);
    const noBaseline = hallFloorForecast(fresh.halls, 'embers', 1, offlineProjection(fresh).campaignBaseline);
    expect(noBaseline.measured).toBe(false);
    expect(noBaseline.clearSeconds).toBe(CONFIG.idle.avgFarmClearSecDefault);
    expect(noBaseline.vsCampaignGoldPct).toBeNull();
    expect(noBaseline.vsCampaignStageId).toBeNull();

    const state = strongAccount(10);
    state.halls.best.embers = [24];
    const baseline = offlineProjection(state).campaignBaseline!;
    expect(baseline).toMatchObject({ stage: 10, stageId: '1-10', earned: false });
    const expectedCampGold = expectedFarmRewards(10).gold / CONFIG.idle.avgFarmClearSecDefault * 3600 * CONFIG.idle.offlineEfficiency;
    expect(baseline.goldPerHour).toBeCloseTo(expectedCampGold, 6);

    const measured = hallFloorForecast(state.halls, 'embers', 1, baseline);
    expect(measured.measured).toBe(true);
    expect(measured.clearSeconds).toBe(24);
    const expectedHallGold = CONFIG.halls.gold[0]! / 24 * 3600 * CONFIG.idle.offlineEfficiency;
    expect(measured.goldPerHour).toBeCloseTo(expectedHallGold, 6);
    expect(measured.vsCampaignGoldPct).toBe(Math.round((expectedHallGold / baseline.goldPerHour - 1) * 100));
    expect(measured.vsCampaignStageId).toBe('1-10');
    const f1Drops = hallDrops('embers', 1);
    expect(measured.rationsPerHour.basic).toBeCloseTo((3600 / 24) * (f1Drops.rations[0] ?? 0), 6);
    expect(measured.tomesPerHour).toBe(0);

    const estimated = hallFloorForecast(state.halls, 'embers', 2, baseline);
    expect(estimated.measured).toBe(false);
    expect(estimated.clearSeconds).toBe(CONFIG.idle.avgFarmClearSecDefault);
    const expectedF2Gold = CONFIG.halls.gold[1]! / CONFIG.idle.avgFarmClearSecDefault * 3600 * CONFIG.idle.offlineEfficiency;
    expect(estimated.goldPerHour).toBeCloseTo(expectedF2Gold, 6);
    expect(estimated.vsCampaignGoldPct).toBe(Math.round((expectedF2Gold / baseline.goldPerHour - 1) * 100));
  });

  it('classifies WelcomeData extras accurately via hasWelcomeExtras', () => {
    const base: WelcomeData = {
      seconds: 3600, rawSeconds: 3600, capped: false, clears: 100, gold: 1000, xp: 500, chests: 1,
      heroes: [], stage: 1, earned: false, farmReason: 'no-earned-clear', best: null, choices: 0,
    };
    expect(hasWelcomeExtras(base)).toBe(false);
    expect(hasWelcomeExtras({ ...base, rations: { basic: 0, fine: 0, rich: 0 }, tomes: 0, runes: 0, runesSalvaged: 0 })).toBe(false);
    expect(hasWelcomeExtras({ ...base, rations: { basic: 1, fine: 0, rich: 0 } })).toBe(true);
    expect(hasWelcomeExtras({ ...base, rations: { basic: 0, fine: 2, rich: 0 } })).toBe(true);
    expect(hasWelcomeExtras({ ...base, rations: { basic: 0, fine: 0, rich: 1 } })).toBe(true);
    expect(hasWelcomeExtras({ ...base, tomes: 1 })).toBe(true);
    expect(hasWelcomeExtras({ ...base, runes: 1 })).toBe(true);
    expect(hasWelcomeExtras({ ...base, runesSalvaged: 1 })).toBe(true);
  });
});
