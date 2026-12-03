import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/game';
import { autoEnhance, enhance, quickEquip, unequipAll, upgradeCost, ENHANCE_SEED_XOR } from '../src/core/economy';
import { displayPower } from '../src/core/power';
import { decodeSave, encodeSave } from '../src/core/save';
import { itemId, type Gear } from '../src/core/model';
import { drawerItems } from '../src/management/equip-model';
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
});
