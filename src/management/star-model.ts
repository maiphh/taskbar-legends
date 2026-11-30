import { CONFIG } from '../config';
import { recipe } from '../core/hero-progression';
import type { HeroRite, OwnedHero } from '../core/model';

export function rankName(rank = 0) {
  return ['None', 'I', 'II', 'III'][rank] ?? String(rank);
}

/** Explicitly picked heroes replace Acolytes one for one. Never pick roster food automatically. */
export function starRequest(hero: OwnedHero, mergeStar: number | null, picked: readonly string[]): HeroRite {
  let rite: HeroRite['rite'], step: number;
  if (mergeStar !== null) { rite = 'merge'; step = mergeStar; }
  else if (hero.stars === CONFIG.growth.starMax) { rite = 'anoint'; step = (hero.anointRank ?? 0) + 1; }
  else { rite = hero.pendingStars ? 'copy' : 'food'; step = hero.stars; }
  const heroFood = rite === 'food' || rite === 'merge' ? [...picked] : [];
  const food = recipe(rite, step)?.food ?? 0;
  return { type: 'heroRite', rite, step, ...(rite === 'merge' ? {} : { heroId: hero.id }), heroFood, acolytes: food - heroFood.length };
}
