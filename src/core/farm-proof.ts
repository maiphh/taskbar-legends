import { CONFIG, heroConfig } from '../config';
import { heroStats, getOwned } from './economy';
import { activeHall } from './halls';
import type { GameState, HallId } from './model';
import { getPartyEnemyDefinition, partyWaveKinds } from './party-enemies';
import { getPartyHeroDefinitions } from './party-definitions';

export interface FarmHeroProof { id: string; skillRank?: number; maxHp: number; atk: number; def: number; spd?: number; critChance?: number; critDamage?: number }
export interface EncounterFarmContext {
  encounter: number; stage: number; hall?: HallId; startedTick: number; rulesSignature: string; heroes: FarmHeroProof[];
}
export interface StageFarmProof {
  stage: number; hall?: HallId; rulesSignature: string; heroes: FarmHeroProof[]; nativeSeconds: number[]; wallSeconds: number[];
}
export interface OfflineFarmContext {
  stage: number; hall?: HallId; nativeSeconds: number; wallSeconds: number; earned: boolean;
  reason: 'no-earned-clear' | 'formation-or-combat-changed' | null;
}

// Bump when targeting, movement, gauge, timing, statuses, or resolver semantics change outside the fingerprinted data below.
// Offline/farm-proof does not model own-turn statuses; online clear times may shift with statusEffects on.
const PARTY_FARM_RESOLVER_REVISION = 'party-v2-farm-proof-resolver-3';
const enemyIds = ['grunt', 'archer', 'brute', 'boss_ch1', 'boss_ch2', 'assassin', 'bomber'] as const;
function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0');
}
export function currentFarmRulesSignature(hall?: HallId): string {
  const waves = CONFIG.stages.map(value => ({ stage: value.index, isBoss: value.isBoss, waves: value.waves.map((wave, index) => {
    const original = 'enemies' in wave ? wave.enemies : [wave.boss, ...wave.adds];
    return partyWaveKinds(value.index, index + 1, original, value.isBoss);
  }) }));
  const fingerprint = { revision: PARTY_FARM_RESOLVER_REVISION, version: '1.5.0', ...(hall ? { hall: CONFIG.halls[hall], timeoutSec: CONFIG.halls.timeoutSec } : {}), combat: CONFIG.combat, sim: CONFIG.sim,
    enemies: CONFIG.enemies, statusEffects: CONFIG.statusEffects, waves, party: getPartyHeroDefinitions(),
    enemySpecials: enemyIds.map(id => getPartyEnemyDefinition(id)) };
  return `${PARTY_FARM_RESOLVER_REVISION}-${stableHash(JSON.stringify(fingerprint))}`;
}
export const PARTY_FARM_RULES_SIGNATURE = currentFarmRulesSignature();

function proofStats(id: string, stats: { skillRank?: number } & Pick<ReturnType<typeof heroStats>, 'maxHp' | 'atk' | 'def' | 'spd'> & Partial<Pick<ReturnType<typeof heroStats>, 'critChance' | 'critDamage'>>): FarmHeroProof {
  return {
    id,
    ...(stats.skillRank ? { skillRank: stats.skillRank } : {}),
    maxHp: stats.maxHp, atk: stats.atk, def: stats.def, spd: stats.spd,
    ...(stats.critChance !== undefined ? { critChance: stats.critChance } : {}),
    ...(stats.critDamage !== undefined ? { critDamage: stats.critDamage } : {}),
  };
}

/** Capture the freshly spawned permanent formation, before encounter damage or temporary effects can alter it. */
export function captureEncounterFarmContext(state: GameState): EncounterFarmContext {
  if (state.party.length !== CONFIG.sim.partySize) throw new Error('Cannot capture a farm proof without the spawned party');
  const hall = activeHall(state.progress)?.hall;
  return { ...(hall ? { hall } : {}), encounter: state.encounter, stage: state.progress.stage, startedTick: state.stageStartedTick, rulesSignature: currentFarmRulesSignature(hall),
    heroes: [...state.party].sort((a, b) => a.slot - b.slot).map(unit => proofStats(unit.sourceId, { ...unit, spd: unit.spd! })) };
}

function sameStartingFormation(a: StageFarmProof, b: EncounterFarmContext): boolean {
  return a.rulesSignature === b.rulesSignature && JSON.stringify(a.heroes) === JSON.stringify(b.heroes);
}

