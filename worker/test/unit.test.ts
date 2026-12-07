import { describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { CONFIG } from '../../src/config';
import { pull, enhance } from '../../src/core/economy';
import { applyOffline, migrateProgression } from '../../src/core/save';
import { utcDay } from '../../src/core/quests';
import { captureEncounterFarmContext } from '../../src/core/farm-proof';
import { clampFarmProofs, minimumClearSeconds } from '../../src/online/state';
import { addRune, enhanceRune } from '../../src/core/runes';
import type { SyncRequest } from '../../src/online/protocol';
import { authUser, type Env } from '../src/index';
import { MemoryAccount } from '../src/memory';

const request = (commands: SyncRequest['commands'], base_revision = 0, idempotency_key = 'unit-key-0001'): SyncRequest => ({ base_revision, idempotency_key, client_id: 'unit', commands });
const firstGear = (account: MemoryAccount) => account.state.inventory[0]!.id;
describe('server economy', () => {
  it('rejects insufficient funds with no ledger or item writes', () => {
    const account = new MemoryAccount(1); account.state.tickets = 0;
    const before = structuredClone(account.state);
    expect(account.sync(request([{ type: 'pull', ticket: 'normal' }]), 1000)).toEqual({ error: 'insufficient_funds' });
    expect(account.state).toEqual(before); expect(account.ledger).toHaveLength(0); expect(account.revision).toBe(0);
  });
  it('rejects gear enhancement when gold is positive but below its cost', () => {
    const account = new MemoryAccount(4); account.state.gold = 1;
    const before = structuredClone(account.state);
    expect(account.sync(request([{ type: 'gear_enhance', gear_id: firstGear(account) }]), 1000)).toEqual({ error: 'insufficient_funds' });
    expect(account.state).toEqual(before); expect(account.ledger).toHaveLength(0);
  });
  it('returns an identical retry once and rejects key reuse with a changed body', () => {
    const account = new MemoryAccount(7); const input = request([{ type: 'pull', ticket: 'normal' }]);
    const first = account.sync(input, 1000), second = account.sync(input, 2000);
    expect(second).toEqual(first); expect(account.revision).toBe(1); expect(account.ledger.filter(row => row.currency === 'tickets')).toHaveLength(1);
    expect(account.sync(request([{ type: 'pull', ticket: 'elite' }]), 3000)).toEqual({ error: 'idempotency_mismatch' });
  });
  it('returns server state on stale revision', () => {
    const account = new MemoryAccount(3); account.sync(request([], 0), 1000);
    const result = account.sync(request([], 0, 'unit-key-0002'), 2000);
    expect(result).toMatchObject({ error: 'stale_revision', server: { seed: 3 } });
  });
  it('matches the core pull and triggers pity at the configured counter', () => {
    const account = new MemoryAccount(91); account.state.pity = CONFIG.gacha.pity.guaranteeEpicPlusEvery - 1;
    const expected = structuredClone(account.state); pull(expected);
    const result = account.sync(request([{ type: 'pull', ticket: 'normal' }]), 1000);
    expect(result).not.toHaveProperty('error'); expect(account.state.roster).toEqual(expected.roster);
    expect(account.state.pity).toBe(expected.pity); expect(account.state.rng).toBe(expected.rng);
    expect(account.state.events.at(-1)?.data).toMatchObject({ type: 'pull', pity: true });
  });
  it('uses the core gear roll with the server stream', () => {
    const account = new MemoryAccount(13); account.state.gold = 100000;
    const expected = structuredClone(account.state); const gear = firstGear(account);
    enhance(expected, gear);
    account.sync(request([{ type: 'gear_enhance', gear_id: gear }]), 1000);
    expect(account.state.inventory[0]).toEqual(expected.inventory[0]); expect(account.state.enhanceRng).toBe(expected.enhanceRng);
  });
  it('uses the core rune enhancement roll with the server stream', () => {
    const account = new MemoryAccount(29); account.state.gold = 100000;
    const rune = addRune(account.state, 1);
    const expected = structuredClone(account.state); enhanceRune(expected, rune.id);
    const response = account.sync(request([{ type: 'rune_enhance', rune_id: rune.id }]), 1000);
    expect(response).not.toHaveProperty('error');
    expect(account.state.runes[0]).toEqual(expected.runes[0]);
    expect(account.state.runeEnhanceRng).toBe(expected.runeEnhanceRng);
  });
  it('does not accept wallet, item, or RNG edits from a snapshot', () => {
    const account = new MemoryAccount(31);
    const snapshot = structuredClone(account.state);
    snapshot.gold = 999999; snapshot.tickets = 999; snapshot.rng = 1; snapshot.materials.tomes = 999;
    snapshot.inventory[0]!.level = 15;
    const result = account.sync({ ...request([]), snapshot }, 1000);
    expect(result).not.toHaveProperty('error');
    expect(account.state.gold).toBe(0); expect(account.state.tickets).toBe(CONFIG.rewards.startingTickets);
    expect(account.state.inventory[0]!.level).toBe(0); expect(account.state.rng).toBe(31); expect(account.state.materials.tomes).toBe(0);
  });
  it('clamps fabricated subsecond farm proofs to the shared stage floor', () => {
    const account = new MemoryAccount(37);
    const context = captureEncounterFarmContext(account.state);
    account.state.farmProofs = [{ stage: 1, rulesSignature: context.rulesSignature, heroes: context.heroes, nativeSeconds: [0.001], wallSeconds: [0.001] }];
    clampFarmProofs(account.state);
    expect(account.state.farmProofs[0]!.nativeSeconds[0]).toBe(minimumClearSeconds(1));
    expect(account.state.farmProofs[0]!.wallSeconds[0]).toBe(minimumClearSeconds(1));
  });
  it('caps offline rewards at eight hours using server time', () => {
    const account = new MemoryAccount(19, 1000); const expected = structuredClone(account.state);
    const core = applyOffline(expected, 12 * 3600_000);
    const response = account.sync(request([{ type: 'offline_claim' }]), 1000 + 12 * 3600_000);
    expect(response).not.toHaveProperty('error'); expect(core.seconds).toBe(8 * 3600);
    expect(account.state.gold).toBe(expected.gold); expect(account.state.inventory).toEqual(expected.inventory);
  });
  it('bounds stage order, time, and claimed rewards', () => {
    const account = new MemoryAccount(2);
    expect(account.sync(request([{ type: 'stage_claim', stage: 2, clears: 1, gold: 0, xp: 0 }]), 100000)).toEqual({ error: 'invalid_claim' });
    expect(account.sync(request([{ type: 'stage_claim', stage: 1, clears: 1, gold: 0, xp: 0 }]), 1000)).toEqual({ error: 'invalid_claim' });
    expect(account.sync(request([{ type: 'stage_claim', stage: 1, clears: 1, gold: 999999, xp: 0 }]), 100000)).toEqual({ error: 'invalid_claim' });
    expect(account.sync(request([{ type: 'stage_claim', stage: 1, clears: 1, gold: 0, xp: 0 }]), 100000)).not.toHaveProperty('error');
    expect(account.state.highestCleared).toBe(1);
  });
  it('grants a duplicate pull as that hero\'s own Stone on the server, and a snapshot cannot add Stones or ranks', () => {
    const account = new MemoryAccount(5); account.state.tickets = 200;
    let stoneEvent: { heroId: string } | undefined;
    for (let i = 0; i < 60 && !stoneEvent; i++) {
      const response = account.sync(request([{ type: 'pull', ticket: 'normal' }], account.revision, `unit-pull-${String(i).padStart(4, '0')}`), 1000 + i);
      expect(response).not.toHaveProperty('error');
      const data = account.state.events.at(-1)?.data;
      if (data?.type === 'pull' && data.reward === 'stone') stoneEvent = data;
    }
    expect(stoneEvent).toBeDefined();
    const hero = account.state.roster.find(h => h.id === stoneEvent!.heroId)!;
    expect(hero.stones).toBeGreaterThan(0);
    const stones = hero.stones, evolve = hero.evolve;
    const snapshot = structuredClone(account.state);
    for (const owned of snapshot.roster) { owned.stones = 99; owned.evolve = 6; }
    expect(account.sync({ ...request([], account.revision, 'unit-snap-0001'), snapshot }, 5000)).not.toHaveProperty('error');
    const after = account.state.roster.find(h => h.id === hero.id)!;
    expect(after.stones).toBe(stones); expect(after.evolve).toBe(evolve);
  });
  it('evolves on the server for one own Stone plus gold, and refuses without a Stone with no writes', () => {
    const account = new MemoryAccount(6); const hero = account.state.roster[0]!;
    account.state.gold = CONFIG.heroProgression.evolveGold[0]!; hero.stones = 0;
    const before = structuredClone(account.state);
    expect(account.sync(request([{ type: 'evolve_hero', hero_id: hero.id, rank: 1 }]), 1000)).toEqual({ error: 'insufficient_funds' });
    expect(account.state).toEqual(before); expect(account.ledger).toHaveLength(0);
    account.state.roster[0]!.stones = 1;
    const response = account.sync(request([{ type: 'evolve_hero', hero_id: hero.id, rank: 1 }], 0, 'unit-evolve-01'), 2000);
    expect(response).toMatchObject({ results: [{ type: 'evolve_hero', result: { hero_id: hero.id, rank: 1, gold: CONFIG.heroProgression.evolveGold[0], stones_left: 0 } }] });
    expect(account.state.roster[0]!.evolve).toBe(1); expect(account.state.gold).toBe(0);
    expect(account.ledger).toEqual([{ currency: 'gold', delta: -CONFIG.heroProgression.evolveGold[0]! }]);
    expect(account.sync(request([{ type: 'evolve_hero', hero_id: hero.id, rank: 3 }], 1, 'unit-evolve-02'), 3000)).toEqual({ error: 'invalid_command' });
  });
  it('feeds Rations on the server and records them in the ration ledger', () => {
    const account = new MemoryAccount(8); const hero = account.state.roster[0]!;
    account.state.materials.rations = { basic: 3, fine: 0, rich: 0 };
    const level = hero.level;
    const response = account.sync(request([{ type: 'feed_rations', hero_id: hero.id, mode: 'one', size: 'basic' }]), 1000);
    expect(response).not.toHaveProperty('error');
    expect(account.state.materials.rations.basic).toBe(2);
    expect(account.state.roster[0]!.level).toBeGreaterThanOrEqual(level);
    expect(account.ledger).toEqual([{ currency: 'ration_basic', delta: -1 }]);
    account.state.materials.rations = { basic: 0, fine: 0, rich: 0 };
    expect(account.sync(request([{ type: 'feed_rations', hero_id: hero.id, mode: 'next' }], 1, 'unit-feed-02'), 2000)).toEqual({ error: 'insufficient_funds' });
  });
  it('sells Shard Altar ration packs on the server and keeps the shop state server-owned', () => {
    const now = 20_000 * 86_400_000; const day = utcDay(now);
    const account = new MemoryAccount(9); account.state.shards = 1000; account.state.gold = 1_000_000;
    let offer: 'rationBasic' | 'rationFine' | undefined;
    for (const id of ['rationBasic', 'rationFine'] as const) {
      const response = account.sync(request([{ type: 'altar_buy', day, refresh: 0, offer: id }], account.revision, `unit-altar-${id}`), now);
      if (!('error' in response)) { offer = id; break; }
    }
    expect(offer).toBeDefined();
    if (offer) {
      expect(account.state.materials.rations[offer === 'rationBasic' ? 'basic' : 'fine']).toBeGreaterThan(0);
      expect(account.ledger.some(row => row.currency === (offer === 'rationBasic' ? 'ration_basic' : 'ration_fine') && row.delta > 0)).toBe(true);
      const snapshot = structuredClone(account.state); snapshot.altar = { day, refresh: 0, sold: {} };
      account.sync({ ...request([], account.revision, 'unit-altar-snap'), snapshot }, now);
      expect(account.state.altar?.sold[offer]).toBe(1);
    }
    expect(account.sync(request([{ type: 'altar_buy', day: day + 5, refresh: 0, offer: 'tome' }], account.revision, 'unit-altar-late'), now)).toEqual({ error: 'invalid_command' });
  });
  it('credits a walkthrough quest claim on the server and ignores a snapshot gold bump', () => {
    const account = new MemoryAccount(12);
    const startGold = account.state.gold, startBasic = account.state.materials.rations.basic;
    account.state.stats.clears = 1; account.state.quests.step = 1;
    const snapshot = structuredClone(account.state); snapshot.gold = startGold + 999; snapshot.materials.rations.basic = startBasic + 9;
    expect(account.sync({ ...request([], 0, 'unit-quest-snap'), snapshot }, 1000)).not.toHaveProperty('error');
    expect(account.state.gold).toBe(startGold);
    expect(account.state.materials.rations.basic).toBe(startBasic);
    const response = account.sync(request([{ type: 'claim_quest', id: 'battle', day: account.state.quests.day }], 1, 'unit-quest-01'), 2000);
    expect(response).not.toHaveProperty('error');
    expect(account.state.gold).toBe(startGold + 100);
    expect(account.state.materials.rations.basic).toBe(startBasic + 2);
    expect(account.state.quests.claimed).toContain('battle');
    expect(account.ledger).toEqual(expect.arrayContaining([
      { currency: 'gold', delta: 100 },
      { currency: 'ration_basic', delta: 2 },
    ]));
    expect(account.sync(request([{ type: 'claim_quest', id: 'battle', day: account.state.quests.day }], 2, 'unit-quest-02'), 3000)).toEqual({ error: 'invalid_command' });
  });

  it('ranks a skill on the server and ignores a snapshot skill rank', () => {
    const account = new MemoryAccount(11); const hero = account.state.roster[0]!;
    account.state.materials.tomes = CONFIG.skillTomes.tomesPerRank; account.state.gold = CONFIG.skillTomes.ranks[0]!.gold;
    const snapshot = structuredClone(account.state); snapshot.roster[0]!.skillRank = 4;
    expect(account.sync({ ...request([], 0, 'unit-skill-snap'), snapshot }, 1000)).not.toHaveProperty('error');
    expect(account.state.roster[0]!.skillRank ?? 0).toBe(hero.skillRank ?? 0);
    const response = account.sync(request([{ type: 'skill_rank', hero_id: hero.id, rank: (hero.skillRank ?? 0) + 1 }], 1, 'unit-skill-01'), 2000);
    expect(response).not.toHaveProperty('error');
    expect(account.state.roster[0]!.skillRank).toBe((hero.skillRank ?? 0) + 1);
    expect(account.state.materials.tomes).toBe(0); expect(account.state.gold).toBe(0);
    expect(account.ledger).toEqual(expect.arrayContaining([{ currency: 'tomes', delta: -CONFIG.skillTomes.tomesPerRank }, { currency: 'gold', delta: -CONFIG.skillTomes.ranks[0]!.gold }]));
    expect(account.ledger).toHaveLength(2);
  });
  it('upgrades a pre-1.17 save blob: stars to evolve ranks, banked copies to Stones, Acolytes to Rations', () => {
    const account = new MemoryAccount(10);
    const raw = JSON.parse(JSON.stringify(account.state)) as Record<string, unknown> & { roster: Record<string, unknown>[] };
    raw.version = 3;
    raw.roster = raw.roster.map((hero, index) => { const { evolve: _e, stones: _s, ...rest } = hero; void _e; void _s; return { ...rest, stars: index === 0 ? 6 : 1, pendingStars: 2, ...(index === 0 ? { anointRank: 3 } : {}) }; });
    raw.materials = { tomes: 1, acolytes: { 1: 1, 2: 1, 3: 1, 4: 0, 5: 0, 6: 2 }, essence: 7 };
    const upgraded = migrateProgression(raw) as { roster: { evolve: number; stones: number }[]; materials: { rations: { basic: number; fine: number; rich: number } } };
    expect(upgraded.roster[0]).toMatchObject({ evolve: 6, stones: 2 });
    expect(upgraded.roster[1]).toMatchObject({ evolve: 0, stones: 2 });
    expect(upgraded.materials.rations).toEqual({ basic: 4, fine: 1, rich: 2 });
  });
  it('verifies a local JWKS and resolves the same auth subject', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey); jwk.kid = 'test';
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject('same-user').setIssuedAt().setExpirationTime('1h').sign(privateKey);
    const env = { NEON_AUTH_JWKS_JSON: JSON.stringify({ keys: [jwk] }) } as Env;
    expect(await authUser(jwt, env)).toBe('same-user');
    expect(await authUser(jwt, env)).toBe('same-user');
  });
});
