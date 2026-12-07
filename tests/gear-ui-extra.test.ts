import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { createState, input } from '../src/core/game';
import { autoEnhance, chest, enhance, quickEquip, unequipAll, upgradeCost } from '../src/core/economy';
import { itemId, type Gear } from '../src/core/model';
import { drawerItems } from '../src/management/equip-model';

function copyGear(state: ReturnType<typeof createState>, base: Gear, change: Partial<Gear> = {}): Gear {
  return { ...structuredClone(base), id: itemId(state.seed, state.nextGearId++), ...change };
}

/** Tests temporarily retune upgrade rules. The restore runs even when an assertion throws. */
function tuneUpgrade(change: { maxLevel?: number; successRate?: number[] }): () => void {
  const upgrade = CONFIG.gear.upgrade as { maxLevel: number; successRate: number[] };
  const previous = { maxLevel: upgrade.maxLevel, successRate: [...upgrade.successRate] };
  if (change.maxLevel !== undefined) upgrade.maxLevel = change.maxLevel;
  if (change.successRate) upgrade.successRate.splice(0, upgrade.successRate.length, ...change.successRate);
  return () => {
    upgrade.maxLevel = previous.maxLevel;
    upgrade.successRate.splice(0, upgrade.successRate.length, ...previous.successRate);
  };
}

