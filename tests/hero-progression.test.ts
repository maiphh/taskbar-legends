import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CONFIG, heroConfig } from '../src/config';
import { blankEquipment, heroStats, pull } from '../src/core/economy';
import { createState, input } from '../src/core/game';
import { applyEvolve, evolveAnchor, evolveCost, evolvePreview, nextRationPlan, rationPlan } from '../src/core/hero-progression';
import { decodeSave, encodeSave } from '../src/core/save';
import { rankedActive, rankPotency } from '../src/core/skill-tomes';

function roster() {
  const state = createState(17, { starterGear: false });
  state.roster = CONFIG.heroes.map(hero => ({ id: hero.id, level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment() }));
  return state;
}
describe('hero progression', () => {
  it('feeds smallest sufficient plan, carries overflow, and never spends at level cap', () => {
    const state = createState(7);
    const hero = state.roster[0]!;
    state.materials.rations = { basic: 2, fine: 1, rich: 1 };
    expect(nextRationPlan(hero, state.materials.rations)).toEqual({ basic: 1, fine: 0, rich: 0 });
    input(state, { type: 'feedRations', heroId: hero.id, mode: 'one', size: 'rich' });
    expect(hero.level).toBeGreaterThan(1);
    expect(hero.xp).toBeGreaterThan(0);
    const before = { ...state.materials.rations };
    hero.level = 50;
    input(state, { type: 'feedRations', heroId: hero.id, mode: 'cap' });
    expect(state.materials.rations).toEqual(before);
    expect(rationPlan(hero, before, 'cap')).toEqual({ basic: 0, fine: 0, rich: 0 });
  });
  it('uses a stone or Essence and reaches 1.84 base stat growth at E6', () => {
    const state = createState(5, { starterGear: false }), hero = state.roster[0]!;
    const base = heroStats(state, hero);
    state.gold = 194000;
    hero.stones = 6;
    for (let rank = 1; rank <= 6; rank++) {
      const preview = evolvePreview(state, hero)!;
      expect(preview.rank).toBe(rank);
      expect(preview.cost).toEqual(evolveCost(rank));
      expect(applyEvolve(state, { type: 'evolveHero', heroId: hero.id, rank })).toBe(true);
    }
    expect(hero.evolve).toBe(6);
    expect(hero.stones).toBe(0);
    expect(heroStats(state, hero).atk / base.atk).toBeCloseTo(1.84, 1);
    expect(evolveAnchor(hero.id, 2)).toContain('20%');
    expect(evolveAnchor(hero.id, 4)).toBe(heroConfig(hero.id).evolveE4.text);
    expect(applyEvolve(state, { type: 'evolveHero', heroId: hero.id, rank: 6 })).toBe(false);
    const rare = state.roster.find(h => heroConfig(h.id).rarity === 'common')!;
    rare.evolve = 0; rare.stones = 0; state.gold = 2000; state.materials.essence = 20;
    expect(applyEvolve(state, { type: 'evolveHero', heroId: rare.id, rank: 1, useEssence: true })).toBe(true);
    expect(state.materials.essence).toBe(0);
  });
  it('stacks E2 potency multiplicatively with Tome ranks and changes every E4 signature by kind', () => {
    expect(rankPotency(2, 2)).toBeCloseTo(CONFIG.skillTomes.ranks[1]!.potency * 1.2);
    const kinds = new Set<string>();
    for (const hero of CONFIG.heroes) {
      const before = rankedActive(hero.id, 0, 3), after = rankedActive(hero.id, 0, 4), effect = hero.evolveE4;
      kinds.add(effect.kind);
      const key = effect.kind === 'shield' ? 'shieldFraction' : effect.kind;
      expect(after[key as keyof typeof after]).not.toBe(before[key as keyof typeof before]);
    }
    expect(kinds).toEqual(new Set(['shield','coefficient','healCoefficient','defReduction','atkBonus','secondaryCoefficient','maxSecondaryTargets','cooldownTurns']));
  });
  it('converts duplicate copies to stones, then Essence or shards at E6 without changing draw RNG', () => {
    const a = roster(), b = roster();
    a.tickets = b.tickets = 1;
    pull(a); pull(b);
    expect(a).toEqual(b);
    const event = a.events.at(-1)!.data;
    expect(event.type).toBe('pull');
    if (event.type !== 'pull') return;
    expect(event.reward).toBe('stone');
    expect(a.roster.find(h => h.id === event.heroId)?.stones).toBe(1);
    for (const h of a.roster) h.evolve = 6;
    a.tickets = 10;
    for (let i = 0; i < 10; i++) pull(a);
    expect(a.materials.tomes).toBe(0);
    expect(a.materials.essence + a.shards).toBeGreaterThan(0);
  });
  it('migrates a legacy fixture, preserving banked copies and granting courtesy ranks', () => {
    const raw = JSON.parse(readFileSync('tests/fixtures/save-v2-pre-quests.json', 'utf8'));
    raw.state.roster[0].pendingStars = 2;
    raw.state.roster[1].stars = 6;
    raw.state.roster[2].stars = 6; raw.state.roster[2].anointRank = 3;
    raw.state.materials.acolytes = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
    const state = decodeSave(raw).state;
    expect(state.version).toBe(4);
    expect(state.roster.slice(0, 3).map(h => [h.evolve,h.stones])).toEqual([[0,2],[5,0],[6,0]]);
    expect(state.materials.rations).toEqual({ basic: 6, fine: 7, rich: 11 });
    expect(decodeSave(encodeSave({ state, savedAtMs: 0, remainderMs: 0 })).state).toEqual(state);
  });
});
