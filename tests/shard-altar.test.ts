import { expect, it } from 'vitest';
import { altarOfferSchema, CONFIG } from '../src/config';
import { blankEquipment, pull } from '../src/core/economy';
import { createState, input } from '../src/core/game';
import { decodeSave, encodeSave } from '../src/core/save';
import { altarReason, altarShelf, applyAltarAction } from '../src/core/shard-altar';
import { ManagementAuthority } from '../src/management/authority';

function fullRoster(seed: number, evolve = 0) {
  const state = createState(seed, { starterGear: false });
  state.roster = CONFIG.heroes.map(hero => ({ id: hero.id, evolve, stones: 0, level: 1, xp: 0, equipment: blankEquipment() }));
  return state;
}

it('pays one rarity award per released hero and protects gear, presets, formation and active fighters', () => {
  const state = fullRoster(13);
  const protectedId = state.partyIds[0]!;
  const bench = state.roster.filter(h => !state.partyIds.includes(h.id));
  const equipped = createState(13);
  const equippedHero = equipped.roster.find(h => Object.values(h.equipment).some(Boolean))!;
  equipped.partyIds = bench.slice(0, 3).map(h => h.id);
  expect(altarReason(equipped, [], altarShelf(equipped, 0), { type: 'releaseHero', heroId: equippedHero.id })).toMatch(/Unequip/);
  expect(applyAltarAction(state, { type: 'releaseHero', heroId: protectedId })).toBe(false);
  state.partyIds[0] = bench[0]!.id;
  expect(applyAltarAction(state, { type: 'releaseHero', heroId: protectedId })).toBe(false);
  state.partyIds[0] = protectedId;
  const yields = { common: [10, 0], rare: [25, 0], epic: [50, 1], legendary: [80, 2] } as const;
  for (const [rarity, [shards, tomes]] of Object.entries(yields)) {
    const hero = bench.find(h => CONFIG.heroes.some(def => def.id === h.id && def.rarity === rarity))!;
    hero.partyLocked = true;
    const release = { type: 'releaseHero' as const, heroId: hero.id };
    expect(applyAltarAction(state, release)).toBe(false);
    hero.partyLocked = false;
    hero.stones = 2;
    const before = [state.shards, state.materials.tomes] as const;
    input(state, release);
    expect(state.roster).not.toContain(hero);
    expect([state.shards - before[0], state.materials.tomes - before[1]]).toEqual([shards, tomes]);
    expect(applyAltarAction(state, release)).toBe(false);
  }
});

it('converts fully Anointed overflow to shards without consuming another draw or awarding release Tomes', () => {
  const max = fullRoster(4, 6), lower = fullRoster(4, 5);
  max.tickets = lower.tickets = 160;
  let total = 0;
  while (max.tickets) {
    pull(max); pull(lower);
    const event = max.events.at(-1)!.data;
    if (event.type !== 'pull') throw Error('Missing receipt');
    if (event.rarity === 'common' || event.rarity === 'rare') expect(event.reward).toBe('essence');
    else { expect(event.reward).toBe('shards'); total += CONFIG.shardAltar.releaseShards[event.rarity]; }
    expect(max.shards).toBe(total);
  }
  expect(max.rng).toBe(lower.rng);
  expect(max.materials.tomes).toBe(0);
  expect(lower.roster.some(hero => hero.stones > 0)).toBe(true);
});

it('rotates unique daily offers on an isolated stream, with bounded coverage across seeds and days', () => {
  const counts = { rationBasic: 0, rationFine: 0, tome: 0, ticket: 0 };
  const state = createState(9), rng = state.rng;
  const shelves = new Set<string>();
  for (let day = 0; day < 100; day++) {
    for (let seed = 1; seed <= 10; seed++) {
      const ids = altarShelf({ ...state, seed }, day).offers.map(row => row.id);
      expect(new Set(ids).size).toBe(3);
      ids.forEach(id => counts[id]++);
      shelves.add(JSON.stringify(ids));
    }
  }
  expect(shelves.size).toBe(24);
  for (const count of Object.values(counts)) expect(count).toBeGreaterThan(690);
  expect(state.rng).toBe(rng);
});

