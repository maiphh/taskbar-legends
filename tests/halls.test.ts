import { describe, expect, it } from 'vitest';
import { CONFIG, ticksForSeconds } from '../src/config';
import { beginEncounter } from '../src/core/combat';
import { createState, input, load, snapshot, step } from '../src/core/game';
import { defaultHall, hallDrops, hallIds, rollHallLoot, rationSizes, unlockedFloors } from '../src/core/halls';
import { bossHpBar, campaignPresentation } from '../src/core/selectors';
import { applyOffline, decodeSave, encodeSave, offlineProjection } from '../src/core/save';

function account(highest = 20) {
  const s = createState(1);
  s.highestCleared = highest;
  s.progress = highest === 20 ? { kind: 'COMPLETE', stage: highest } : { kind: 'PUSHING', stage: highest + 1 };
  for (const hero of s.roster) { hero.level = 35; hero.evolve = 6; }
  beginEncounter(s);
  return s;
}
describe('Reliquary Halls', () => {
  it('gates both ladders and charges nothing to pin or resume the campaign', () => {
    const s = account(10), campaign = structuredClone(s.progress);
    expect(unlockedFloors(s, 'embers')).toBe(1);
    expect(unlockedFloors(s, 'hexes')).toBe(0);
    for (const [hall, floor] of [['hexes', 1], ['embers', 2], ['embers', 0]] as const) input(s, { type: 'pinHall', hall, floor });
    expect(s.progress).toEqual(campaign);
    input(s, { type: 'pinHall', hall: 'embers', floor: 1 });
    expect(s.progress).toMatchObject({ kind: 'HALL', stage: 9, activeFloor: 1 });
    expect(bossHpBar(s)?.name).toBe('Gorm Echo · Embers F1');
    expect(campaignPresentation(s.progress, false).management).toBe('Farming Embers F1');
    step(s, ticksForSeconds(40));
    expect(s.halls.best.embers).toHaveLength(1);
    expect(s.gold).toBe(300);
    expect(unlockedFloors(s, 'embers')).toBe(2);
    expect(s.highestCleared).toBe(10);
    expect(s.metrics.firstClearTicks).toEqual({});
    input(s, { type: 'unpinHall' });
    expect(s.progress).toEqual(campaign);
    expect(offlineProjection(s).earned).toBe(false);
  });
  it('returns to a lower farm on loss, keeps the pin through reload, and retries on demand', () => {
    const s = account();
    input(s, { type: 'pinHall', hall: 'hexes', floor: 1 });
    step(s, ticksForSeconds(40));
    input(s, { type: 'pinHall', hall: 'hexes', floor: 2 });
    for (const hero of s.party) hero.hp = 0;
    step(s);
    expect(s.progress).toMatchObject({ floor: 2, activeFloor: 1 });
    const copy = load(snapshot(s));
    step(copy, ticksForSeconds(90));
    expect(copy.progress).toMatchObject({ floor: 2, activeFloor: 1 });
    expect(copy.halls.best.hexes).toHaveLength(1);
    input(copy, { type: 'retry' });
    expect(copy.progress).toMatchObject({ stage: 12, activeFloor: 2 });
    input(copy, { type: 'unpinHall' });
    expect(load(snapshot(copy)).progress).toEqual({ kind: 'COMPLETE', stage: 20 });
  });
  it('farms the campaign after a floor-one wipe without advancing its suspended frontier', () => {
    const s = account(10);
    input(s, { type: 'pinHall', hall: 'embers', floor: 1 });
    for (const hero of s.party) hero.hp = 0;
    step(s);
    expect(s.progress).toMatchObject({ floor: 1, activeFloor: 0, stage: 10 });
    step(s, ticksForSeconds(90));
    expect(s.highestCleared).toBe(10);
    expect(s.halls.rng).toBeUndefined();
    expect(offlineProjection(s).stageId).toBe('1-10');
    input(s, { type: 'retry' });
    expect(s.progress).toMatchObject({ floor: 1, activeFloor: 1 });
  });
  it('earns every floor in order and settles the last floor identically after a mid-fight restore', () => {
    const s = account();
    for (const hall of hallIds) {
      for (let floor = 1; floor <= CONFIG.halls.gold.length; floor++) {
        input(s, { type: 'pinHall', hall, floor });
        expect(s.progress.stage).toBe(CONFIG.halls[hall].stageOffset + floor);
        const prior = s.gold;
        for (let i = 0; i < ticksForSeconds(41) && !s.halls.best[hall][floor - 1]; i++) step(s);
        expect(s.halls.best[hall][floor - 1]).toBeGreaterThanOrEqual(20);
        expect(s.gold - prior).toBe(CONFIG.halls.gold[floor - 1]);
      }
      expect(unlockedFloors(s, hall)).toBe(10);
    }
    step(s, 30);
    const copy = load(snapshot(s));
    step(copy, 800); step(s, 800);
    expect(snapshot(s)).toBe(snapshot(copy));
  });
  it('pins the deepest cleared floor on campaign completion, preferring Hexes on a tie', () => {
    const s = account();
    expect(defaultHall(s)).toEqual({ hall: 'hexes', floor: 1 });
    s.highestCleared = 19;
    s.progress = { kind: 'BOSS_FIGHT', stage: 20, failedPower: 0, bossLosses: 0 };
    s.halls.best.embers = [25, 26];
    beginEncounter(s);
    for (const enemy of s.enemies) enemy.hp = 0;
    step(s);
    expect(s.progress).toMatchObject({ kind: 'HALL', hall: 'embers', floor: 2, campaign: { kind: 'COMPLETE' } });
  });
  it('migrates old v2 balances and auto-pins a completed save only once', () => {
    for (const n of [10, 20]) {
      const save = encodeSave({ state: account(n), savedAtMs: 0, remainderMs: 0 });
      delete save.state.halls; delete save.state.materials; save.state.balance = '1.5.0';
      const s = decodeSave(save).state;
      expect(Object.values(s.materials.rations)).toEqual([0, 0, 0]);
      expect(s.materials.tomes).toBe(0);
      if (n === 20) {
        expect(s.progress).toMatchObject({ kind: 'HALL', hall: 'hexes', floor: 1 });
        input(s, { type: 'unpinHall' });
        expect(load(snapshot(s)).progress.kind).toBe('COMPLETE');
      } else expect(s.progress).toEqual({ kind: 'PUSHING', stage: 11 });
    }
  });
  it('uses a saved loot stream with bounded, exclusive material odds and farm-rate tickets', () => {
    expect([0, 4, 9].map(i => CONFIG.halls.gold[i])).toEqual([300, 800, 1400]);
    for (const hall of hallIds) for (let floor = 1; floor <= 10; floor++) {
      const odds = hallDrops(hall, floor), chances = [...odds.rations, odds.tomes];
      expect(chances.every(x => x >= 0)).toBe(true);
      expect(chances.reduce((sum, x) => sum + x, 0)).toBeLessThanOrEqual(1);
      if (floor < 8) expect(odds.rations[2] ?? 0).toBe(0);
    }
    const s = account(), rng = s.rng, samples = 50_000;
    let tickets = 0;
    for (let i = 0; i < samples; i++) {
      tickets += Number(rollHallLoot(s, 'embers', 8));
      tickets += Number(rollHallLoot(s, 'hexes', 8));
    }
    expect(tickets / (2 * samples)).toBeCloseTo(CONFIG.rewards.farmTicketChance, 3);
    for (const [index, size] of rationSizes.entries()) expect(s.materials.rations[size] / samples).toBeCloseTo(hallDrops('embers', 8).rations[index] ?? 0, 2);
    expect(s.materials.tomes / samples).toBeCloseTo(hallDrops('hexes', 8).tomes, 2);
    expect(s.rng).toBe(rng);
    const b = load(snapshot(s));
    expect(rollHallLoot(b, 'embers', 8)).toBe(rollHallLoot(s, 'embers', 8));
    expect(b.materials).toEqual(s.materials);
  });
  it('uses earned floor timing, the 8 h cap and continuous material credit across visits', () => {
    const s = account();
    input(s, { type: 'pinHall', hall: 'hexes', floor: 1 });
    expect(offlineProjection(s).earned).toBe(false);
    step(s, ticksForSeconds(40));
    const rate = offlineProjection(s);
    expect(rate.stageId).toBe('Hexes F1');
    expect(rate.clearSeconds).toBeGreaterThanOrEqual(20);
    expect(rate.clearSeconds).toBeLessThanOrEqual(40);
    const split = load(snapshot(s)), before = s.materials.tomes;
    const grant = applyOffline(s, 10 * 3_600_000);
    expect(grant.gold).toBe(Math.floor(rate.goldPerHour * 8));
    expect(s.materials.tomes - before).toBe(Math.floor(8 * 3600 / rate.clearSeconds * hallDrops('hexes', 1).tomes));
    for (let i = 0; i < 8; i++) applyOffline(split, 3_600_000);
    expect(split.materials).toEqual(s.materials);
    expect(split.halls.best.hexes).toHaveLength(1);
  });
});
