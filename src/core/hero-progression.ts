import { CONFIG, heroConfig } from '../config';
import { goldChange } from './events';
import { grantXp, heroStats } from './economy';
import type { EvolveHero, FeedRations, GameState, OwnedHero } from './model';

type Ration = keyof GameState['materials']['rations'];
const sizes: Ration[] = ['basic', 'fine', 'rich'];
export const xpToNext = (level: number) => Math.round(CONFIG.growth.xpToNext.a * level ** CONFIG.growth.xpToNext.p);
export const evolveCost = (rank: number) => rank >= 1 && rank <= 6 ? {
  gold: CONFIG.heroProgression.evolveGold[rank - 1]!, essence: CONFIG.heroProgression.essenceCost[rank - 1]!, stones: 1,
} : undefined;
export const evolveAnchor = (heroId: string, rank: number) => rank === 2 ? `Signature potency +${Math.round((CONFIG.heroProgression.e2Potency - 1) * 100)}%` : rank === 4 ? heroConfig(heroId).evolveE4.text : '';
export function evolvePreview(state: GameState, hero: OwnedHero) {
  const rank = hero.evolve + 1, cost = evolveCost(rank);
  if (!cost) return undefined;
  return { rank, cost, anchor: evolveAnchor(hero.id, rank), before: heroStats(state, hero), after: heroStats(state, { ...hero, evolve: rank }) };
}
export function releaseProtection(hero: OwnedHero, protectedIds: readonly string[]): string | undefined {
  if (protectedIds.includes(hero.id)) return 'In formation or in battle.';
  if (hero.partyLocked) return 'Preset locked.';
  if (Object.values(hero.equipment).some(Boolean)) return 'Unequip all gear first.';
}
export function evolveReason(state: Pick<GameState, 'gold' | 'materials' | 'roster'>, action: EvolveHero): string | undefined {
  const hero = state.roster.find(h => h.id === action.heroId);
  if (!hero) return 'Select an owned hero.';
  const cost = evolveCost(hero.evolve + 1);
  if (!cost) return 'Maximum evolution reached.';
  if (action.rank !== hero.evolve + 1) return 'Review the current rank.';
  if (state.gold < cost.gold) return `Need ${cost.gold - state.gold} more gold.`;
  const rarity = heroConfig(hero.id).rarity;
  if (action.useEssence && rarity !== 'common' && rarity !== 'rare') return 'Only Common and Rare heroes use Essence.';
  if (action.useEssence ? state.materials.essence < cost.essence : hero.stones < 1)
    return action.useEssence ? `Need ${cost.essence} Essence.` : 'Need an Evolve Stone.';
}
export function applyEvolve(state: GameState, action: EvolveHero): boolean {
  if (evolveReason(state, action)) return false;
  const hero = state.roster.find(h => h.id === action.heroId)!;
  const cost = evolveCost(action.rank)!;
  if (action.useEssence) state.materials.essence -= cost.essence;
  else hero.stones--;
  hero.evolve = action.rank;
  state.quests.bestEvolve = Math.max(state.quests.bestEvolve, hero.evolve);
  goldChange(state, -cost.gold, 'evolve');
  return true;
}
/** Fewest rations to cross the next threshold; ties use least overflow, then smaller sizes. */
export function nextRationPlan(hero: Pick<OwnedHero, 'level' | 'xp'>, available: GameState['materials']['rations']) {
  const plan = { basic: 0, fine: 0, rich: 0 };
  if (hero.level >= CONFIG.growth.levelCap) return plan;
  const need = xpToNext(hero.level) - hero.xp;
  let best: { basic: number; fine: number; rich: number; count: number; total: number } | undefined;
  const xp = CONFIG.heroProgression.rations;
  for (let rich = 0; rich <= Math.min(available.rich, Math.ceil(need / xp.rich)); rich++)
    for (let fine = 0; fine <= Math.min(available.fine, Math.ceil(need / xp.fine)); fine++) {
      const basic = Math.min(available.basic, Math.max(0, Math.ceil((need - rich * xp.rich - fine * xp.fine) / xp.basic)));
      const total = basic * xp.basic + fine * xp.fine + rich * xp.rich;
      if (total < need) continue;
      const count = basic + fine + rich;
      if (!best || count < best.count || count === best.count && (total < best.total || total === best.total && basic > best.basic)) best = { basic, fine, rich, count, total };
    }
  return best ? { basic: best.basic, fine: best.fine, rich: best.rich } : plan;
}
export function rationPlan(hero: Pick<OwnedHero, 'level' | 'xp'>, available: GameState['materials']['rations'], mode: FeedRations['mode'], size?: Ration) {
  const plan = { basic: 0, fine: 0, rich: 0 };
  if (hero.level >= CONFIG.growth.levelCap) return plan;
  if (mode === 'one') { if (size && available[size] > 0) plan[size] = 1; return plan; }
  if (mode === 'next') return nextRationPlan(hero, available);
  // Stop at cap; each step uses the same minimal plan, and a partial final step still grants XP.
  let level = hero.level, xp = hero.xp;
  const left = { ...available };
  while (level < CONFIG.growth.levelCap) {
    const next = nextRationPlan({ level, xp }, left);
    if (!sizes.some(key => next[key])) {
      const key = sizes.find(key => left[key] > 0);
      if (!key) break;
      next[key] = 1;
    }
    for (const key of sizes) { plan[key] += next[key]; left[key] -= next[key]; xp += next[key] * CONFIG.heroProgression.rations[key]; }
    while (level < CONFIG.growth.levelCap && xp >= xpToNext(level)) { xp -= xpToNext(level); level++; }
  }
  return plan;
}
export function feedReason(state: Pick<GameState, 'roster' | 'materials'>, action: FeedRations): string | undefined {
  const hero = state.roster.find(h => h.id === action.heroId);
  if (!hero) return 'Select an owned hero.';
  if (hero.level >= CONFIG.growth.levelCap) return 'Level cap reached.';
  if (action.mode === 'one' && !action.size) return 'Choose a ration size.';
  const plan = rationPlan(hero, state.materials.rations, action.mode, action.size);
  if (!sizes.some(key => plan[key])) return 'Need Rations.';
}
export function applyFeed(state: GameState, action: FeedRations): boolean {
  if (feedReason(state, action)) return false;
  const hero = state.roster.find(h => h.id === action.heroId)!;
  const plan = rationPlan(hero, state.materials.rations, action.mode, action.size);
  let xp = 0;
  for (const key of sizes) { state.materials.rations[key] -= plan[key]; xp += plan[key] * CONFIG.heroProgression.rations[key]; }
  grantXp(state, xp, [hero.id]);
  state.economyRevision++;
  return true;
}
