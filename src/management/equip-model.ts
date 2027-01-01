import { CONFIG } from '../config';
import { gearScore, salvageGold, upgradeCost } from '../core/economy';
import type { GameState, Gear, OwnedHero } from '../core/model';
import { displayPower } from '../core/power';

export type EquipSlot = Gear['slot'];
export interface EquipListEntry { gear: Gear; wornBy: OwnedHero | undefined }
export interface PartyGearFit { heroId: string; powerDelta: number; emptySlot: boolean; isUpgrade: boolean }
export interface ChestChoiceOption { gear: Gear; fit: PartyGearFit | null; salvageOtherGold: number; recommended: boolean }
export type PartyFitState = Pick<GameState, 'inventory' | 'roster' | 'partyIds'> & Partial<Pick<GameState, 'runes'>>;
export interface NavPipState {
  pendingChoice?: readonly unknown[];
  gold: number;
  tickets: number;
  eliteTickets: number;
  inventory: readonly Gear[];
  roster: readonly OwnedHero[];
  quests?: { rows?: readonly { status: string }[] } | GameState['quests'];
  recruit?: { cost: number };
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

/** Best active party hero fit for a candidate item (including pending chest items not yet in inventory). */
export function bestPartyFitForGear(state: PartyFitState, gear: Gear): PartyGearFit | null {
  const baseInventory = state.inventory;
  const projectedInventory = baseInventory.some(item => item.id === gear.id) ? baseInventory : [...baseInventory, gear];
  const baseState = { inventory: baseInventory, runes: state.runes };
  const projectedState = { inventory: projectedInventory, runes: state.runes };
  let best: PartyGearFit | null = null;
  for (const heroId of state.partyIds) {
    const hero = state.roster.find(entry => entry.id === heroId);
    if (!hero) continue;
    const emptySlot = hero.equipment[gear.slot] === null;
    const before = displayPower(baseState, hero);
    const after = displayPower(projectedState, { ...hero, equipment: { ...hero.equipment, [gear.slot]: gear.id } });
    const powerDelta = after - before;
    const isUpgrade = powerDelta > 0 || (emptySlot && powerDelta >= 0);
    const candidate: PartyGearFit = { heroId, powerDelta, emptySlot, isUpgrade };
    if (!best || candidate.powerDelta > best.powerDelta || (candidate.powerDelta === best.powerDelta && candidate.isUpgrade && !best.isUpgrade)) {
      best = candidate;
    }
  }
  return best;
}

/** Comparison metadata for a Pick-1-of-2 chest pair: party fit, unchosen salvage gold, and at most one recommended option. */
export function chestChoiceSummary(state: PartyFitState, pair: readonly [Gear, Gear]): [ChestChoiceOption, ChestChoiceOption] {
  const [first, second] = pair;
  const fit0 = bestPartyFitForGear(state, first);
  const fit1 = bestPartyFitForGear(state, second);
  const gain0 = fit0?.isUpgrade ? Math.max(0, fit0.powerDelta) : 0;
  const gain1 = fit1?.isUpgrade ? Math.max(0, fit1.powerDelta) : 0;
  let rec0 = false;
  let rec1 = false;
  if (gain0 !== gain1) {
    rec0 = gain0 > gain1;
    rec1 = gain1 > gain0;
  } else if ((fit0?.isUpgrade ?? false) !== (fit1?.isUpgrade ?? false)) {
    rec0 = Boolean(fit0?.isUpgrade);
    rec1 = Boolean(fit1?.isUpgrade);
  } else if (!fit0?.isUpgrade && !fit1?.isUpgrade) {
    const score0 = gearScore(first);
    const score1 = gearScore(second);
    if (score0 !== score1) {
      rec0 = score0 > score1;
      rec1 = score1 > score0;
    }
  }
  return [
    { gear: first, fit: fit0, salvageOtherGold: salvageGold(second), recommended: rec0 },
    { gear: second, fit: fit1, salvageOtherGold: salvageGold(first), recommended: rec1 },
  ];
}

/** Management nav tab pips; pending chest choices (`blue`) always take precedence over enhanceable gear (`gold`). */
export function navPips(state: NavPipState | null | undefined): Record<string, 'gold' | 'blue'> {
  if (!state) return {};
  const pips: Record<string, 'gold' | 'blue'> = {};
  const questRows = state.quests && 'rows' in state.quests ? state.quests.rows : undefined;
  if (questRows?.some(q => q.status === 'Claim')) pips.quests = 'gold';
  const recruitCost = state.recruit?.cost ?? CONFIG.gacha.costTickets;
  if (Math.max(state.tickets, state.eliteTickets) >= recruitCost) pips.recruit = 'gold';
  if (state.pendingChoice?.length) {
    pips.heroes = 'blue';
  } else if (state.inventory.some(item => state.roster.some(hero => Object.values(hero.equipment).includes(item.id)) && item.level < CONFIG.gear.upgrade.maxLevel && upgradeCost(item) <= state.gold)) {
    pips.heroes = 'gold';
  }
  return pips;
}
