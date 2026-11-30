import { CONFIG, heroConfig } from '../config';
import { goldChange } from './events';
import type { GameState, HeroRite, OwnedHero } from './model';

type Account = Pick<GameState, 'gold' | 'materials' | 'roster' | 'partyIds'>;
export type Star = keyof GameState['materials']['acolytes'];
const rules = CONFIG.heroProgression;

export function recipe(rite: HeroRite['rite'], step: number) {
  const index = step - 1;
  switch (rite) {
    case 'anoint': {
      const gold = rules.anointGold[index];
      if (gold !== undefined) return { gold, food: rules.anointFood[index]!, star: CONFIG.growth.starMax as Star };
      break;
    }
    case 'merge': {
      const gold = rules.mergeGold[index];
      if (gold !== undefined) return { gold, food: rules.mergeFood, star: step as Star };
      break;
    }
    case 'food':
    case 'copy': {
      const gold = rules.promoteGold[index];
      if (gold === undefined) break;
      if (rite === 'copy') return { gold: Math.round(gold * rules.copyCostFraction), food: 0, star: step as Star };
      return { gold, food: rules.promoteFood[index]!, star: step as Star };
    }
  }
}

export function releaseProtection(hero: OwnedHero, protectedIds: readonly string[]): string | undefined {
  if (protectedIds.includes(hero.id)) return 'In formation or in battle.';
  if (hero.partyLocked) return 'Preset locked.';
  if (Object.values(hero.equipment).some(Boolean)) return 'Unequip all gear first.';
}

export function spareReason(hero: OwnedHero, star: number, protectedIds: readonly string[]): string | undefined {
  const rarity = heroConfig(hero.id).rarity;
  if (rarity !== 'common' && rarity !== 'rare') return 'Only Common and Rare heroes can be food.';
  const reason = releaseProtection(hero, protectedIds);
  if (reason) return reason;
  if (hero.stars !== star) return `Requires a ${star}★ spare.`;
}

export function riteReason(state: Account, deployed: readonly string[], action: HeroRite): string | undefined {
  const { rite, step, acolytes, heroFood } = action, cost = recipe(rite, step);
  if (!cost) return 'No further steps available.';
  if (rite !== 'merge') {
    const hero = state.roster.find(h => h.id === action.heroId);
    if (!hero) return 'Select an owned hero.';
    if (hero.stars !== cost.star || (rite === 'anoint' && step !== (hero.anointRank ?? 0) + 1)) return 'Review the current star and rank.';
    if (rite === 'copy' && !hero.pendingStars) return 'No banked copy available.';
    if (rite === 'food' && hero.pendingStars) return 'Use the banked copy for this step.';
  } else if (action.heroId !== undefined) return 'Merges produce an Acolyte.';
  if (rite === 'anoint' && heroFood.length) return 'Anoint requires Acolytes.';
  if (!Number.isSafeInteger(acolytes) || acolytes < 0 || acolytes + heroFood.length !== cost.food)
    return `Select ${cost.food} food at ${cost.star}★.`;
  if (acolytes > state.materials.acolytes[cost.star]) return `Need ${acolytes} Acolytes at ${cost.star}★.`;
  if (new Set(heroFood).size !== heroFood.length) return 'Select each spare only once.';
  for (const id of heroFood) {
    const spare = state.roster.find(h => h.id === id);
    if (!spare || id === action.heroId) return 'Choose a different owned spare.';
    const reason = spareReason(spare, cost.star, [...state.partyIds, ...deployed]);
    if (reason) return reason;
  }
  if (cost.gold > state.gold) return `Need ${(cost.gold - state.gold).toLocaleString('en-US')} more gold.`;
}

export function applyHeroRite(state: GameState, action: HeroRite): boolean {
  if (riteReason(state, state.party.map(unit => unit.sourceId), action)) return false;
  const cost = recipe(action.rite, action.step)!;
  state.materials.acolytes[cost.star] -= action.acolytes;
  if (action.heroFood.length) state.roster = state.roster.filter(hero => !action.heroFood.includes(hero.id));
  if (action.rite === 'merge') state.materials.acolytes[(cost.star + 1) as Star]++;
  else {
    const hero = state.roster.find(h => h.id === action.heroId)!;
    if (action.rite === 'anoint') hero.anointRank = action.step;
    else {
      if (action.rite === 'copy') hero.pendingStars = (hero.pendingStars ?? 1) - 1;
      hero.stars++;
    }
    state.quests.bestStars = Math.max(state.quests.bestStars, hero.stars);
    state.quests.bestAnoint = Math.max(state.quests.bestAnoint, hero.anointRank ?? 0);
  }
  goldChange(state, -cost.gold, action.rite);
  return true;
}
