import { expect, it } from 'vitest';
import { CONFIG, heroConfig } from '../src/config';
import { blankEquipment, heroStats, pull } from '../src/core/economy';
import { createState, input } from '../src/core/game';
import { applyHeroRite, recipe, type Star } from '../src/core/hero-progression';
import type { HeroRite } from '../src/core/model';
import { decodeSave, encodeSave } from '../src/core/save';
import { ManagementAuthority } from '../src/management/authority';

function action(rite: HeroRite['rite'], step: number, acolytes = 0, heroFood: string[] = []): HeroRite {
  return { type: 'heroRite', rite, step, ...(rite === 'merge' ? {} : { heroId: 'mw2' }), acolytes, heroFood };
}

it('charges every star and merge step exactly once, including mixed same-star food', () => {
  const state = createState(10), hero = state.roster.find(h => h.id === 'mw2')!;
  for (const step of [1, 2, 3, 4, 5] as const) {
    const gold = [1000, 4000, 12000, 40000, 120000][step - 1]!;
    expect(recipe('copy', step)).toEqual({ gold: gold / 2, food: 0, star: step });
    const merge = [200, 800, 3000, 10000, 30000][step - 1]!;
    state.gold = gold + merge;
    state.materials.acolytes[step] = step + 1;
    const spare = state.roster.find(h => h.id === 'hu1') ?? { id: 'hu1', level: 1, xp: 0, stars: step, equipment: blankEquipment() };
    if (!state.roster.includes(spare)) state.roster.push(spare);
    spare.stars = step;
    const prior = state.materials.acolytes[(step + 1) as Star];
    input(state, action('merge', step, 1, [spare.id]));
    expect(state.roster).not.toContain(spare);
    expect(state.materials.acolytes[(step + 1) as Star]).toBe(prior + 1);
    expect(state.gold).toBe(gold);
    input(state, action('food', step, step));
    expect([hero.stars, state.gold, state.materials.acolytes[step]]).toEqual([step + 1, 0, 0]);
  }
});

it('banks pulls through the cap regardless of wallet, redeems at half price, and pays overflow gold', () => {
  const state = createState(19);
  state.tickets = 2000;
  const hero = state.roster[0]!;
  let overflow = false;
  for (let i = 0; i < 2000; i++) {
    const before = state.gold;
    pull(state);
    const result = state.events.at(-1)!.data;
    if (result.type === 'pull' && result.heroId === hero.id && result.reward === 'gold') {
      expect(state.gold - before).toBe(Math.round(CONFIG.runtime.duplicateGold * CONFIG.rarity.statMult[heroConfig(hero.id).rarity]));
      overflow = true;
      break;
    }
  }
  expect(overflow).toBe(true);
  expect([hero.stars, hero.pendingStars]).toEqual([1, 5]);
  const rng = state.rng;
  for (const cost of [500, 2000, 6000, 20000, 60000]) {
    state.gold = cost - 1;
    const request = { ...action('copy', hero.stars), heroId: hero.id };
    const before = structuredClone(state);
    expect(applyHeroRite(state, request)).toBe(false);
    expect(state).toEqual(before);
    state.gold++;
    expect(applyHeroRite(state, request)).toBe(true);
    expect(state.gold).toBe(0);
  }
  expect([hero.stars, hero.pendingStars, state.rng]).toEqual([6, 0, rng]);
});

