import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { createState, input } from '../src/core/game';
import { runeId, enhanceRune, equipRune, useBestRunes, activeRuneSets, runeBonuses } from '../src/core/runes';
import { displayPower } from '../src/core/power';
import type { GameState, Rune } from '../src/core/model';

const unlocked = (seed = 1) => { const state = createState(seed); state.highestCleared = CONFIG.runes.unlockStage; state.gold = 5_000_000; return state; };
const make = (state: GameState, slot: Rune['slot'], set: Rune['set'] = 'might', rarity: Rune['rarity'] = 'legendary', subs: Rune['subs'] = []): Rune => {
  const rune: Rune = { id: runeId(state.seed, state.nextRuneId++), set, slot, rarity, level: 0,
    main: { stat: slot === 1 ? 'atk' : slot === 3 ? 'hp' : slot === 5 ? 'def' : 'atkPct', value: slot === 1 ? 5 : slot === 3 ? 30 : slot === 5 ? 4 : 0.02 },
    subs, locked: false, dropStage: 10, spent: 0 };
  state.runes.push(rune); return rune;
};
const enhanceUntil = (state: GameState, rune: Rune, level: number) => { let guard = 0; while (rune.level < level && guard++ < 500) enhanceRune(state, rune.id); };

describe('rune milestones', () => {
  it('adds a new substat at a milestone while the rune has fewer than 4', () => {
    const state = unlocked(3), rune = make(state, 1, 'might', 'legendary', [
      { stat: 'hpPct', value: 0.006, rolls: 1 }, { stat: 'defPct', value: 0.006, rolls: 1 }, { stat: 'spd', value: 1, rolls: 1 }]);
    enhanceUntil(state, rune, 2); expect(rune.subs).toHaveLength(3);
    enhanceUntil(state, rune, 3); expect(rune.subs).toHaveLength(4);
    const stats = rune.subs.map(sub => sub.stat);
    expect(new Set(stats).size).toBe(4);
    expect(rune.subs[3]!.rolls).toBe(1);
  });
  it('rolls into an existing substat at a milestone once the rune has 4', () => {
    const state = unlocked(4), rune = make(state, 2, 'swift', 'legendary', [
      { stat: 'hpPct', value: 0.006, rolls: 1 }, { stat: 'defPct', value: 0.006, rolls: 1 }, { stat: 'spd', value: 1, rolls: 1 }, { stat: 'critChance', value: 0.004, rolls: 1 }]);
    const before = rune.subs.map(sub => sub.value);
    enhanceUntil(state, rune, 3);
    expect(rune.subs).toHaveLength(4);
    expect(rune.subs.reduce((sum, sub) => sum + sub.rolls, 0)).toBe(5);
    expect(rune.subs.filter((sub, index) => sub.value > before[index]!)).toHaveLength(1);
    enhanceUntil(state, rune, 5);
    expect(rune.subs.reduce((sum, sub) => sum + sub.rolls, 0)).toBe(5);
  });
  it('rune enhancing never moves the combat, gear drop or gear enhance streams', () => {
    const state = unlocked(9), rune = make(state, 3);
    const before = { rng: state.rng, enhance: state.enhanceRng, drop: state.runeRng };
    enhanceUntil(state, rune, 12);
    expect(state.rng).toBe(before.rng); expect(state.enhanceRng).toBe(before.enhance); expect(state.runeRng).toBe(before.drop);
  });
  it('is deterministic: the same seed and the same actions give the same rune', () => {
    const run = () => { const state = unlocked(77), rune = make(state, 4, 'fury', 'epic'); enhanceUntil(state, rune, 15); return { rune, gold: state.gold }; };
    expect(run()).toEqual(run());
  });
});

describe('rune sets and commands through the reducer', () => {
  it('4 + 2 activates both bonuses and counts in Power', () => {
    const state = unlocked(), hero = state.roster[0]!, base = displayPower(state, hero);
    ([1, 2, 3, 4] as const).forEach(slot => equipRune(state, hero.id, make(state, slot, 'might').id));
    ([5, 6] as const).forEach(slot => equipRune(state, hero.id, make(state, slot, 'fury').id));
    const counts = activeRuneSets(state, hero), bonus = runeBonuses(state, hero);
    expect(counts.might).toBe(4); expect(counts.fury).toBe(2);
    expect(bonus.atkPct).toBeCloseTo(CONFIG.runes.sets.might.two.atkPct! + CONFIG.runes.sets.might.four.atkPct!);
    expect(bonus.critChance).toBeCloseTo(CONFIG.runes.sets.fury.two.critChance!);
    expect(bonus.critDamage ?? 0).toBe(0);
    expect(displayPower(state, hero)).toBeGreaterThan(base);
  });
  it('Use best prefers a completed set over loose runes with slightly higher raw stats', () => {
    const state = unlocked(), hero = state.roster[0]!;
    ([1, 2, 3, 4] as const).forEach(slot => make(state, slot, 'might', 'rare'));
    ([1, 2, 3, 4] as const).forEach(slot => { const rune = make(state, slot, (['ward', 'vigor', 'leech', 'focus'] as const)[slot - 1], 'rare'); rune.main.value *= 1.02; });
    useBestRunes(state, hero.id);
    expect(activeRuneSets(state, hero).might).toBeGreaterThanOrEqual(2);
  });
  it('equip / use best / unequip all run as deterministic reducer commands', () => {
    const play = () => {
      const state = unlocked(12), hero = state.roster[0]!;
      ([1, 2, 3, 4, 5, 6] as const).forEach(slot => make(state, slot, slot <= 4 ? 'swift' : 'ward'));
      input(state, { type: 'useBestRunes', heroId: hero.id });
      const worn = [...(hero.runes ?? [])];
      input(state, { type: 'unequipAllRunes', heroId: hero.id });
      return { worn, after: hero.runes, bag: state.runes.length };
    };
    const a = play(), b = play();
    expect(a).toEqual(b);
    expect(a.worn.filter(Boolean)).toHaveLength(6);
    expect(a.after?.every(id => id === null)).toBe(true);
    expect(a.bag).toBe(6); // runes stay in the rune bag when worn, so unequipping never overflows the cap
  });
});
