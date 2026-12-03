import { parseState, type GameState } from '../core/model';
import type { Items, Wallet } from './protocol';

export const walletKeys = ['gold', 'tickets', 'eliteTickets', 'shards'] as const;
export const serverStateKeys = ['seed', 'rng', 'enhanceRng', 'runeRng', 'runeEnhanceRng', 'gold', 'tickets', 'eliteTickets', 'shards', 'inventory', 'runes', 'nextGearId', 'nextRuneId', 'pity', 'pityLegendary', 'pityNewHero', 'elite', 'highestCleared', 'gearSinceLegendary', 'gearLegendaryFound', 'farmChestDry', 'offlineTicketFrac', 'offlineAccrual', 'pendingChoice', 'economyRevision', 'materials', 'halls'] as const satisfies readonly (keyof GameState)[];
export function walletOf(state: GameState): Wallet { return { gold: state.gold, tickets: state.tickets, eliteTickets: state.eliteTickets, shards: state.shards }; }
export function itemsOf(state: GameState): Items { return { gear: state.inventory, runes: state.runes }; }
/** The client may send a full valid GameState, but server fields and hero ownership come from the current server state. */
export function mergeClientSnapshot(server: GameState, client: GameState): GameState {
  const next = structuredClone(client);
  for (const key of serverStateKeys) (next as unknown as Record<string, unknown>)[key] = structuredClone(server[key]);
  const byId = new Map(client.roster.map(hero => [hero.id, hero]));
  next.roster = server.roster.map(hero => {
    const incoming = byId.get(hero.id);
    return incoming ? { ...hero, level: incoming.level, xp: incoming.xp, stars: incoming.stars, skillRank: incoming.skillRank,
      anointRank: incoming.anointRank, partyLocked: incoming.partyLocked, equipment: incoming.equipment, runes: incoming.runes } : structuredClone(hero);
  });
  next.partyIds = client.partyIds.every(id => next.roster.some(hero => hero.id === id)) ? client.partyIds : server.partyIds;
  next.highestCleared = server.highestCleared;
  // A stage claim updates progress separately. This prevents a snapshot from skipping the campaign.
  next.progress = server.progress;
  return parseState(next);
}
