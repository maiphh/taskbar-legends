// design.md Â§19.6: item lock and protected salvage.
import { afterEach, describe, expect, it } from 'vitest';
import { CONFIG, SALVAGE_DEFAULTS, SALVAGE_DESIGN, setSalvageRules, setV14Rules } from '../src/config';
import { addGear, autoEquip, blankEquipment, chooseChest, gearScore, lockedCount, salvageGold, salvageManyGear, setLocked } from '../src/core/economy';
import { createState, load, snapshot, step } from '../src/core/game';
import { gearTemplateId, itemId } from '../src/core/model';
import type { GameState, Gear } from '../src/core/model';
import { runReference } from '../src/core/policy';
import { applyOffline } from '../src/core/save';
import { salvageToast } from '../src/salvage-copy';

afterEach(() => { setV14Rules([]); setSalvageRules('default'); });

const emptyState = (seed = 1): GameState => createState(seed, { starterGear: false });

function testItem(state: GameState, atk: number, extras: Partial<Gear> = {}): Gear {
  return {
    id: itemId(state.seed, state.nextGearId++), tradeable: false,
    acquiredAt: { tick: state.tick, source: 'drop' }, slot: 'weapon', rarity: 'common', dropStage: 1,
    level: 0, spent: 0, stats: { hp: 0, atk, def: 0, hpPct: 0, atkPct: 0, speedPct: 0 }, ...extras,
    templateId: gearTemplateId((extras.slot ?? 'weapon'), (extras.rarity ?? 'common')),
  };
}
function grantRoster(state: GameState): void {
  for (const hero of CONFIG.heroes) {
    if (!state.roster.some(owned => owned.id === hero.id)) state.roster.push({ id: hero.id, level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment() });
  }
}
function fillBag(state: GameState, count = CONFIG.gear.inventoryCap): Gear[] {
  const items: Gear[] = [];
  for (let atk = 1; atk <= count; atk += 1) { const item = testItem(state, atk); addGear(state, item); items.push(item); }
  return items;
}
/** 18 weapon + 16 armor + 16 charm, each assigned to a roster hero so all 50 are equipped (and thus protected). */
function fillProtectedBag(state: GameState): void {
  grantRoster(state);
  const slots: Gear['slot'][] = [...Array(18).fill('weapon'), ...Array(16).fill('armor'), ...Array(16).fill('charm')];
  slots.forEach((slot, index) => addGear(state, testItem(state, index + 1, { slot })));
  for (const item of state.inventory) {
    const hero = state.roster.find(owned => owned.equipment[item.slot] === null);
    if (!hero) throw new Error('No free equipment slot');
    hero.equipment[item.slot] = item.id;
  }
}

describe('gear.salvage keys', () => {
  it('defaults to false/false/0 when the block is not applied, and the file carries true/true/30', () => {
    expect(CONFIG.gear.salvage).toEqual(SALVAGE_DEFAULTS);
    expect(SALVAGE_DESIGN).toEqual({ protectEquipped: true, protectLocked: true, lockMax: 30 });
    expect(setSalvageRules('design')).toEqual({ protectEquipped: true, protectLocked: true, lockMax: 30 });
  });
});

