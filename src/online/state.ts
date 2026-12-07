import type { GameState } from '../core/model';
import { CONFIG, stageConfig } from '../config';
import type { Items, Wallet } from './protocol';

export function minimumClearSeconds(stage: number): number { return Math.max(3, Math.min(20, stageConfig(stage).waves.length * CONFIG.sim.waveGapSec + 3)); }
/** Prevent a client farm proof from turning a few server seconds into unbounded offline clears. */
export function clampFarmProofs(state: GameState): void {
  for (const proof of state.farmProofs ?? []) {
    const floor = minimumClearSeconds(proof.stage);
    proof.nativeSeconds = proof.nativeSeconds.map(seconds => Math.max(seconds, floor));
    proof.wallSeconds = proof.wallSeconds.map(seconds => Math.max(seconds, floor));
  }
}
export const walletKeys = ['gold', 'tickets', 'eliteTickets', 'shards'] as const;
export const rationKeys = ['basic', 'fine', 'rich'] as const;
export const materialKeys = ['tomes', 'ration_basic', 'ration_fine', 'ration_rich'] as const;
const rationOf = (currency: string) => /^ration_(basic|fine|rich)$/.exec(currency)?.[1] as typeof rationKeys[number] | undefined;
export function currencyBalance(state: GameState, currency: string): number {
  if (currency === 'tomes') return state.materials.tomes;
  const ration = rationOf(currency);
  if (ration) return state.materials.rations[ration];
  if (walletKeys.includes(currency as typeof walletKeys[number])) return state[currency as typeof walletKeys[number]];
  throw new Error(`Unknown currency: ${currency}`);
}
export function setCurrencyBalance(state: GameState, currency: string, balance: number): void {
  const ration = rationOf(currency);
  if (currency === 'tomes') state.materials.tomes = balance;
  else if (ration) state.materials.rations[ration] = balance;
  else if (walletKeys.includes(currency as typeof walletKeys[number])) (state as unknown as Record<string, unknown>)[currency] = balance;
  else throw new Error(`Unknown currency: ${currency}`);
}
export const serverStateKeys = ['seed', 'rng', 'enhanceRng', 'runeRng', 'runeEnhanceRng', 'gold', 'tickets', 'eliteTickets', 'shards', 'inventory', 'runes', 'nextGearId', 'nextRuneId', 'pity', 'pityLegendary', 'pityNewHero', 'elite', 'highestCleared', 'gearSinceLegendary', 'gearLegendaryFound', 'farmChestDry', 'offlineTicketFrac', 'offlineAccrual', 'pendingChoice', 'economyRevision', 'materials', 'halls', 'altar'] as const satisfies readonly (keyof GameState)[];
export function walletOf(state: GameState): Wallet { return { gold: state.gold, tickets: state.tickets, eliteTickets: state.eliteTickets, shards: state.shards, materials: structuredClone(state.materials) }; }
export function itemsOf(state: GameState): Items { return { gear: state.inventory, runes: state.runes }; }
/** The client may send a full valid GameState, but server fields, hero ownership, evolve rank and Stones come from the current server state. */
export function mergeClientSnapshot(server: GameState, client: GameState): GameState {
  const next = structuredClone(client);
  for (const key of serverStateKeys) (next as unknown as Record<string, unknown>)[key] = structuredClone(server[key]);
  const byId = new Map(client.roster.map(hero => [hero.id, hero]));
  next.roster = server.roster.map(hero => {
    const incoming = byId.get(hero.id);
    // Evolve rank and per-hero Stones are server-authoritative: only server duplicates, evolve_hero and the save import change them.
    // Skill rank spends Tomes and gold, so it is also a server command (skill_rank).
    return incoming ? { ...hero, level: incoming.level, xp: incoming.xp,
      partyLocked: incoming.partyLocked, equipment: incoming.equipment, runes: incoming.runes } : structuredClone(hero);
  });
  next.partyIds = client.partyIds.every(id => next.roster.some(hero => hero.id === id)) ? client.partyIds : server.partyIds;
  next.highestCleared = server.highestCleared;
  // A stage claim updates progress separately. This prevents a snapshot from skipping the campaign.
  next.progress = server.progress;
  clampFarmProofs(next);
  // Validate the fully merged state after commands: a same-request stage claim can legalize a new farm proof.
  return next;
}
