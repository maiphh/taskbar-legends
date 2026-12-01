import { expect, it } from 'vitest';
import { expectedCritMultiplier } from '../src/core/crit';
import { blankEquipment, heroStats } from '../src/core/economy';
import { createState } from '../src/core/game';
import { displayPower, heroGearStats, powerParts } from '../src/core/power';

it('scores rounded final stats and Tome potency without changing state or consuming RNG', () => {
  const state = createState(31), hero = state.roster.find(h => h.id === 'mw1')!;
  const before = structuredClone(state);
  const stats = heroStats(state, hero);
  const parts = powerParts(hero, stats);
  expect(stats.critChance).toBe(0.06);
  expect(stats.critDamage).toBe(1.5);
  expect(parts.offense).toBe(stats.atk * (12 / stats.attackTicks) * 10 * expectedCritMultiplier(stats.critChance, stats.critDamage));
  expect(parts).toMatchObject({ bulk: 280, potency: 1, skillMult: 1, roleWeight: 1, total: 671 });
  expect(displayPower(state, hero)).toBe(671);
  expect(displayPower(state, { ...hero, skillRank: 4 })).toBe(806);
  expect(displayPower(state, { ...hero, equipment: blankEquipment() })).toBe(507);
  expect(displayPower(state, { ...hero, id: 'priest', equipment: blankEquipment() })).toBe(459);
  expect(state).toEqual(before);
});

it('increases with gear, gear upgrades, level, stars, Anoint and each skill rank', () => {
  const state = createState(4), hero = state.roster.find(h => h.id === 'mw1')!;
  const score = () => displayPower(state, hero);
  const scores = [displayPower(state, { ...hero, equipment: blankEquipment() }), score()];
  state.inventory.find(i => i.id === hero.equipment.weapon)!.level++;
  scores.push(score());
  for (const field of ['level', 'stars', 'anointRank'] as const) {
    hero[field] = (hero[field] ?? 0) + 1;
    scores.push(score());
  }
  for (let rank = 1; rank <= 4; rank++) { hero.skillRank = rank; scores.push(score()); }
  expect(scores.slice(1).every((value, i) => value > scores[i]!)).toBe(true);
  const split = heroGearStats(state, hero);
  const stats = heroStats(state, hero);
  expect(split.gear.atk).toBeGreaterThan(0);
  for (const [key, final] of [['hp', stats.maxHp], ['atk', stats.atk], ['def', stats.def], ['ticks', stats.attackTicks], ['critChance', stats.critChance], ['critDamage', stats.critDamage]] as const)
    expect(split.hero[key] + split.gear[key]).toBeCloseTo(final, 10);
  expect(heroGearStats(state, { ...hero, equipment: blankEquipment() }).gear).toEqual({ hp: 0, atk: 0, def: 0, ticks: 0, critChance: 0, critDamage: 0 });
});