describe('Â§19.6 overflow protection', () => {
  it('1. a bag at 50 whose lowest-score item is equipped: adding an item salvages the lowest unequipped item', () => {
    setSalvageRules('design');
    const state = emptyState(1), items = fillBag(state);
    const lowest = items[0]!, next = items[1]!;
    expect(gearScore(lowest)).toBeLessThan(gearScore(next));
    const hero = state.roster[0]!; hero.equipment.weapon = lowest.id;
    const incoming = testItem(state, 999);
    addGear(state, incoming);
    expect(state.inventory).toHaveLength(50);
    expect(state.inventory.some(item => item.id === lowest.id)).toBe(true);
    expect(hero.equipment.weapon).toBe(lowest.id);
    expect(state.inventory.some(item => item.id === next.id)).toBe(false);
    expect(state.inventory.some(item => item.id === incoming.id)).toBe(true);
    expect(state.events.some(event => event.data.type === 'salvage' && event.data.reason === 'overflow' && event.data.gearId === next.id)).toBe(true);
  });

  it('2. the same with a locked item as the lowest-score piece', () => {
    setSalvageRules('design');
    const state = emptyState(1), items = fillBag(state);
    const lowest = items[0]!, next = items[1]!;
    setLocked(state, lowest.id, true);
    expect(lowest.locked).toBe(true);
    addGear(state, testItem(state, 999));
    expect(state.inventory.some(item => item.id === lowest.id && item.locked)).toBe(true);
    expect(state.inventory.some(item => item.id === next.id)).toBe(false);
  });

  it('3. all 50 protected: the incoming item is salvaged, bag and equipment are unchanged', () => {
    setSalvageRules('design');
    const state = emptyState(1);
    fillProtectedBag(state);
    expect(state.inventory).toHaveLength(50);
    expect(state.inventory.every(item => state.roster.some(hero => Object.values(hero.equipment).includes(item.id)))).toBe(true);
    const ids = state.inventory.map(item => item.id), equipment = state.roster.map(hero => ({ id: hero.id, equipment: { ...hero.equipment } })), gold = state.gold;
    const incoming = testItem(state, 999, { rarity: 'epic', slot: 'armor' });
    addGear(state, incoming);
    expect(state.inventory).toHaveLength(50);
    expect(state.inventory.map(item => item.id)).toEqual(ids);
    expect(state.roster.map(hero => ({ id: hero.id, equipment: { ...hero.equipment } }))).toEqual(equipment);
    const salvage = [...state.events].reverse().find(event => event.data.type === 'salvage')?.data;
    expect(salvage).toMatchObject({ type: 'salvage', gearId: incoming.id, reason: 'incoming', rarity: 'epic', slot: 'armor' });
    expect(state.gold).toBeGreaterThan(gold);
  });

  it('4. a pick-1-of-2 keep into an all-protected bag emits reason incoming; the other option still pays salvageBase Ã— rarityMult', () => {
    setSalvageRules('design'); setV14Rules(['chestChoice']);
    const state = emptyState(1);
    fillProtectedBag(state);
    const kept = testItem(state, 50, { rarity: 'epic', slot: 'armor' }), other = testItem(state, 10, { rarity: 'rare', slot: 'charm' });
    state.pendingChoice = [[kept, other]];
    const gold = state.gold, bag = state.inventory.map(item => item.id);
    chooseChest(state, 0);
    expect(state.inventory.map(item => item.id)).toEqual(bag);
    const salvage = state.events.filter(event => event.data.type === 'salvage').at(-1)?.data;
    expect(salvage).toMatchObject({ type: 'salvage', gearId: kept.id, reason: 'incoming' });
    const incomingGold = salvage && salvage.type === 'salvage' ? salvage.gold : 0;
    expect(state.gold - gold).toBe(incomingGold + Math.round(CONFIG.runtime.salvageBase * CONFIG.gear.rarityMult.rare));
  });

  it('5. lockMax: the 31st lock is refused, and unlocking one allows another', () => {
    setSalvageRules('design');
    const state = emptyState(1), items = fillBag(state);
    for (const item of items.slice(0, 30)) setLocked(state, item.id, true);
    expect(lockedCount(state)).toBe(30);
    setLocked(state, items[30]!.id, true);
    expect(items[30]!.locked).toBeUndefined();
    expect(lockedCount(state)).toBe(30);
    setLocked(state, items[0]!.id, false);
    expect(items[0]!.locked).toBeUndefined();
    setLocked(state, items[30]!.id, true);
    expect(items[30]!.locked).toBe(true);
    expect(lockedCount(state)).toBe(30);
  });

  it('6. save round-trip with locked; a 1.4.1 save without locked loads and its snapshot is unchanged', () => {
    setSalvageRules('design');
    const state = emptyState(4); fillBag(state, 3);
    setLocked(state, state.inventory[0]!.id, true);
    const loaded = load(JSON.parse(snapshot(state)));
    expect(loaded.inventory[0]?.locked).toBe(true);
    expect(loaded.inventory[1]?.locked).toBeUndefined();
    const plain = emptyState(5);
    const raw = JSON.parse(snapshot(plain));
    expect(raw.inventory.every((item: { locked?: unknown }) => !('locked' in item))).toBe(true);
    const from141 = load({ ...raw, balance: '1.4.1' });
    expect(snapshot(from141)).toBe(snapshot(load(raw)));
    expect(JSON.parse(snapshot(from141)).inventory.every((item: { locked?: unknown }) => !('locked' in item))).toBe(true);
  });

  it('7. rules-off current simulations and offline rewards repeat for the same seed', { tags: ['slow'], timeout: 600_000 }, () => {
    setV14Rules([]); setSalvageRules('default');
    const a = runReference(3, 1), b = runReference(3, 1);
    applyOffline(a.state, 9 * 3600 * 1000); applyOffline(b.state, 9 * 3600 * 1000);
    expect(snapshot(a.state)).toBe(snapshot(b.state));
    expect(a.state.combatRules).toBe('party-v2');
  });
  it('8. 8 h offline into a full bag (28 Expedition Chests) never removes an equipped item', () => {
    setSalvageRules('design'); setV14Rules(['expeditionChests']);
    const state = emptyState(9); step(state, 4000);
    while (state.inventory.length < CONFIG.gear.inventoryCap) addGear(state, testItem(state, 20 + state.inventory.length));
    autoEquip(state);
    const equipped = new Set(state.roster.flatMap(hero => Object.values(hero.equipment)).filter((id): id is NonNullable<typeof id> => id !== null));
    expect(equipped.size).toBeGreaterThan(0);
    const result = applyOffline(state, 8 * 3_600_000);
    expect(result.expeditionChests).toBe(28);
    for (const id of equipped) {
      expect(state.inventory.some(item => item.id === id)).toBe(true);
      expect(state.roster.some(hero => Object.values(hero.equipment).includes(id))).toBe(true);
    }
    expect(state.metrics.salvageEquippedRemoved ?? 0).toBe(0);
  });
});

