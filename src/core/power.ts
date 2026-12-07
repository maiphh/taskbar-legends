import { CONFIG, heroConfig } from '../config';
import { blankEquipment, heroStats } from './economy';
import type { GameState, OwnedHero } from './model';
import { rankPotency } from './skill-tomes';
import { expectedCritMultiplier } from './crit';
import { runeBonuses } from './runes';

type Inventory = Pick<GameState, 'inventory'> & Partial<Pick<GameState, 'runes'>>;

/** Display estimate. Encounter retry decisions continue to use the economy score. */
export function powerParts(hero: OwnedHero, stats: ReturnType<typeof heroStats>, runeUtility = 0) {
  const weights = CONFIG.power;
  const critMult = expectedCritMultiplier(stats.critChance, stats.critDamage);
  const offense = stats.atk * (stats.spd / weights.refSpd) * weights.atkWeight * critMult;
  const bulk = stats.maxHp * weights.hpWeight + stats.def * weights.defWeight;
  const potency = rankPotency(hero.skillRank, hero.evolve);
  const skillMult = 1 + weights.skillWeight * (potency - 1);
  const roleWeight = weights.roleWeight[heroConfig(hero.id).role];
  return { offense, bulk, potency, skillMult, roleWeight, runeUtility, total: Math.round((offense + bulk) * roleWeight * skillMult * (1 + runeUtility)) };
}

export function runeUtility(state: Inventory, hero: OwnedHero) {
  const bonuses = runeBonuses({ runes: state.runes ?? [] }, hero), estimate = CONFIG.runes.powerEstimate;
  return (bonuses.startShield ?? 0) * estimate.startShield + (bonuses.turnHeal ?? 0) * estimate.turnHeal
    + (bonuses.healingReceived ?? 0) * estimate.healingReceived + (bonuses.lifesteal ?? 0) * estimate.lifesteal
    + (bonuses.damageReduction ?? 0) * estimate.damageReduction + (bonuses.skillPotency ?? 0) * estimate.skillPotency;
}
export function displayPower(state: Inventory, hero: OwnedHero) {
  return powerParts(hero, heroStats(state, hero), runeUtility(state, hero)).total;
}

/** Hero-only stats (base, rarity, level, evolution) and what equipped gear adds on top; the two parts sum to the final stats. */
export function heroGearStats(state: Inventory, hero: OwnedHero) {
  const naked = heroStats(state, { ...hero, equipment: blankEquipment(), runes: undefined }), full = heroStats(state, hero);
  const pick = (s: typeof full) => ({ hp: s.maxHp, atk: s.atk, def: s.def, spd: s.spd, critChance: s.critChance, critDamage: s.critDamage });
  const base = pick(naked), total = pick(full);
  const roundPct = (value: number) => Math.round(value * CONFIG.runtime.percentPrecision) / CONFIG.runtime.percentPrecision;
  return {
    hero: base,
    gear: {
      hp: total.hp - base.hp, atk: total.atk - base.atk, def: total.def - base.def, spd: total.spd - base.spd,
      critChance: roundPct(total.critChance - base.critChance), critDamage: roundPct(total.critDamage - base.critDamage),
    },
    total,
  };
}
