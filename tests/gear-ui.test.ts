import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/game';
import { autoEnhance, blankEquipment, enhance, quickEquip, salvageGold, unequipAll, upgradeCost, ENHANCE_SEED_XOR } from '../src/core/economy';
import { displayPower } from '../src/core/power';
import { decodeSave, encodeSave } from '../src/core/save';
import { itemId, type Gear } from '../src/core/model';
import { bulkSalvageCandidates, drawerItems, sortStashItems, sortUpgradeItems } from '../src/management/equip-model';
import { TABS, resolveManagementTab } from '../src/management/view';

function copyGear(state: ReturnType<typeof createState>, base: Gear, change: Partial<Gear> = {}): Gear {
  return { ...structuredClone(base), id: itemId(state.seed, state.nextGearId++), ...change };
}

describe('Heroes gear and enhancement', () => {
  it('sorts drawer items by rarity, level, projected Power and stable id', () => {
    const state = createState(31), hero = state.roster[0]!, base = state.inventory.find(item => item.slot === 'weapon')!;
    const rareLow = copyGear(state, base, { rarity: 'rare', level: 1 });
    const rareHigh = copyGear(state, base, { rarity: 'rare', level: 2 });
    const rarePower = copyGear(state, base, { rarity: 'rare', level: 2, stats: { ...base.stats, atk: 99 } });
    const epic = copyGear(state, base, { rarity: 'epic' });
    const rows = drawerItems([rareLow, base, rareHigh, epic, rarePower], state.roster, hero, 'weapon');
    expect(rows.map(row => row.gear.id)).toEqual([epic.id, rarePower.id, rareHigh.id, rareLow.id, base.id]);
  });

  it('uses a deterministic separate stream; a failed roll charges gold without downgrading', () => {
    const first = createState(4), second = createState(4);
    for (const state of [first, second]) { state.gold = 100_000; state.inventory[0]!.level = 14; }
    const a = first.inventory[0]!, b = second.inventory[0]!, rng = first.rng, cost = upgradeCost(a);
    expect(enhance(first, a.id)).toEqual({ success: false, cost, from: 14, to: 14 });
    expect(enhance(second, b.id)).toEqual({ success: false, cost, from: 14, to: 14 });
    expect(first.enhanceRng).toBe(second.enhanceRng);
    expect(first.enhanceRng).not.toBe((first.seed ^ ENHANCE_SEED_XOR) >>> 0);
    expect(first.rng).toBe(rng);
    expect(a.level).toBe(14); expect(a.spent).toBe(cost); expect(first.gold).toBe(100_000 - cost);
    expect(first.quests.daily.upgrades).toBe(0); // Guide and daily upgrades count successes only.
    expect(enhance(first, a.id)).toEqual({ success: true, cost, from: 14, to: 15 });
    expect(enhance(second, b.id)).toEqual({ success: true, cost, from: 14, to: 15 });
    expect(first.enhanceRng).toBe(second.enhanceRng);
    expect(first.rng).toBe(rng);
  });

  it('stops auto enhance at target or the next unaffordable attempt, and rejects invalid targets', () => {
    const state = createState(1), item = state.inventory[0]!;
    state.gold = 100_000;
    const reached = autoEnhance(state, item.id, 3)!;
    expect(reached).toMatchObject({ from: 0, to: 3, attempts: 3, successes: 3, failures: 0, stop: 'target' });
    expect(state.eventCounts.upgrade).toBe(3);
    item.level = 14; state.gold = upgradeCost(item);
    const short = autoEnhance(state, item.id, 15)!;
    expect(short.stop).toBe(short.to === 15 ? 'target' : 'gold');
    expect(short.attempts).toBe(1); expect(state.gold).toBe(0);
    item.level = 15;
    expect(autoEnhance(state, item.id, 15)).toBeNull();
    item.level = 0;
    expect(autoEnhance(state, item.id, 4)).toBeNull();
    expect(autoEnhance(state, item.id, 3)).toMatchObject({ attempts: 0, successes: 0, failures: 0, stop: 'gold' });
  });

  it('quick equip maximizes displayed Power including SPD and crit, and leaves other heroes equipped', () => {
    const state = createState(12), hero = state.roster.find(value => value.id === 'mw1')!, other = state.roster.find(value => value.id === 'priest')!;
    const base = state.inventory.find(item => item.slot === 'charm')!;
    const speed = copyGear(state, base, { stats: { ...base.stats, atkPct: 0, speedPct: 0.4 } });
    const crit = copyGear(state, base, { stats: { ...base.stats, atkPct: 0, critChance: 0.5 } });
    const worn = copyGear(state, base, { stats: { ...base.stats, atkPct: 5 } });
    state.inventory.push(speed, crit, worn); other.equipment.charm = worn.id;
    const candidates = [speed, crit];
    const wanted = candidates.sort((a, b) => displayPower(state, { ...hero, equipment: { ...hero.equipment, charm: b.id } }) - displayPower(state, { ...hero, equipment: { ...hero.equipment, charm: a.id } }))[0]!;
    const before = displayPower(state, hero);
    const result = quickEquip(state, hero.id)!;
    expect(hero.equipment.charm).toBe(wanted.id);
    expect(other.equipment.charm).toBe(worn.id);
    expect(result.powerDelta).toBe(displayPower(state, hero) - before);
  });

  it('unequips all while the shared inventory remains at its cap', () => {
    const state = createState(7), hero = state.roster.find(value => value.id === 'mw1')!;
    while (state.inventory.length < 50) state.inventory.push(copyGear(state, state.inventory[0]!));
    const count = Object.values(hero.equipment).filter(Boolean).length;
    expect(unequipAll(state, hero.id)).toEqual({ changed: count, blocked: 0 });
    expect(Object.values(hero.equipment)).toEqual([null, null, null]);
    expect(state.inventory).toHaveLength(50);
  });

  it('loads +10 saves without changing levels, stats or spent, and redirects legacy Gear navigation', () => {
    const state = createState(9), item = state.inventory[0]!;
    item.level = 10; item.spent = 12345;
    const before = displayPower(state, state.roster.find(hero => hero.equipment[item.slot] === item.id)!);
    const old = encodeSave({ state, savedAtMs: 1000, remainderMs: 0 });
    old.state.balance = '1.14.1'; delete old.state.enhanceRng;
    const loaded = decodeSave(old).state;
    expect(loaded.inventory[0]).toMatchObject({ level: 10, spent: 12345, stats: item.stats });
    expect(loaded.enhanceRng).toBe((state.seed ^ ENHANCE_SEED_XOR) >>> 0);
    expect(displayPower(loaded, loaded.roster.find(hero => hero.equipment[item.slot] === item.id)!)).toBe(before);
    expect(TABS).not.toContain('gear');
    expect(resolveManagementTab('gear')).toBe('heroes');
  });

  it('sorts stash items deterministically by score, rarity, level, and newest', () => {
    const state = createState(41), base = state.inventory.find(item => item.slot === 'weapon')!;
    const commonHighAtk = copyGear(state, base, { rarity: 'common', level: 1, acquiredAt: { tick: 100, source: 'drop' }, stats: { ...base.stats, atk: 50 } });
    const rareLv3 = copyGear(state, base, { rarity: 'rare', level: 3, acquiredAt: { tick: 50, source: 'drop' }, stats: { ...base.stats, atk: 12 } });
    const epicLv0 = copyGear(state, base, { rarity: 'epic', level: 0, acquiredAt: { tick: 200, source: 'drop' }, stats: { ...base.stats, atk: 20 } });
    const epicLv0Tie = copyGear(state, base, { rarity: 'epic', level: 0, acquiredAt: { tick: 200, source: 'drop' }, stats: { ...base.stats, atk: 20 } });
    const items = [commonHighAtk, rareLv3, epicLv0Tie, epicLv0];

    expect(sortStashItems(items, 'score').map(i => i.id)).toEqual([commonHighAtk.id, epicLv0.id, epicLv0Tie.id, rareLv3.id]);
    expect(sortStashItems(items, 'rarity').map(i => i.id)).toEqual([epicLv0.id, epicLv0Tie.id, rareLv3.id, commonHighAtk.id]);
    expect(sortStashItems(items, 'level').map(i => i.id)).toEqual([rareLv3.id, commonHighAtk.id, epicLv0.id, epicLv0Tie.id]);
    expect(sortStashItems(items, 'newest').map(i => i.id)).toEqual([epicLv0Tie.id, epicLv0.id, commonHighAtk.id, rareLv3.id]);
  });

  it('computes bulk salvage candidates across presets and +0-only guard while protecting equipped, locked, and legendary gear', () => {
    const state = createState(42), base = state.inventory.find(item => item.slot === 'weapon')!;
    const c0 = copyGear(state, base, { rarity: 'common', level: 0 });
    const c1 = copyGear(state, base, { rarity: 'common', level: 1, spent: 50 });
    const r0 = copyGear(state, base, { rarity: 'rare', level: 0 });
    const e0 = copyGear(state, base, { rarity: 'epic', level: 0 });
    const l0 = copyGear(state, base, { rarity: 'legendary', level: 0 });
    const locked = copyGear(state, base, { rarity: 'common', level: 0, locked: true });
    const equipped = copyGear(state, base, { rarity: 'common', level: 0 });
    state.roster[0]!.equipment.weapon = equipped.id;
    const inv = [c0, c1, r0, e0, l0, locked, equipped];

    const commonLv0 = bulkSalvageCandidates(inv, state.roster, 'common', true);
    expect(commonLv0.items.map(i => i.id)).toEqual([c0.id]);
    expect(commonLv0.byRarity).toEqual({ common: 1, rare: 0, epic: 0 });
    expect(commonLv0.totalGold).toBe(salvageGold(c0));

    const commonAll = bulkSalvageCandidates(inv, state.roster, 'common', false);
    expect(commonAll.items.map(i => i.id)).toEqual([c0.id, c1.id]);
    expect(commonAll.byRarity).toEqual({ common: 2, rare: 0, epic: 0 });
    expect(commonAll.totalGold).toBe(salvageGold(c0) + salvageGold(c1));

    const rareLv0 = bulkSalvageCandidates(inv, state.roster, 'rare', true);
    expect(rareLv0.items.map(i => i.id)).toEqual([c0.id, r0.id]);
    expect(rareLv0.byRarity).toEqual({ common: 1, rare: 1, epic: 0 });
    expect(rareLv0.totalGold).toBe(salvageGold(c0) + salvageGold(r0));

    const epicAll = bulkSalvageCandidates(inv, state.roster, 'epic', false);
    expect(epicAll.items.map(i => i.id)).toEqual([c0.id, c1.id, r0.id, e0.id]);
    expect(epicAll.byRarity).toEqual({ common: 2, rare: 1, epic: 1 });
    expect(epicAll.totalGold).toBe(salvageGold(c0) + salvageGold(c1) + salvageGold(r0) + salvageGold(e0));
  });

  it('sorts upgrade items by partyCost, lowestLevel, and highestRarity with F1/F2/F3 priority, affordability, and maxed demotion', () => {
    const state = createState(43), base = state.inventory.find(item => item.slot === 'weapon')!;
    const [f1, f2, f3] = state.partyIds.map(id => state.roster.find(h => h.id === id)!);
    const benchHero = { id: 'wiz', level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment() };
    state.roster.push(benchHero);
    for (const hero of state.roster) hero.equipment = blankEquipment();

    const f1Expensive = copyGear(state, base, { rarity: 'epic', level: 4, dropStage: 5 });
    const f2Cheap = copyGear(state, base, { rarity: 'common', level: 0, dropStage: 1 });
    const f3Mid = copyGear(state, base, { rarity: 'rare', level: 1, dropStage: 1 });
    const f1Maxed = copyGear(state, base, { rarity: 'legendary', level: 15, dropStage: 1, slot: 'armor' });
    const benchCheap = copyGear(state, base, { rarity: 'common', level: 0, dropStage: 1 });

    f1!.equipment.weapon = f1Expensive.id;
    f1!.equipment.armor = f1Maxed.id;
    f2!.equipment.weapon = f2Cheap.id;
    f3!.equipment.weapon = f3Mid.id;
    benchHero.equipment.weapon = benchCheap.id;

    const inv = [f1Expensive, f1Maxed, f2Cheap, f3Mid, benchCheap];
    const gold = upgradeCost(f3Mid); // affords f2Cheap, f3Mid, benchCheap; cannot afford f1Expensive

    const partyCost = sortUpgradeItems(inv, state.roster, state.partyIds, gold, 'partyCost');
    expect(partyCost.map(e => ({ id: e.gear.id, slot: e.partySlot, affordable: e.affordable, maxed: e.maxed }))).toEqual([
      { id: f2Cheap.id, slot: 1, affordable: true, maxed: false },
      { id: f3Mid.id, slot: 2, affordable: true, maxed: false },
      { id: f1Expensive.id, slot: 0, affordable: false, maxed: false },
      { id: benchCheap.id, slot: null, affordable: true, maxed: false },
      { id: f1Maxed.id, slot: 0, affordable: false, maxed: true },
    ]);

    const lowestLevel = sortUpgradeItems(inv, state.roster, state.partyIds, gold, 'lowestLevel');
    expect(lowestLevel.map(e => e.gear.id)).toEqual([f2Cheap.id, benchCheap.id, f3Mid.id, f1Expensive.id, f1Maxed.id]);

    const highestRarity = sortUpgradeItems(inv, state.roster, state.partyIds, gold, 'highestRarity');
    expect(highestRarity.map(e => e.gear.id)).toEqual([f1Expensive.id, f3Mid.id, f2Cheap.id, benchCheap.id, f1Maxed.id]);
  });
});