describe('salvage toast copy (Â§19.4)', () => {
  it('uses the long form, then the mid fallback, then the short gold-only fallback', () => {
    expect(salvageToast({ rarity: 'rare', slot: 'charm', gold: 450, reason: 'overflow' })).toBe('Bag full: salvaged Rare Charm +450 G');
    expect(salvageToast({ rarity: 'legendary', slot: 'weapon', gold: 12_300, reason: 'overflow' })).toBe('Salvaged Legendary Weapon +12.3K G');
    expect(salvageToast({ rarity: 'epic', slot: 'armor', gold: 10, reason: 'incoming' })).toBe('Bag full: new Epic Armor salvaged');
  });
});

describe('Â§19 sim: protection on never removes equipped gear', () => {
  it('a 3-day reference run with the block on records zero equipped removals', { tags: ['slow'], timeout: 600_000 }, () => {
    setV14Rules(['chestChoice', 'farmChest', 'recruitPity', 'gearFortune', 'expeditionChests', 'offlineTickets']);
    setSalvageRules('design');
    const run = runReference(1, 3);
    expect(run.state.metrics.salvageEquippedRemoved ?? 0).toBe(0);
  });
});

describe('salvageManyGear helper', () => {
  it('accounts exact gold, increments economyRevision once, protects equipped/locked/+1, deduplicates IDs, and emits zero salvage overflow events', () => {
    const state = emptyState(21);
    const common = testItem(state, 10, { rarity: 'common' });
    const rare = testItem(state, 20, { rarity: 'rare', slot: 'armor' });
    const plusOne = testItem(state, 15, { rarity: 'common', level: 1, spent: 80 });
    const locked = testItem(state, 12, { rarity: 'rare', locked: true });
    const equipped = testItem(state, 30, { rarity: 'epic' });
    const untouched = testItem(state, 5, { rarity: 'common' });
    state.inventory.push(common, rare, plusOne, locked, equipped, untouched);
    state.roster[0]!.equipment.weapon = equipped.id;

    const goldBefore = state.gold;
    const earnedBefore = state.stats.goldEarned;
    const econRevBefore = state.economyRevision;
    const salvageEventsBefore = state.events.filter(event => event.data.type === 'salvage').length;

    const result = salvageManyGear(
      state,
      [common.id, common.id, rare.id, plusOne.id, locked.id, equipped.id, itemId(state.seed, 9999)],
      { levelZeroOnly: true },
    );

    const expectedGold = salvageGold(common) + salvageGold(rare);
    expect(result).toEqual({ count: 2, gold: expectedGold, removedIds: [common.id, rare.id] });
    expect(state.gold).toBe(goldBefore + expectedGold);
    expect(state.stats.goldEarned).toBe(earnedBefore + expectedGold);
    expect(state.economyRevision).toBe(econRevBefore + 1);
    expect(state.inventory.map(item => item.id)).toEqual([plusOne.id, locked.id, equipped.id, untouched.id]);
    expect(state.events.filter(event => event.data.type === 'salvage')).toHaveLength(salvageEventsBefore);
    expect(state.events.at(-1)?.data).toMatchObject({ type: 'gold', amount: expectedGold, reason: 'salvage' });

    // Without levelZeroOnly, the +1 item is eligible while locked and equipped stay protected.
    const second = salvageManyGear(state, [plusOne.id, locked.id, equipped.id], { levelZeroOnly: false });
    expect(second).toEqual({ count: 1, gold: salvageGold(plusOne), removedIds: [plusOne.id] });
    expect(state.inventory.map(item => item.id)).toEqual([locked.id, equipped.id, untouched.id]);

    // When nothing is eligible, nothing mutates.
    const revAfterSecond = state.economyRevision;
    expect(salvageManyGear(state, [locked.id, equipped.id])).toEqual({ count: 0, gold: 0, removedIds: [] });
    expect(state.economyRevision).toBe(revAfterSecond);
  });
});
