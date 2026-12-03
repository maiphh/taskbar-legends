import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CONFIG, heroConfig } from '../src/config';
import { spawnParty } from '../src/core/combat';
import { blankEquipment, heroStats, pull } from '../src/core/economy';
import { createState, input } from '../src/core/game';
import { heroStoneNeed } from '../src/hero-name';
import { applyEvolve, evolveAnchor, evolveCost, evolvePreview, evolveReason, nextRationPlan, rationPlan } from '../src/core/hero-progression';
import { partyCombatTick } from '../src/core/party-combat';
import { decodeSave, encodeSave } from '../src/core/save';
import { rankedActive, rankPotency } from '../src/core/skill-tomes';
import type { Unit } from '../src/core/model';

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
  it('uses one own stone per rank and reaches 1.84 base stat growth at E6', () => {
    const state = createState(5, { starterGear: false }), hero = state.roster[0]!;
    const base = heroStats(state, hero);
    state.gold = CONFIG.heroProgression.evolveGold.reduce((sum, gold) => sum + gold, 0);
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
  });
  it('refuses a Common evolve without that hero\'s own stone', () => {
    const state = createState(5, { starterGear: false });
    const common = state.roster.find(h => heroConfig(h.id).rarity === 'common')!;
    common.evolve = 0; common.stones = 0; state.gold = 2000;
    expect(evolveReason(state, { type: 'evolveHero', heroId: common.id, rank: 1 })).toBe(heroStoneNeed(common.id));
    expect(applyEvolve(state, { type: 'evolveHero', heroId: common.id, rank: 1 })).toBe(false);
    expect(common.evolve).toBe(0);
    expect(state.gold).toBe(2000);
    common.stones = 1;
    expect(applyEvolve(state, { type: 'evolveHero', heroId: common.id, rank: 1 })).toBe(true);
    expect(common.stones).toBe(0);
    expect(common.evolve).toBe(1);
    expect(state.gold).toBe(0);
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
    expect(rankedActive('mh2', 0, 4).cooldownTurns).toBe(rankedActive('mh2', 0, 3).cooldownTurns - 1);
    expect(rankedActive('mw3', 0, 4).maxSecondaryTargets).toBe((rankedActive('mw3', 0, 3).maxSecondaryTargets ?? 0) + 1);
    expect(rankedActive('mw2', 0, 4).shieldFraction).toBeGreaterThan(rankedActive('mw2', 0, 3).shieldFraction ?? 0);
    expect(rankedActive('wiz', 0, 4).secondaryCoefficient).toBeGreaterThan(rankedActive('wiz', 0, 3).secondaryCoefficient ?? 0);
    expect(rankedActive('priest', 0, 4).healCoefficient).toBeGreaterThan(rankedActive('priest', 0, 3).healCoefficient ?? 0);
    expect(rankedActive('hu1', 0, 4).coefficient).toBeGreaterThan(rankedActive('hu1', 0, 3).coefficient ?? 0);
  });
  it('applies E4 attack and defense anchors in live status combat', () => {
    const state = createState(15100);
    for (const id of ['mk1', 'ew1']) if (!state.roster.some(hero => hero.id === id)) {
      state.roster.push({ id, level: 20, xp: 0, evolve: 4, stones: 0, equipment: blankEquipment() });
    }
    for (const id of ['mk1', 'ew1']) state.roster.find(hero => hero.id === id)!.evolve = 4;
    state.partyIds = ['mk1', 'mw2', 'ew1'];
    spawnParty(state);
    const hold = (unit: Unit) => { unit.action = { state: 'idle' }; unit.moving = false; unit.gauge = 0; unit.statuses = [{ id: 'petrification', sourceId: 'hold', targetId: unit.id, stacks: 1, magnitude: 1, turnsLeft: 9999 }]; };
    state.party.forEach(hold); state.enemies.forEach(hold);
    const banner = state.party.find(unit => unit.sourceId === 'mk1')!;
    const ally = state.party.find(unit => unit.sourceId === 'mw2')!;
    const hex = state.party.find(unit => unit.sourceId === 'ew1')!;
    const enemy = state.enemies[0]!;
    ally.statuses = [];
    banner.action = { state: 'windup', kind: 'heal', targetId: ally.id, startTick: 0, impactTick: 5, abilityId: 'banner-buff', delivery: 'cast' };
    for (let i = 0; i < 5; i += 1) { state.tick += 1; partyCombatTick(state); }
    expect(ally.statuses?.find(status => status.id === 'atkUp')?.magnitude).toBeCloseTo(0.15 * 1.2 + 0.08);
    enemy.statuses = []; enemy.hp = enemy.maxHp;
    hex.action = { state: 'windup', kind: 'attack', targetId: enemy.id, startTick: state.tick, impactTick: state.tick + 1, abilityId: 'weaken', delivery: 'cast' };
    state.tick += 1; partyCombatTick(state);
    expect(enemy.statuses?.find(status => status.id === 'defDown')?.magnitude).toBeCloseTo(0.25 * 1.2 + 0.1);
  });
  it('converts duplicate copies to stones, then shards at E6 without changing draw RNG', () => {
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
    let shards = 0;
    for (let i = 0; i < 10; i++) {
      pull(a);
      const dupe = a.events.at(-1)!.data;
      if (dupe.type !== 'pull') throw new Error('Missing receipt');
      expect(dupe.reward).toBe('shards');
      shards += CONFIG.shardAltar.releaseShards[dupe.rarity];
    }
    expect(a.materials.tomes).toBe(0);
    expect(a.shards).toBe(shards);
    expect(shards).toBeGreaterThan(0);
  });
  it('turns an E6 Common copy into common shards', () => {
    const state = roster();
    for (const hero of state.roster) if (heroConfig(hero.id).rarity === 'common') hero.evolve = 6;
    state.tickets = 40;
    let saw = false;
    while (state.tickets && !saw) {
      const before = state.shards;
      pull(state);
      const event = state.events.at(-1)!.data;
      if (event.type === 'pull' && event.duplicate && heroConfig(event.heroId).rarity === 'common') {
        expect(event.reward).toBe('shards');
        expect(state.shards - before).toBe(CONFIG.shardAltar.releaseShards.common);
        saw = true;
      }
    }
    expect(saw).toBe(true);
  });
  it('converts a leftover essence balance into shards', () => {
    const state = createState(3, { starterGear: false });
    state.shards = 4;
    const saved = encodeSave({ state, savedAtMs: 0, remainderMs: 0 });
    const materials = saved.state.materials as Record<string, unknown>;
    materials.essence = 7;
    const events = saved.state.events as { seq: number; tick: number; data: { type: string; reward?: string } }[];
    events.push({ seq: 900_000, tick: 0, data: { type: 'pull', heroId: 'priest', rarity: 'common', duplicate: true, reward: 'essence', pity: false } as { type: string; reward?: string } });
    const loaded = decodeSave(saved).state;
    expect(loaded.shards).toBe(11);
    expect(loaded.materials).not.toHaveProperty('essence');
    const rewritten = loaded.events.find(event => event.seq === 900_000);
    expect(rewritten?.data.type).toBe('pull');
    if (rewritten?.data.type === 'pull') expect(rewritten.data.reward).toBe('shards');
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
