import { CONFIG, heroConfig } from '../config';
import { blankEquipment, heroStats } from './economy';
import type { GameState, OwnedHero } from './model';
import { rankPotency } from './skill-tomes';

type Inventory = Pick<GameState, 'inventory'>;

/** Display estimate. Encounter retry decisions continue to use the economy score. */
export function powerParts(hero: OwnedHero, stats: ReturnType<typeof heroStats>) {
  const weights = CONFIG.power;
  const offense = stats.atk * (weights.refIntervalTicks / stats.attackTicks) * weights.atkWeight;
  const bulk = stats.maxHp * weights.hpWeight + stats.def * weights.defWeight;
  const potency = rankPotency(hero.skillRank);
  const skillMult = 1 + weights.skillWeight * (potency - 1);
  const roleWeight = weights.roleWeight[heroConfig(hero.id).role];
  return { offense, bulk, potency, skillMult, roleWeight, total: Math.round((offense + bulk) * roleWeight * skillMult) };
}

export function displayPower(state: Inventory, hero: OwnedHero) {
  return powerParts(hero, heroStats(state, hero)).total;
}

/** Each step reuses final-stat rounding, so the differences sum exactly to the equipped total. */
export function statSources(state: Inventory, hero: OwnedHero) {
  const naked = { ...hero, equipment: blankEquipment() };
  const stages = [
    ['Base + rarity', { ...naked, level: 1, stars: 1, anointRank: 0 }],
    ['Level', { ...naked, stars: 1, anointRank: 0 }],
    ['Stars', { ...naked, anointRank: 0 }],
    ['Anoint', naked],
    ['Gear', hero],
  ] as const;
  let previous = { maxHp: 0, atk: 0, def: 0, attackTicks: 0 };
  return stages.map(([source, subject]) => {
    const current = heroStats(state, subject);
    const row = { source, hp: current.maxHp - previous.maxHp, atk: current.atk - previous.atk,
      def: current.def - previous.def, ticks: current.attackTicks - previous.attackTicks };
    previous = current;
    return row;
  });
}
