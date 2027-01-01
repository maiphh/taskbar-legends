import { CONFIG, type RuneSlot } from '../config';
import { upgradeCost } from '../core/economy';
import { evolveReason, feedReason } from '../core/hero-progression';
import type { Gear, OwnedHero, Rune, RuneId } from '../core/model';
import { displayPower } from '../core/power';
import { runeScore, runeSlots } from '../core/runes';
import { skillRankReason } from '../core/skill-tomes';
import type { ManagementSnapshot } from './authority';

export type ReadinessState = Pick<
  ManagementSnapshot,
  'highestCleared' | 'gold' | 'materials' | 'roster' | 'partyIds' | 'inventory' | 'runes' | 'pendingChoice'
>;

export interface HeroTabReady {
  items: boolean;
  runes: boolean;
  skills: boolean;
  levelUp: boolean;
  evolve: boolean;
  stats: false;
}

export interface HeroReadiness {
  heroId: string;
  inParty: boolean;
  canEvolve: boolean;
  canLevelUp: boolean;
  canRankSkill: boolean;
  hasBetterGear: boolean;
  hasRuneUpgrade: boolean;
  tabReady: HeroTabReady;
  cardReady: boolean;
  /** Full priority-ordered summary covering all 5 readiness flags. */
  summary: string;
  /** Scoped summary for cards: all 5 flags for party heroes, Evolve only for bench heroes. */
  cardSummary: string;
}

export interface RosterReadiness {
  byHero: Record<string, HeroReadiness>;
  readyCount: number;
  navPip: 'blue' | 'gold' | undefined;
}

const GEAR_SLOTS = ['weapon', 'armor', 'charm'] as const;
const RUNE_SLOTS: readonly RuneSlot[] = [1, 2, 3, 4, 5, 6];
const MAX_RUNE_CANDIDATES_PER_SLOT = 12;

export function formatReadinessSummary(
  hero: Pick<OwnedHero, 'evolve' | 'skillRank'>,
  flags: {
    canEvolve: boolean;
    canRankSkill: boolean;
    canLevelUp: boolean;
    hasBetterGear: boolean;
    hasRuneUpgrade: boolean;
  },
): string {
  const parts: string[] = [];
  if (flags.canEvolve) parts.push(`Evolve E${hero.evolve + 1}`);
  if (flags.canRankSkill) parts.push(`Skill R${(hero.skillRank ?? 0) + 1}`);
  if (flags.canLevelUp) parts.push('Level Up');
  if (flags.hasBetterGear) parts.push('Better Gear');
  if (flags.hasRuneUpgrade) parts.push('Runes');
  return parts.length ? `Ready: ${parts.join(' · ')}` : '';
}

function hasAnyBetterGear(
  state: ReadinessState,
  hero: OwnedHero,
  basePower: number,
  freeGearBySlot: Record<'weapon' | 'armor' | 'charm', Gear[]>,
): boolean {
  for (const slot of GEAR_SLOTS) {
    const candidates = freeGearBySlot[slot];
    if (!candidates.length) continue;
    for (const item of candidates) {
      const draft: OwnedHero = { ...hero, equipment: { ...hero.equipment, [slot]: item.id } };
      if (displayPower(state, draft) > basePower) return true;
    }
  }
  return false;
}

function hasAnyRuneUpgrade(
  state: ReadinessState,
  hero: OwnedHero,
  basePower: number,
  freeRunesBySlot: Record<RuneSlot, Rune[]>,
): boolean {
  if (state.highestCleared < CONFIG.runes.unlockStage) return false;
  const worn = runeSlots(hero);
  for (const slot of RUNE_SLOTS) {
    const candidates = freeRunesBySlot[slot];
    if (!candidates.length) continue;
    if (!worn[slot - 1]) return true;
    for (const candidate of candidates) {
      const nextRunes = [...worn] as NonNullable<OwnedHero['runes']>;
      nextRunes[slot - 1] = candidate.id;
      if (displayPower(state, { ...hero, runes: nextRunes }) > basePower) return true;
    }
  }
  return false;
}

function hasEnhanceableEquippedGear(state: ReadinessState, occupiedGearIds: ReadonlySet<string>): boolean {
  for (const item of state.inventory) {
    if (occupiedGearIds.has(item.id) && item.level < CONFIG.gear.upgrade.maxLevel && upgradeCost(item) <= state.gold) {
      return true;
    }
  }
  return false;
}

function collectOccupiedGearIds(roster: readonly OwnedHero[]): Set<string> {
  const occupied = new Set<string>();
  for (const hero of roster) {
    for (const slot of GEAR_SLOTS) {
      const id = hero.equipment[slot];
      if (id) occupied.add(id);
    }
  }
  return occupied;
}

export function heroesNavPip(
  state: ReadinessState,
  readiness?: Pick<RosterReadiness, 'readyCount'>,
  occupiedGearIds?: ReadonlySet<string>,
): 'blue' | 'gold' | undefined {
  if (state.pendingChoice?.length) return 'blue';
  const resolved = readiness ?? computeRosterReadiness(state);
  if (resolved.readyCount > 0) return 'gold';
  const occupied = occupiedGearIds ?? collectOccupiedGearIds(state.roster);
  if (hasEnhanceableEquippedGear(state, occupied)) return 'gold';
  return undefined;
}