describe('Hero gear UI gaps', () => {
  it('breaks equal Power ties by id and hides other slots', () => {
    const state = createState(31), hero = state.roster[0]!, base = state.inventory.find(item => item.slot === 'weapon')!;
    const lower = copyGear(state, base, { rarity: 'rare', level: 2 });
    const higher = copyGear(state, base, { rarity: 'rare', level: 2, stats: structuredClone(lower.stats) });
    const armor = state.inventory.find(item => item.slot === 'armor')!;
    const rows = drawerItems([higher, armor, lower], state.roster, hero, 'weapon');
    expect(rows.map(row => row.gear.id)).toEqual([lower.id, higher.id]);
    expect(rows.every(row => row.gear.slot === 'weapon')).toBe(true);
  });

  it('keeps a failed attempt from changing stats or later chest rolls, and counts only successes', () => {
    const first = createState(4), twin = createState(4);
    for (const state of [first, twin]) { state.gold = 100_000; state.inventory[0]!.level = 14; state.quests.step = 4; }
    const item = first.inventory[0]!, stats = structuredClone(item.stats), gold = first.gold;
    const failed = enhance(first, item.id)!;
    expect(failed.success).toBe(false);
    expect(item.level).toBe(14);
    expect(item.stats).toEqual(stats);
    expect(first.gold).toBe(gold - failed.cost);
    expect(first.quests.daily.upgrades).toBe(0);
    expect(first.quests.step).toBe(4);
    chest(first, 5); chest(twin, 5);
    expect(first.inventory.at(-1)).toEqual(twin.inventory.at(-1));
    expect(first.rng).toBe(twin.rng);
    const succeeded = enhance(first, item.id)!;
    expect(succeeded).toMatchObject({ success: true, from: 14, to: 15 });
    expect(item.level).toBeGreaterThanOrEqual(failed.to);
    expect(first.quests.daily.upgrades).toBe(1);
    // Gear enhance left the walkthrough in 1.17 (Level Up and Evolve replaced it); the daily still counts it.
    expect(first.quests.step).toBe(4);
  });

  it('stops auto enhance at max level, rejects targets outside the ladder, and refuses a maxed item', () => {
    const restore = tuneUpgrade({ maxLevel: 9 });
    try {
      const state = createState(1), item = state.inventory[0]!;
      item.level = 6; state.gold = 5_000_000;
      expect(autoEnhance(state, item.id, 12)).toMatchObject({ from: 6, to: 9, stop: 'max' });
      const gold = state.gold;
      expect(enhance(state, item.id)).toBeNull();
      expect(item.level).toBe(9);
      expect(state.gold).toBe(gold);
    } finally { restore(); }
    const capped = createState(4), maxed = capped.inventory[0]!;
    maxed.level = CONFIG.gear.upgrade.maxLevel; capped.gold = 50_000;
    expect(enhance(capped, maxed.id)).toBeNull();
    expect(capped.gold).toBe(50_000);
    expect(maxed.level).toBe(CONFIG.gear.upgrade.maxLevel);
    const fresh = createState(1), item = fresh.inventory[0]!;
    fresh.gold = 100_000;
    for (const target of [0, 7, 16]) expect(autoEnhance(fresh, item.id, target)).toBeNull();
    expect(item.level).toBe(0);
    expect(fresh.gold).toBe(100_000);
  });

  it('stops at the safety cap when every attempt fails', () => {
    const restore = tuneUpgrade({ successRate: Array.from({ length: CONFIG.gear.upgrade.successRate.length }, () => 0) });
    try {
      const state = createState(1), item = state.inventory[0]!;
      const cost = upgradeCost(item);
      state.gold = 2_000_000;
      const summary = autoEnhance(state, item.id, 3);
      expect(summary).toMatchObject({ from: 0, to: 0, attempts: 10000, successes: 0, failures: 10000, stop: 'safety' });
      expect(item.level).toBe(0);
      expect(state.gold).toBe(2_000_000 - cost * 10000);
    } finally { restore(); }
  });

  it('runs auto enhance, quick equip and unequip all through the reducer', () => {
    const state = createState(2), item = state.inventory[0]!, hero = state.roster.find(value => value.id === 'mw1')!;
    state.gold = 100_000;
    input(state, { type: 'autoEnhance', gearId: item.id, target: 4 as 3 });
    expect(item.level).toBe(0);
    expect(state.events.some(event => event.data.type === 'autoEnhance')).toBe(false);
    input(state, { type: 'autoEnhance', gearId: item.id, target: 3 });
    expect(item.level).toBe(3);
    expect(state.events.filter(event => event.data.type === 'autoEnhance')).toHaveLength(1);
    expect(state.events.find(event => event.data.type === 'autoEnhance')?.data).toMatchObject({ stop: 'target', from: 0, to: 3, gearId: item.id });
    const base = state.inventory.find(value => value.slot === 'weapon')!;
    const better = copyGear(state, base, { stats: { ...base.stats, atk: base.stats.atk + 80 } });
    state.inventory.push(better);
    input(state, { type: 'quickEquip', heroId: 'mw1' });
    expect(hero.equipment.weapon).toBe(better.id);
    expect(state.events.some(event => event.data.type === 'quickEquip' && event.data.changed > 0)).toBe(true);
    input(state, { type: 'unequipAll', heroId: 'mw1' });
    expect(hero.equipment).toEqual({ weapon: null, armor: null, charm: null });
    expect(state.events.some(event => event.data.type === 'unequipAll')).toBe(true);
  });

  it('breaks equal-power quick equip by id and never takes another hero’s item', () => {
    const state = createState(8), hero = state.roster.find(value => value.id === 'mw1')!, other = state.roster.find(value => value.id === 'priest')!;
    const base = state.inventory.find(item => item.slot === 'weapon')!;
    const lower = copyGear(state, base);
    const higher = copyGear(state, base, { stats: structuredClone(lower.stats) });
    const stolen = copyGear(state, base, { stats: { ...base.stats, atk: base.stats.atk + 500 } });
    state.inventory = state.inventory.filter(item => item.slot !== 'weapon');
    state.inventory.push(higher, lower, stolen);
    for (const owned of state.roster) owned.equipment.weapon = null;
    other.equipment.weapon = stolen.id;
    expect(quickEquip(state, hero.id)?.changed).toBeGreaterThan(0);
    expect(hero.equipment.weapon).toBe(lower.id);
    expect(other.equipment.weapon).toBe(stolen.id);
    const empty = state.roster.find(value => value.id === 'hu1')!;
    expect(unequipAll(state, empty.id)).toEqual({ changed: 0, blocked: 0 });
  });
});
