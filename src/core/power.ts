import { CONFIG, heroConfig } from '../config';
import { blankEquipment, heroStats } from './economy';
import type { GameState, OwnedHero } from './model';
import { rankPotency } from './skill-tomes';
import { expectedCritMultiplier } from './crit';

type Inventory = Pick<GameState, 'inventory'>;

/** Display estimate. Encounter retry decisions continue to use the economy score. */
export function powerParts(hero: OwnedHero, stats: ReturnType<typeof heroStats>) {
  const weights = CONFIG.power;
  const critMult = expectedCritMultiplier(stats.critChance, stats.critDamage);
  const offense = stats.atk * (weights.refIntervalTicks / stats.attackTicks) * weights.atkWeight * critMult;
  const bulk = stats.maxHp * weights.hpWeight + stats.def * weights.defWeight;
  const potency = rankPotency(hero.skillRank);
  const skillMult = 1 + weights.skillWeight * (potency - 1);
  const roleWeight = weights.roleWeight[heroConfig(hero.id).role];
  return { offense, bulk, potency, skillMult, roleWeight, total: Math.round((offense + bulk) * roleWeight * skillMult) };
}

export function displayPower(state: Inventory, hero: OwnedHero) {
  return powerParts(hero, heroStats(state, hero)).total;
}

/** Hero-only stats (base, rarity, level, stars, Anoint) and what equipped gear adds on top; the two parts sum to the final stats. */
export function heroGearStats(state: Inventory, hero: OwnedHero) {
  const naked = heroStats(state, { ...hero, equipment: blankEquipment() }), full = heroStats(state, hero);
  const pick = (s: typeof full) => ({ hp: s.maxHp, atk: s.atk, def: s.def, ticks: s.attackTicks, critChance: s.critChance, critDamage: s.critDamage });
  const base = pick(naked), total = pick(full);
  const roundPct = (value: number) => Math.round(value * CONFIG.runtime.percentPrecision) / CONFIG.runtime.percentPrecision;
  return {
    hero: base,
    gear: {
      hp: total.hp - base.hp, atk: total.atk - base.atk, def: total.def - base.def, ticks: total.ticks - base.ticks,
      critChance: roundPct(total.critChance - base.critChance), critDamage: roundPct(total.critDamage - base.critDamage),
    },
    total,
  };
}
