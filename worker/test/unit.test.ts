import { describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { CONFIG } from '../../src/config';
import { pull, enhance } from '../../src/core/economy';
import { applyOffline } from '../../src/core/save';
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
  it('verifies a local JWKS and resolves the same auth subject', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey); jwk.kid = 'test';
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject('same-user').setIssuedAt().setExpirationTime('1h').sign(privateKey);
    const env = { NEON_AUTH_JWKS_JSON: JSON.stringify({ keys: [jwk] }) } as Env;
    expect(await authUser(jwt, env)).toBe('same-user');
    expect(await authUser(jwt, env)).toBe('same-user');
  });
});