/** Record only from the matching actual encounter when the game has settled a full successful clear. */
export function recordSettledFarmClear(state: GameState, stage: number, wallSeconds: number, nativeSeconds: number): boolean {
  const context = state.encounterFarmContext;
  if (!context || context.encounter !== state.encounter || context.stage !== stage || context.startedTick !== state.stageStartedTick
    || context.hall !== activeHall(state.progress)?.hall || context.rulesSignature !== currentFarmRulesSignature(context.hall) || !Number.isFinite(wallSeconds) || wallSeconds <= 0
    || !Number.isFinite(nativeSeconds) || nativeSeconds <= 0) return false;
  const proofs = [...(state.farmProofs ?? [])], existing = proofs.find(value => value.stage === stage && value.hall === context.hall);
  if (existing && sameStartingFormation(existing, context)) {
    existing.wallSeconds.push(wallSeconds); existing.nativeSeconds.push(nativeSeconds);
    if (existing.wallSeconds.length > CONFIG.idle.avgFarmClearSecWindow) { existing.wallSeconds.shift(); existing.nativeSeconds.shift(); }
  } else {
    const replacement: StageFarmProof = { stage, ...(context.hall ? { hall: context.hall } : {}), rulesSignature: context.rulesSignature, heroes: structuredClone(context.heroes),
      nativeSeconds: [nativeSeconds], wallSeconds: [wallSeconds] };
    const index = proofs.findIndex(value => value.stage === stage && value.hall === context.hall);
    if (index < 0) proofs.push(replacement); else proofs[index] = replacement;
  }
  state.farmProofs = proofs.sort((a, b) => a.stage - b.stage);
  delete state.encounterFarmContext;
  return true;
}

function compatible(proof: StageFarmProof, state: GameState, signature: string): boolean {
  if (proof.rulesSignature !== signature || proof.heroes.length !== state.partyIds.length) return false;
  for (let index = 0; index < state.partyIds.length; index += 1) {
    const id = state.partyIds[index], stored = proof.heroes[index];
    if (!id || !stored || id !== stored.id) return false;
    const hero = getOwned(state, id), stats = heroStats(state, hero);
    if ((hero.skillRank ?? 0) < (stored.skillRank ?? 0)) return false;
    if (stored.spd === undefined || stats.maxHp < stored.maxHp || stats.atk < stored.atk || stats.def < stored.def || stats.spd < stored.spd
      || stats.critChance < (stored.critChance ?? 0) || stats.critDamage < (stored.critDamage ?? 0)) return false;
  }
  return true;
}

/** Select the highest actually earned compatible proof; old clear metrics are reporting-only, never authority. */
export function offlineFarmContext(state: GameState): OfflineFarmContext {
  const ceiling = Math.max(1, state.highestCleared);
  const pin = activeHall(state.progress);
  const signature = currentFarmRulesSignature();
  const hallSignature = pin ? currentFarmRulesSignature(pin.hall) : null;
  const proofs = [...(state.farmProofs ?? [])].filter(proof =>
    proof.hall ? proof.hall === pin?.hall && proof.stage <= pin.stage : proof.stage <= ceiling)
    .sort((a, b) => Number(!!b.hall) - Number(!!a.hall) || b.stage - a.stage);
  const found = proofs.find(proof => compatible(proof, state, proof.hall ? hallSignature! : signature));
  if (found) {
    const nativeSeconds = found.nativeSeconds.reduce((sum, value) => sum + value, 0) / found.nativeSeconds.length;
    const wallSeconds = found.wallSeconds.reduce((sum, value) => sum + value, 0) / found.wallSeconds.length;
    if (Number.isFinite(nativeSeconds) && nativeSeconds > 0 && Number.isFinite(wallSeconds) && wallSeconds > 0)
      return { stage: found.stage, ...(found.hall ? { hall: found.hall } : {}), nativeSeconds, wallSeconds, earned: true, reason: null };
  }
  const reason = proofs.length ? 'formation-or-combat-changed' : 'no-earned-clear';
  return { stage: 1, nativeSeconds: CONFIG.idle.avgFarmClearSecDefault, wallSeconds: CONFIG.idle.avgFarmClearSecDefault, earned: false, reason };
}

/** Select the highest earned compatible Campaign proof (ignoring hall proofs) for baseline comparisons. */
export function campaignFarmContext(state: GameState): OfflineFarmContext {
  const ceiling = Math.max(1, state.highestCleared);
  const signature = currentFarmRulesSignature();
  const proofs = [...(state.farmProofs ?? [])]
    .filter(proof => !proof.hall && proof.stage <= ceiling)
    .sort((a, b) => b.stage - a.stage);
  const found = proofs.find(proof => compatible(proof, state, signature));
  if (found) {
    const nativeSeconds = found.nativeSeconds.reduce((sum, value) => sum + value, 0) / found.nativeSeconds.length;
    const wallSeconds = found.wallSeconds.reduce((sum, value) => sum + value, 0) / found.wallSeconds.length;
    if (Number.isFinite(nativeSeconds) && nativeSeconds > 0 && Number.isFinite(wallSeconds) && wallSeconds > 0)
      return { stage: found.stage, nativeSeconds, wallSeconds, earned: true, reason: null };
  }
  const reason = proofs.length ? 'formation-or-combat-changed' : 'no-earned-clear';
  return { stage: 1, nativeSeconds: CONFIG.idle.avgFarmClearSecDefault, wallSeconds: CONFIG.idle.avgFarmClearSecDefault, earned: false, reason };
}

/** Only used in tests/reports to validate ids while old signatures remain valid-but-incompatible data. */
export function isKnownFarmHero(id: string): boolean { return CONFIG.heroes.some(hero => hero.id === id) && !!heroConfig(id); }