export function computeRosterReadiness(state: ReadinessState): RosterReadiness {
  const partySet = new Set(state.partyIds);
  const occupiedGearIds = collectOccupiedGearIds(state.roster);

  const freeGearBySlot: Record<'weapon' | 'armor' | 'charm', Gear[]> = {
    weapon: [],
    armor: [],
    charm: [],
  };
  for (const item of state.inventory) {
    if (!occupiedGearIds.has(item.id)) freeGearBySlot[item.slot].push(item);
  }

  const occupiedRuneIds = new Set<RuneId>();
  const freeRunesBySlot: Record<RuneSlot, Rune[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  const runesUnlocked = state.highestCleared >= CONFIG.runes.unlockStage;
  if (runesUnlocked && state.runes.length) {
    for (const hero of state.roster) {
      for (const id of runeSlots(hero)) {
        if (id) occupiedRuneIds.add(id);
      }
    }
    for (const rune of state.runes) {
      if (!occupiedRuneIds.has(rune.id)) freeRunesBySlot[rune.slot].push(rune);
    }
    for (const slot of RUNE_SLOTS) {
      const bucket = freeRunesBySlot[slot];
      if (bucket.length > 1) {
        bucket.sort((a, b) => runeScore(b) - runeScore(a) || a.id.localeCompare(b.id));
        if (bucket.length > MAX_RUNE_CANDIDATES_PER_SLOT) bucket.length = MAX_RUNE_CANDIDATES_PER_SLOT;
      }
    }
  }

  const hasFreeGear = freeGearBySlot.weapon.length > 0 || freeGearBySlot.armor.length > 0 || freeGearBySlot.charm.length > 0;
  const hasFreeRunes = runesUnlocked && RUNE_SLOTS.some(slot => freeRunesBySlot[slot].length > 0);
  const maxSkillRank = CONFIG.skillTomes.ranks.length;

  const byHero: Record<string, HeroReadiness> = {};
  let readyCount = 0;

  for (const hero of state.roster) {
    const inParty = partySet.has(hero.id);
    const canEvolve = hero.evolve < 6 && !evolveReason(state, { type: 'evolveHero', heroId: hero.id, rank: hero.evolve + 1 });
    const canLevelUp = !feedReason(state, { type: 'feedRations', heroId: hero.id, mode: 'next' });
    const canRankSkill = (hero.skillRank ?? 0) < maxSkillRank && !skillRankReason(state, { type: 'rankSkill', heroId: hero.id, rank: (hero.skillRank ?? 0) + 1 });

    let hasBetterGear = false;
    let hasRuneUpgrade = false;
    if (hasFreeGear || hasFreeRunes) {
      const basePower = displayPower(state, hero);
      if (hasFreeGear) hasBetterGear = hasAnyBetterGear(state, hero, basePower, freeGearBySlot);
      if (hasFreeRunes) hasRuneUpgrade = hasAnyRuneUpgrade(state, hero, basePower, freeRunesBySlot);
    }

    const tabReady: HeroTabReady = {
      items: hasBetterGear,
      runes: hasRuneUpgrade,
      skills: canRankSkill,
      levelUp: canLevelUp,
      evolve: canEvolve,
      stats: false,
    };

    const cardReady = inParty
      ? canEvolve || canLevelUp || canRankSkill || hasBetterGear || hasRuneUpgrade
      : canEvolve;

    const summary = formatReadinessSummary(hero, {
      canEvolve,
      canRankSkill,
      canLevelUp,
      hasBetterGear,
      hasRuneUpgrade,
    });
    const cardSummary = inParty
      ? summary
      : formatReadinessSummary(hero, {
        canEvolve,
        canRankSkill: false,
        canLevelUp: false,
        hasBetterGear: false,
        hasRuneUpgrade: false,
      });

    if (cardReady) readyCount += 1;

    byHero[hero.id] = {
      heroId: hero.id,
      inParty,
      canEvolve,
      canLevelUp,
      canRankSkill,
      hasBetterGear,
      hasRuneUpgrade,
      tabReady,
      cardReady,
      summary,
      cardSummary,
    };
  }

  const navPip = heroesNavPip(state, { readyCount }, occupiedGearIds);
  return { byHero, readyCount, navPip };
}

/** Cycle within the active filtered & sorted owned hero list. A pinned hero outside the list steps into it. */
export function cycleHeroId(sortedIds: readonly string[], currentId: string, direction: -1 | 1): string | undefined {
  if (!sortedIds.length) return undefined;
  const index = sortedIds.indexOf(currentId);
  if (index < 0) return direction > 0 ? sortedIds[0] : sortedIds[sortedIds.length - 1];
  if (sortedIds.length <= 1) return undefined;
  return sortedIds[(index + direction + sortedIds.length) % sortedIds.length];
}
