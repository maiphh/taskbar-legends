import { random, type RandomState } from './rng';

/** Expected damage multiplier from crit chance and crit damage. Pure; does not consume RNG. */
export function expectedCritMultiplier(critChance: number, critDamage: number): number {
  return 1 + critChance * (critDamage - 1);
}

/** Resolve a pre-rolled [0, 1) value. Does not consume RNG. */
export function resolveCrit(
  base: number,
  critable: boolean,
  critChance: number,
  critDamage: number,
  roll: number,
): { amount: number; crit: boolean } {
  if (!critable || critChance <= 0 || roll >= critChance) return { amount: base, crit: false };
  return { amount: Math.max(1, Math.round(base * critDamage)), crit: true };
}

/**
 * Apply a crit to already-computed base damage.
 * Consumes one `random(state)` call only when the instance is critable and chance is greater than 0.
 */
export function rollCrit(
  state: RandomState,
  base: number,
  critable: boolean,
  critChance: number,
  critDamage: number,
): { amount: number; crit: boolean } {
  if (!critable || critChance <= 0) return { amount: base, crit: false };
  return resolveCrit(base, critable, critChance, critDamage, random(state));
}
