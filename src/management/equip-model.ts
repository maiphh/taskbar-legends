import { CONFIG } from '../config';
import { gearScore, salvageGold, upgradeCost } from '../core/economy';
import { compareItemIds } from '../core/model';
import type { Gear, OwnedHero } from '../core/model';
import { displayPower } from '../core/power';

export type EquipSlot = Gear['slot'];
export interface EquipListEntry { gear: Gear; wornBy: OwnedHero | undefined }
export type StashSort = 'score' | 'rarity' | 'level' | 'newest';
export type BulkSalvagePreset = 'common' | 'rare' | 'epic';
export interface BulkSalvagePreview {
  items: Gear[];
  totalGold: number;
  byRarity: Record<BulkSalvagePreset, number>;
}
export type UpgradesSort = 'partyCost' | 'lowestLevel' | 'highestRarity';
export interface UpgradeListEntry {
  gear: Gear;
  owner: OwnedHero;
  partySlot: 0 | 1 | 2 | null;
  cost: number;
  maxed: boolean;
  affordable: boolean;
}
const tier: Record<Gear['rarity'], number> = { common: 0, rare: 1, epic: 2, legendary: 3 };

/** Item drawer order: tier, level, projected Power for this hero, then stable id. */
export function drawerItems(inventory: readonly Gear[], roster: readonly OwnedHero[], hero: OwnedHero, slot: EquipSlot): EquipListEntry[] {
  const power = (item: Gear) => displayPower({ inventory: [...inventory] }, { ...hero, equipment: { ...hero.equipment, [slot]: item.id } });
  return inventory.filter(item => item.slot === slot).slice()
    .sort((a, b) => tier[b.rarity] - tier[a.rarity] || b.level - a.level || power(b) - power(a) || a.id.localeCompare(b.id))
    .map(gear => ({ gear, wornBy: roster.find(value => value.equipment[slot] === gear.id) }));
}

/** Slot scoped inventory, ranked by the game's economy score with stable ID tie breaking. */
export function equipList(inventory: readonly Gear[], roster: readonly OwnedHero[], slot: EquipSlot): EquipListEntry[] {
  return inventory.filter(item => item.slot === slot).slice().sort((a,b) => gearScore(b)-gearScore(a) || a.id.localeCompare(b.id))
    .map(gear => ({ gear, wornBy: roster.find(hero => Object.values(hero.equipment).includes(gear.id)) }));
}

/** Best item per slot; callers apply these with the existing equip action, in slot order. */
export function autoEquipBest(hero: OwnedHero, inventory: readonly Gear[]): Gear[] {
  return (['weapon','armor','charm'] as const).map(slot => inventory.filter(item => item.slot === slot)
    .slice().sort((a,b) => gearScore(b)-gearScore(a) || a.id.localeCompare(b.id))[0])
    .filter((item): item is Gear => item !== undefined && hero.equipment[item.slot] !== item.id);
}

/** Deterministic Stash sorting with stable item-ID tie-breaking. */
export function sortStashItems(items: readonly Gear[], sort: StashSort): Gear[] {
  return items.slice().sort((a, b) => {
    switch (sort) {
      case 'rarity':
        return tier[b.rarity] - tier[a.rarity] || b.level - a.level || gearScore(b) - gearScore(a) || compareItemIds(a.id, b.id);
      case 'level':
        return b.level - a.level || tier[b.rarity] - tier[a.rarity] || gearScore(b) - gearScore(a) || compareItemIds(a.id, b.id);
      case 'newest':
        return b.acquiredAt.tick - a.acquiredAt.tick || compareItemIds(b.id, a.id);
      case 'score':
      default:
        return gearScore(b) - gearScore(a) || tier[b.rarity] - tier[a.rarity] || b.level - a.level || compareItemIds(a.id, b.id);
    }
  });
}

/** Eligible bulk-salvage preview for unequipped, unlocked gear up to the preset rarity. */
export function bulkSalvageCandidates(
  inventory: readonly Gear[],
  roster: readonly OwnedHero[],
  preset: BulkSalvagePreset,
  levelZeroOnly: boolean,
): BulkSalvagePreview {
  const maxTier = tier[preset];
  const equippedIds = new Set(
    roster.flatMap(hero => Object.values(hero.equipment).filter((id): id is Gear['id'] => id !== null)),
  );
  const items: Gear[] = [];
  const byRarity: Record<BulkSalvagePreset, number> = { common: 0, rare: 0, epic: 0 };
  let totalGold = 0;
  for (const item of inventory) {
    if (equippedIds.has(item.id) || item.locked === true) continue;
    if (tier[item.rarity] > maxTier) continue;
    if (levelZeroOnly && item.level > 0) continue;
    items.push(item);
    totalGold += salvageGold(item);
    if (item.rarity === 'common' || item.rarity === 'rare' || item.rarity === 'epic') {
      byRarity[item.rarity] += 1;
    }
  }
  return { items, totalGold, byRarity };
}

/** Sorted equipped gear list for Heroes → Enhance list. */
export function sortUpgradeItems(
  inventory: readonly Gear[],
  roster: readonly OwnedHero[],
  partyIds: readonly string[],
  gold: number,
  sort: UpgradesSort,
): UpgradeListEntry[] {
  const ownerByGearId = new Map<Gear['id'], OwnedHero>();
  for (const hero of roster) {
    for (const gearId of Object.values(hero.equipment)) {
      if (gearId) ownerByGearId.set(gearId, hero);
    }
  }
  const entries: UpgradeListEntry[] = [];
  for (const gear of inventory) {
    const owner = ownerByGearId.get(gear.id);
    if (!owner) continue;
    const slotIndex = partyIds.indexOf(owner.id);
    const partySlot: 0 | 1 | 2 | null = slotIndex === 0 || slotIndex === 1 || slotIndex === 2 ? slotIndex : null;
    const maxed = gear.level >= CONFIG.gear.upgrade.maxLevel;
    const cost = upgradeCost(gear);
    const affordable = !maxed && gold >= cost;
    entries.push({ gear, owner, partySlot, cost, maxed, affordable });
  }
  return entries.sort((a, b) => {
    const maxOrder = Number(a.maxed) - Number(b.maxed);
    if (maxOrder) return maxOrder;
    const partyOrder = Number(a.partySlot === null) - Number(b.partySlot === null);
    const slotOrder = (a.partySlot ?? 99) - (b.partySlot ?? 99);
    switch (sort) {
      case 'lowestLevel':
        return a.gear.level - b.gear.level
          || partyOrder
          || a.cost - b.cost
          || slotOrder
          || tier[b.gear.rarity] - tier[a.gear.rarity]
          || compareItemIds(a.gear.id, b.gear.id);
      case 'highestRarity':
        return tier[b.gear.rarity] - tier[a.gear.rarity]
          || partyOrder
          || a.cost - b.cost
          || slotOrder
          || a.gear.level - b.gear.level
          || compareItemIds(a.gear.id, b.gear.id);
      case 'partyCost':
      default:
        return partyOrder
          || Number(!a.affordable) - Number(!b.affordable)
          || a.cost - b.cost
          || slotOrder
          || tier[b.gear.rarity] - tier[a.gear.rarity]
          || compareItemIds(a.gear.id, b.gear.id);
    }
  });
}
