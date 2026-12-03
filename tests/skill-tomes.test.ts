import { expect, it } from 'vitest';
import { CONFIG, raritySchema, ticksForSeconds } from '../src/config';
import { spawnParty } from '../src/core/combat';
import { blankEquipment } from '../src/core/economy';
import { createState, input, step } from '../src/core/game';
import { getPartyHeroDefinition } from '../src/core/party-definitions';
import { decodeSave, encodeSave } from '../src/core/save';
import { applySkillRank, rankedActive, releaseTomeYield, skillRankReason } from '../src/core/skill-tomes';
import { ManagementAuthority } from '../src/management/authority';

it('buys only the reviewed next rank of the chosen hero with one Tome and the exact gold fee', () => {
  const state = createState(31), hero = state.roster[0]!;
  const request = { type: 'rankSkill' as const, heroId: hero.id, rank: 1 };
  expect(skillRankReason(state, { ...request, heroId: 'absent' })).toContain('owned hero');
  for (const [index, gold] of [8000, 20000, 50000, 120000].entries()) {
    request.rank = index + 1;
    state.gold = gold - 1;
    expect(skillRankReason(state, request)).toContain('Skill Tome');
    state.materials.tomes = 1;
    expect(skillRankReason(state, request)).toContain('1 more gold');
    expect(applySkillRank(state, request)).toBe(false);
    state.gold++;
    input(state, request);
    expect([hero.skillRank, state.gold, state.materials.tomes]).toEqual([request.rank, 0, 0]);
    const after = structuredClone(state);
    input(state, request);
    expect(state).toEqual(after);
  }
  expect(skillRankReason(state, request)).toContain('Maximum');
  expect(state.roster.slice(1).every(h => !h.skillRank)).toBe(true);
  expect(raritySchema.options.map(releaseTomeYield)).toEqual([0, 0, 1, 2]);
});

it('loads a 1.7.0 save with earned Tomes and a gold pull receipt, then persists a ranked encounter', () => {
  const state = createState(3);
  state.gold = 8000; state.materials.tomes = 3;
  state.events.push({ seq: ++state.eventSeq, tick: 0, data: { type: 'pull', heroId: 'mw2', rarity: 'common', duplicate: true, reward: 'gold', pity: false } });
  const legacy = encodeSave({ state, savedAtMs: 0, remainderMs: 0 });
  legacy.state.balance = '1.7.0';
  const loaded = decodeSave(legacy);
  expect(loaded.state.balance).toBe(CONFIG.version);
  expect(loaded.state.events.at(-1)).toEqual(state.events.at(-1));
  for (const hero of loaded.state.roster) expect(rankedActive(hero.id, hero.skillRank)).toBe(getPartyHeroDefinition(hero.id).active);
  input(loaded.state, { type: 'rankSkill', heroId: 'mw2', rank: 1 });
  expect(loaded.state.materials.tomes).toBe(2);
  expect(loaded.state.party.find(h => h.sourceId === 'mw2')?.skillRank).toBeUndefined();
  spawnParty(loaded.state);
  expect(decodeSave(encodeSave(loaded)).state.party.find(h => h.sourceId === 'mw2')?.skillRank).toBe(1);
  expect(decodeSave(encodeSave(loaded)).state.roster.find(h => h.id === 'mw2')?.skillRank).toBe(1);
});

it('commits ten overflow rewards once and preserves the ten reveal identities and pity results', () => {
  function recruit(evolve: number) {
    const s = createState(71);
    s.roster = CONFIG.heroes.map(hero => ({ id: hero.id, evolve, stones: 0, level: 1, xp: 0, equipment: blankEquipment() }));
    s.tickets = 10;
    const authority = new ManagementAuthority(s);
    const request = { clientId: 'gacha', requestId: 'ten', expectedRevision: 0, count: 10 as const };
    const reply = authority.executeManyPulls(request);
    expect(reply.accepted).toBe(true);
    expect(authority.executeManyPulls(request)).toEqual(reply);
    return { state: authority.getState(), pulls: reply.snapshot.recentPulls };
  }
  const full = recruit(6), base = recruit(0);
  expect(full.pulls).toHaveLength(10);
  expect(full.pulls.every(p => p.reward === 'essence' || p.reward === 'shards')).toBe(true);
  expect(full.pulls.map(p => [p.heroId, p.pity])).toEqual(base.pulls.map(p => [p.heroId, p.pity]));
  expect([full.state.materials.tomes, full.state.gold, full.state.rng]).toEqual([0, 0, base.state.rng]);
});

function cast(heroId: string, rank: number) {
  const s = createState(8);
  s.roster = CONFIG.heroes.map(hero => ({ id: hero.id, evolve: 0, stones: 0, level: 35, xp: 0, equipment: blankEquipment(), skillRank: hero.id === heroId ? rank : 0 }));
  s.partyIds = [heroId, ...s.partyIds.filter(id => id !== heroId).slice(0, 2)];
  spawnParty(s);
  const source = s.party[0]!, enemy = s.enemies[0]!, active = getPartyHeroDefinition(heroId).active;
  enemy.hp = enemy.maxHp = 100000; enemy.def = 0;
  source.atk = 1000; source.maxHp = 10000; source.hp = 1000;
  const heal = ['shield', 'selfHeal', 'burstHeal', 'buff'].includes(active.kind);
  source.action = { state: 'windup', kind: heal ? 'heal' : 'attack', targetId: heal ? source.id : enemy.id, abilityId: active.id, startTick: 0, impactTick: 1 };
  step(s);
  return { damage: 100000 - enemy.hp, healing: source.hp - 1000, shield: source.shield,
    status: [...(source.statuses ?? []), ...(enemy.statuses ?? [])].find(effect => ['atkDown','atkUp'].includes(effect.id))?.magnitude };
}

it.each(CONFIG.heroes.map(h => h.id))('%s strengthens its signature on impact at each rank', id => {
  const base = cast(id, 0);
  expect(Object.values(base).some(value => (value ?? 0) > 0)).toBe(true);
  for (let rank = 1; rank <= 4; rank++) {
    const actual = cast(id, rank);
    for (const key of ['damage', 'healing', 'shield', 'status'] as const) {
      if (base[key]) expect(actual[key]).toBeCloseTo(base[key] * (1 + rank / 10), 5);
    }
  }
});

it('settles trained Hexes clears inside the 20–40 second farm band', () => {
  const state = createState(1);
  state.highestCleared = 20; state.progress = { kind: 'COMPLETE', stage: 20 };
  for (const hero of state.roster) Object.assign(hero, { evolve: 6, stones: 0, level: 35, skillRank: 4 });
  for (let floor = 1; floor <= 10; floor++) {
    input(state, { type: 'pinHall', hall: 'hexes', floor });
    step(state, ticksForSeconds(40));
    const duration = state.halls.best.hexes[floor - 1]!;
    expect(duration).toBeGreaterThanOrEqual(20);
    expect(duration).toBeLessThanOrEqual(40);
  }
});

it('offers a single Tome about once per 8–10 Hexes clears from floor five onward', () => {
  for (const odds of CONFIG.halls.tomeChances.slice(4)) {
    expect(odds).toBeGreaterThanOrEqual(1 / 10);
    expect(odds).toBeLessThanOrEqual(1 / 8);
  }
});
