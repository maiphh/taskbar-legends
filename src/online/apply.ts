import { displayPower } from '../core/power';
import { cloneState, parseState } from '../core/model';
import type { GameState } from '../core/model';
import { emit } from '../core/events';
import type { ConflictCard } from './status';

const slots = ['weapon', 'armor', 'charm'] as const;

export function partyPower(state: GameState): number {
  return state.partyIds.reduce((sum, id) => {
    const hero = state.roster.find(value => value.id === id);
    return sum + (hero ? displayPower(state, hero) : 0);
  }, 0);
}

export function conflictCard(state: GameState, revision: number, updatedAt: number, device: string): ConflictCard {
  return { revision, highestStage: state.highestCleared, partyPower: partyPower(state), updatedAt, device };
}

/**
 * Adopt the server state. `replace` uses it as-is (pulls, enhances, conflict resolution).
 * `merge` keeps the live encounter when it is still the one the server echoed, and falls back to the server state if that overlay is not a legal save.
 * New server events (the pull or enhance the menu is waiting on) are appended so their sequence is newer than the pre-request log.
 */
export function applyAuthoritative(local: GameState, remote: GameState, mode: 'merge' | 'replace'): GameState {
  const server = cloneState(remote);
  if (mode === 'replace') return finish(local, server, server);
  const next = cloneState(server);
  if (local.encounter === server.encounter && local.seed === server.seed) {
    next.tick = local.tick;
    next.phase = structuredClone(local.phase);
    next.party = structuredClone(local.party);
    next.enemies = structuredClone(local.enemies);
    next.wave = local.wave;
    next.farmClock = local.farmClock ? structuredClone(local.farmClock) : undefined;
    next.encounterFarmContext = local.encounterFarmContext ? structuredClone(local.encounterFarmContext) : undefined;
    next.partyEffects = local.partyEffects ? structuredClone(local.partyEffects) : undefined;
    next.projectiles = local.projectiles ? structuredClone(local.projectiles) : undefined;
    next.nextProjectileId = local.nextProjectileId;
    next.stageStartedTick = local.stageStartedTick;
    next.quests = structuredClone(local.quests);
    next.partyPreset = local.partyPreset;
    next.roster = server.roster.map(hero => {
      const live = local.roster.find(value => value.id === hero.id);
      if (!live) return hero;
      const equipment = { ...live.equipment };
      for (const slot of slots) {
        const id = equipment[slot];
        if (id && !next.inventory.some(item => item.id === id && item.slot === slot)) equipment[slot] = hero.equipment[slot];
      }
      const worn = [0, 1, 2, 3, 4, 5].map(index => {
        const id = live.runes?.[index] ?? null;
        return id && next.runes.some(rune => rune.id === id && rune.slot === index + 1) ? id : null;
      });
      const runes = [worn[0] ?? null, worn[1] ?? null, worn[2] ?? null, worn[3] ?? null, worn[4] ?? null, worn[5] ?? null] as NonNullable<typeof hero.runes>;
      return { ...hero, level: live.level, xp: live.xp, stars: live.stars, skillRank: live.skillRank, anointRank: live.anointRank, partyLocked: live.partyLocked, pendingStars: live.pendingStars, equipment, runes };
    });
    if (local.partyIds.every(id => next.roster.some(hero => hero.id === id))) next.partyIds = [...local.partyIds];
  }
  try { return finish(local, next, server); }
  catch { return finish(local, server, server); }
}

function finish(local: GameState, next: GameState, server: GameState): GameState {
  next.events = structuredClone(local.events);
  next.eventSeq = local.eventSeq;
  next.eventCounts = structuredClone(local.eventCounts);
  // Server rolls (pulls, enhances, confirmed drops) must land even when combat advanced the local sequence during the request.
  const seen = new Set(local.events.map(event => JSON.stringify(event.data)));
  for (const event of server.events) {
    const key = JSON.stringify(event.data);
    if (seen.has(key)) continue;
    emit(next, event.data);
    seen.add(key);
  }
  return parseState(next);
}