it('rejects protected, mismatched, duplicate and self ingredients atomically', () => {
  const state = createState(3), hero = state.roster.find(h => h.id === 'mw2')!;
  hero.stars = 2; state.gold = 4000; state.materials.acolytes[2] = 2;
  for (const id of ['mk2', 'hk2', 'mh1', 'mh2']) state.roster.push({ id, level: 1, xp: 0, stars: 2, equipment: blankEquipment() });
  const spare = state.roster.find(h => h.id === 'hu1')!;
  spare.stars = 2;
  const geared = state.roster.find(h => h.id === 'mh2')!;
  geared.equipment.weapon = state.inventory.find(g => g.slot === 'weapon')!.id;
  state.roster.find(h => h.id === 'mh1')!.partyLocked = true;
  // mw1 is still fighting after replacement; wiz is in the next formation.
  state.partyIds[1] = 'wiz';
  for (const id of ['mw1', 'wiz']) state.roster.find(h => h.id === id)!.stars = 2;
  for (const ids of [['mk2'], ['hk2'], ['mh2'], ['mh1'], ['mw1'], ['wiz'], ['mw2'], ['hu1', 'hu1'], ['missing']]) {
    const before = structuredClone(state);
    expect(applyHeroRite(state, action('food', 2, 2 - ids.length, ids))).toBe(false);
    expect(state).toEqual(before);
  }
  spare.stars = 1;
  expect(applyHeroRite(state, action('food', 2, 1, [spare.id]))).toBe(false);
  spare.stars = 2;
  hero.pendingStars = 1;
  expect(applyHeroRite(state, action('food', 2, 1, [spare.id]))).toBe(false);
  hero.pendingStars = 0;
  expect(applyHeroRite(state, action('food', 2, 1, [spare.id]))).toBe(true);
  expect(state.roster).not.toContain(spare);
});

it('requires 6★ and pure Acolytes for Anoint I–III and adds eight stat points per rank to star growth', () => {
  const state = createState(1, { starterGear: false }), hero = state.roster.find(h => h.id === 'mw2')!;
  state.gold = 2350000; state.materials.acolytes[6] = 25;
  expect(applyHeroRite(state, action('anoint', 1, 5))).toBe(false);
  hero.stars = 6;
  expect(applyHeroRite(state, action('anoint', 2, 8))).toBe(false);
  expect(applyHeroRite(state, action('anoint', 1, 4, ['hu1']))).toBe(false);
  const base = heroStats(state, hero);
  for (const [i, count] of [5, 8, 12].entries()) {
    const request = action('anoint', i + 1, count), before = state.gold;
    input(state, request);
    expect(before - state.gold).toBe([250000, 600000, 1500000][i]);
    expect(hero.anointRank).toBe(i + 1);
    expect(applyHeroRite(state, request)).toBe(false);
    for (const key of ['maxHp', 'atk', 'def'] as const) {
      expect(Math.abs(heroStats(state, hero)[key] - base[key] * (1.6 + 0.08 * (i + 1)) / 1.6)).toBeLessThan(1.2);
    }
  }
  expect([state.gold, state.materials.acolytes[6]]).toEqual([0, 0]);
  expect(applyHeroRite(state, action('anoint', 4))).toBe(false);
});

it('loads a pre-tax hall save and persists banked steps, ranks and inventory', () => {
  const save = encodeSave({ state: createState(1), savedAtMs: 0, remainderMs: 0 });
  save.state.balance = '1.6.0';
  const loaded = decodeSave(save);
  expect(loaded.state.balance).toBe(CONFIG.version);
  expect(loaded.state.roster.every(h => !h.pendingStars && !h.anointRank)).toBe(true);
  loaded.state.roster[0]!.pendingStars = 2;
  Object.assign(loaded.state.roster[1]!, { stars: 6, anointRank: 3 });
  loaded.state.materials.acolytes[5] = 7;
  expect(decodeSave(encodeSave(loaded))).toEqual(loaded);
});

it('revalidates the food and quoted step at confirmation and deduplicates paid commands', () => {
  const state = createState(1);
  state.gold = 1000; state.materials.acolytes[1] = 1;
  const authority = new ManagementAuthority(state);
  const request = { clientId: 'camp', requestId: 'promotion', expectedRevision: 0, action: action('food', 1, 1) };
  state.materials.acolytes[1] = 0;
  expect(authority.execute(request)).toMatchObject({ accepted: false, reason: expect.stringContaining('Acolyte') });
  state.materials.acolytes[1] = 1; request.requestId = 'review-again';
  const paid = authority.execute(request);
  expect(paid.accepted).toBe(true);
  expect(authority.execute(request)).toEqual(paid);
  expect(authority.execute({ ...request, requestId: 'stale-step', expectedRevision: 1 }).accepted).toBe(false);
});