it('charges exact dual prices, grants one unit, and refuses unavailable or sold stock without side effects', () => {
  const prices = { rationBasic: [30, 2000], rationFine: [80, 8000], tome: [80, 15000], ticket: [120, 20000] } as const;
  for (const offer of altarOfferSchema.options) {
    const state = createState(31);
    let day = 0;
    while (altarShelf(state, day).offers.every(row => row.id !== offer)) day++;
    const action = { type: 'buyAltar' as const, day, refresh: 0, offer };
    const [shards, gold] = prices[offer];
    state.shards = shards - 1; state.gold = gold;
    expect(applyAltarAction(state, action)).toBe(false);
    state.shards++; state.gold--;
    expect(applyAltarAction(state, action)).toBe(false);
    state.gold++;
    const tickets = state.tickets;
    input(state, action);
    expect([state.shards, state.gold, state.materials.rations.basic, state.materials.rations.fine, state.materials.tomes, state.tickets - tickets])
      .toEqual([0, 0, 10 * +(offer === 'rationBasic'), 5 * +(offer === 'rationFine'), +(offer === 'tome'), +(offer === 'ticket')]);
    state.shards = shards; state.gold = gold;
    const before = structuredClone(state);
    input(state, action);
    const missing = altarOfferSchema.options.find(id => altarShelf(state, day).offers.every(row => row.id !== id))!;
    input(state, { ...action, offer: missing });
    expect(state).toEqual(before);
  }
});

it('migrates the 1.8 wallet and persists refresh, shards and stock through save and UTC rollover', () => {
  const state = createState(3);
  state.gold = 4999;
  const old = encodeSave({ state, savedAtMs: 0, remainderMs: 0 });
  old.state.balance = '1.8.0';
  const migrated = decodeSave({ ...old, wallet: { gold: old.wallet.gold, tickets: old.wallet.tickets } }).state;
  expect(migrated).toEqual(state);
  const refresh = { type: 'refreshAltar' as const, day: 4, refresh: 0 };
  expect(applyAltarAction(migrated, refresh)).toBe(false);
  migrated.gold++; migrated.shards = 500;
  const first = altarShelf(migrated, 4);
  input(migrated, refresh);
  expect(migrated.gold).toBe(0);
  const reroll = altarShelf(migrated, 4);
  expect(reroll.offers.some(row => first.offers.every(old => old.id !== row.id))).toBe(true);
  const offer = reroll.offers[0]!;
  migrated.gold = offer.gold;
  input(migrated, { type: 'buyAltar', day: 4, refresh: 1, offer: offer.id });
  const saved = encodeSave({ state: migrated, savedAtMs: 0, remainderMs: 0 });
  expect(saved.wallet.shards).toBe(500 - offer.shards);
  const loaded = decodeSave(saved).state;
  expect(altarShelf(loaded, 3)).toEqual(altarShelf(loaded, 4));
  expect(altarShelf(loaded, 4).offers[0]!.stock).toBe(0);
  expect(altarShelf(loaded, 5)).toMatchObject({ refresh: 0, offers: Array(3).fill({ stock: 1 }) });
});

it('rejects a stale confirmation across UTC midnight and applies a replayed spend once', () => {
  const state = createState(7); state.gold = 20000;
  let day = 100;
  const authority = new ManagementAuthority(state, false, undefined, () => day * 86_400_000);
  const req = { clientId: 'camp', requestId: 'first', expectedRevision: 0, action: { type: 'refreshAltar', day, refresh: 0 } };
  day++;
  expect(authority.execute(req).reason).toContain('changed');
  const fresh = { ...req, requestId: 'second', action: { ...req.action, day } };
  const reply = authority.execute(fresh);
  expect(reply.accepted).toBe(true);
  expect(authority.execute(fresh)).toEqual(reply);
  expect(authority.execute({ ...fresh, requestId: 'third', expectedRevision: 1 }).accepted).toBe(false);
  expect(authority.getState().gold).toBe(15000);
});
