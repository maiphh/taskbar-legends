import { CONFIG, stageConfig } from '../config';
import { activeHall, hallLabel, hallStage } from './halls';
import { getPartyHeroDefinition } from './party-definitions';
import type { GameEvent, GameState, HallId } from './model';

export type BattleReportSlot = 0 | 1 | 2;
export type BattleReportOutcome = 'live' | 'clear' | 'loss';

export interface HeroBattleEntry {
  heroId: string;
  slot: BattleReportSlot;
  damageDealt: number;
  critCount: number;
  healing: number;
  shieldAbsorbed: number;
  damageTaken: number;
  skillCasts: number;
  deaths: number;
}

export interface BattleReportTotals {
  damageDealt: number;
  critCount: number;
  healing: number;
  shieldAbsorbed: number;
  damageTaken: number;
  skillCasts: number;
  deaths: number;
}

export interface BattleReportEncounter {
  encounter: number;
  stage: number;
  stageLabel: string;
  hall?: HallId;
  hallFloor?: number;
  outcome: BattleReportOutcome;
  firstClear: boolean;
  durationSeconds: number;
  wave: number;
  totalWaves: number;
  heroes: HeroBattleEntry[];
  totals: BattleReportTotals;
  mvpHeroId: string | null;
}

export interface BattleReportSnapshot {
  live: BattleReportEncounter;
  last: BattleReportEncounter | null;
}

interface MutableEncounter {
  encounter: number;
  stage: number;
  hall?: HallId;
  hallFloor?: number;
  outcome: BattleReportOutcome;
  firstClear: boolean;
  startedTick: number;
  finalDurationSeconds: number | null;
  wave: number;
  totalWaves: number;
  heroes: HeroBattleEntry[];
  byHeroId: Map<string, HeroBattleEntry>;
}

interface HallPinState {
  hall: HallId;
  floor: number;
  activeFloor: number;
}

const HERO_UNIT_PREFIX = 'hero-';

function isHeroUnitId(unitId: string): boolean {
  return unitId.startsWith(HERO_UNIT_PREFIX);
}

function heroIdFromUnitId(unitId: string): string | null {
  return isHeroUnitId(unitId) ? unitId.slice(HERO_UNIT_PREFIX.length) : null;
}

function activeSkillIdForHero(heroId: string): string | null {
  try {
    return getPartyHeroDefinition(heroId).active.id;
  } catch {
    return null;
  }
}

export function battleReportStageLabel(stage: number, hall?: HallId, hallFloor?: number): string {
  if (hall && hallFloor && hallFloor > 0) return hallLabel(hall, hallFloor);
  const info = stageConfig(stage);
  return info.isBoss ? `Boss ${info.id}` : `Stage ${info.id}`;
}

export function formatReportInt(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  return sign + Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatReportCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return formatReportInt(value);
}

export function formatReportDuration(seconds: number): string {
  return `${Math.max(0, seconds).toFixed(1)}s`;
}

function emptyHeroEntry(heroId: string, slot: BattleReportSlot): HeroBattleEntry {
  return {
    heroId,
    slot,
    damageDealt: 0,
    critCount: 0,
    healing: 0,
    shieldAbsorbed: 0,
    damageTaken: 0,
    skillCasts: 0,
    deaths: 0,
  };
}

function clampSlot(index: number): BattleReportSlot {
  return index === 1 ? 1 : index === 2 ? 2 : 0;
}

function computeTotalsAndMvp(heroes: readonly HeroBattleEntry[]): { totals: BattleReportTotals; mvpHeroId: string | null } {
  const totals: BattleReportTotals = {
    damageDealt: 0,
    critCount: 0,
    healing: 0,
    shieldAbsorbed: 0,
    damageTaken: 0,
    skillCasts: 0,
    deaths: 0,
  };
  let mvpHeroId: string | null = null;
  let bestContribution = 0;
  let bestDamage = -1;
  let bestSlot = Number.POSITIVE_INFINITY;

  for (const hero of heroes) {
    totals.damageDealt += hero.damageDealt;
    totals.critCount += hero.critCount;
    totals.healing += hero.healing;
    totals.shieldAbsorbed += hero.shieldAbsorbed;
    totals.damageTaken += hero.damageTaken;
    totals.skillCasts += hero.skillCasts;
    totals.deaths += hero.deaths;

    const contribution = hero.damageDealt + hero.healing + hero.shieldAbsorbed;
    if (contribution <= 0) continue;
    if (
      contribution > bestContribution
      || (contribution === bestContribution && hero.damageDealt > bestDamage)
      || (contribution === bestContribution && hero.damageDealt === bestDamage && hero.slot < bestSlot)
    ) {
      bestContribution = contribution;
      bestDamage = hero.damageDealt;
      bestSlot = hero.slot;
      mvpHeroId = hero.heroId;
    }
  }
  return { totals, mvpHeroId };
}

function freezeEncounter(source: MutableEncounter, currentTick: number): BattleReportEncounter {
  const heroes = [...source.heroes]
    .sort((a, b) => a.slot - b.slot)
    .map(entry => ({ ...entry }));
  const { totals, mvpHeroId } = computeTotalsAndMvp(heroes);
  const durationSeconds = source.finalDurationSeconds !== null
    ? Math.max(0, source.finalDurationSeconds)
    : Math.max(0, (currentTick - source.startedTick) / CONFIG.sim.ticksPerSecond);
  return {
    encounter: source.encounter,
    stage: source.stage,
    stageLabel: battleReportStageLabel(source.stage, source.hall, source.hallFloor),
    ...(source.hall !== undefined && source.hallFloor !== undefined ? { hall: source.hall, hallFloor: source.hallFloor } : {}),
    outcome: source.outcome,
    firstClear: source.firstClear,
    durationSeconds,
    wave: source.wave,
    totalWaves: source.totalWaves,
    heroes,
    totals,
    mvpHeroId,
  };
}

function cloneEncounter(source: BattleReportEncounter): BattleReportEncounter {
  return {
    ...source,
    heroes: source.heroes.map(entry => ({ ...entry })),
    totals: { ...source.totals },
  };
}

function totalWavesFor(stage: number, hall?: HallId, hallFloor?: number): number {
  if (hall && hallFloor && hallFloor > 0) return 1;
  return stageConfig(stage).waves.length;
}

function createMutableEncounter(params: {
  encounter: number;
  stage: number;
  hall?: HallId;
  hallFloor?: number;
  startedTick: number;
  wave: number;
  heroIds: readonly string[];
}): MutableEncounter {
  const heroes: HeroBattleEntry[] = [];
  const byHeroId = new Map<string, HeroBattleEntry>();
  for (let i = 0; i < params.heroIds.length && i < CONFIG.sim.partySize; i += 1) {
    const heroId = params.heroIds[i]!;
    if (byHeroId.has(heroId)) continue;
    const entry = emptyHeroEntry(heroId, clampSlot(i));
    heroes.push(entry);
    byHeroId.set(heroId, entry);
  }
  return {
    encounter: params.encounter,
    stage: params.stage,
    ...(params.hall !== undefined && params.hallFloor !== undefined ? { hall: params.hall, hallFloor: params.hallFloor } : {}),
    outcome: 'live',
    firstClear: false,
    startedTick: params.startedTick,
    finalDurationSeconds: null,
    wave: params.wave,
    totalWaves: totalWavesFor(params.stage, params.hall, params.hallFloor),
    heroes,
    byHeroId,
  };
}

function heroesFromState(state: GameState): string[] {
  if (state.party.length > 0) {
    return [...state.party].sort((a, b) => a.slot - b.slot).map(unit => unit.sourceId);
  }
  return [...state.partyIds];
}

function hallPinFromState(state: GameState): HallPinState | null {
  if (state.progress.kind !== 'HALL') return null;
  return {
    hall: state.progress.hall,
    floor: state.progress.floor,
    activeFloor: state.progress.activeFloor,
  };
}

/**
 * Pure, deterministic encounter aggregator that incrementally consumes `state.events`
 * by `seq` so long fights exceeding the 600-event ring buffer lose zero data.
 */
export class BattleReportTracker {
  private lastSeq = 0;
  private currentTick = 0;
  private encounterCounter = 1;
  private hallPin: HallPinState | null = null;
  private pendingHeroIds: string[] = [];
  private live: MutableEncounter;
  private last: BattleReportEncounter | null = null;

  constructor(initialState?: GameState) {
    this.live = createMutableEncounter({
      encounter: 1,
      stage: 1,
      startedTick: 0,
      wave: 1,
      heroIds: [],
    });
    if (initialState) this.reset(initialState);
  }

  /** Clear prior run history and seed `live` from the provided state. */
  reset(state: GameState): void {
    this.lastSeq = state.eventSeq;
    this.currentTick = state.tick;
    this.encounterCounter = state.encounter;
    this.hallPin = hallPinFromState(state);
    this.pendingHeroIds = [];
    this.last = null;

    const hall = activeHall(state.progress);
    this.live = createMutableEncounter({
      encounter: state.encounter,
      stage: state.progress.stage,
      ...(hall ? { hall: hall.hall, hallFloor: hall.activeFloor } : {}),
      startedTick: state.stageStartedTick,
      wave: state.wave,
      heroIds: heroesFromState(state),
    });
  }

  /** Incrementally consume any unseen events in `state.events`. Read-only on `state`. */
  consume(state: GameState): void {
    if (state.eventSeq < this.lastSeq) {
      this.reset(state);
      return;
    }
    const events = state.events;
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i]!;
      if (event.seq <= this.lastSeq) continue;
      this.processEvent(event, state);
      this.lastSeq = event.seq;
    }
    this.currentTick = state.tick;
    this.hallPin = hallPinFromState(state);
  }

  /** Plain-JSON snapshot safe for structuredClone and Tauri IPC. */
  snapshot(): BattleReportSnapshot {
    return {
      live: freezeEncounter(this.live, this.currentTick),
      last: this.last ? cloneEncounter(this.last) : null,
    };
  }

  private ensureHero(heroId: string, state: GameState): HeroBattleEntry | null {
    const existing = this.live.byHeroId.get(heroId);
    if (existing) return existing;
    const partyUnit = state.party.find(unit => unit.sourceId === heroId);
    const partyIndex = partyUnit ? partyUnit.slot : state.partyIds.indexOf(heroId);
    if (partyIndex < 0 && this.live.heroes.length >= CONFIG.sim.partySize) return null;
    const usedSlots = new Set(this.live.heroes.map(entry => entry.slot));
    let slot = clampSlot(partyIndex >= 0 ? partyIndex : this.live.heroes.length);
    if (usedSlots.has(slot)) {
      for (const candidate of [0, 1, 2] as const) {
        if (!usedSlots.has(candidate)) { slot = candidate; break; }
      }
    }
    const entry = emptyHeroEntry(heroId, slot);
    this.live.heroes.push(entry);
    this.live.byHeroId.set(heroId, entry);
    return entry;
  }

  private resolveHallForStageEvent(stage: number, mode: string, state: GameState, wasSettled: boolean): { hall?: HallId; hallFloor?: number } {
    if (mode !== 'HALL') {
      this.hallPin = null;
      return {};
    }
    const statePin = hallPinFromState(state);
    if (!this.hallPin && statePin) {
      // Entering a Hall via pinHall or stage-20 completion without an explicit pinHall event.
      const offset = CONFIG.halls[statePin.hall].stageOffset;
      const inferredFloor = stage === hallStage(statePin.hall, statePin.floor)
        ? statePin.floor
        : stage > offset && stage <= offset + statePin.floor
          ? stage - offset
          : statePin.activeFloor;
      this.hallPin = { hall: statePin.hall, floor: statePin.floor, activeFloor: inferredFloor };
    } else if (this.hallPin && statePin) {
      const switchedPin = this.hallPin.hall !== statePin.hall || this.hallPin.floor !== statePin.floor;
      if (switchedPin) {
        const offset = CONFIG.halls[statePin.hall].stageOffset;
        const inferredFloor = stage === hallStage(statePin.hall, statePin.floor)
          ? statePin.floor
          : stage > offset && stage <= offset + statePin.floor
            ? stage - offset
            : statePin.activeFloor;
        this.hallPin = { hall: statePin.hall, floor: statePin.floor, activeFloor: inferredFloor };
      } else if (this.hallPin.activeFloor > 0 && hallStage(this.hallPin.hall, this.hallPin.activeFloor) !== stage) {
        // Re-pinned to the target floor while stepped down (e.g. activeFloor 1 -> floor 2).
        const offset = CONFIG.halls[this.hallPin.hall].stageOffset;
        if (stage > offset && stage <= offset + this.hallPin.floor) {
          this.hallPin.activeFloor = stage - offset;
        }
      } else if (
        this.hallPin.activeFloor === 0
        && statePin.activeFloor > 0
        && (!wasSettled || (stage !== state.highestCleared && stage === hallStage(this.hallPin.hall, statePin.activeFloor)))
      ) {
        // Reactivated the pinned floor via silent pinHall (mid-fight or during post-fallback rest).
        this.hallPin.activeFloor = stage === hallStage(this.hallPin.hall, this.hallPin.floor)
          ? this.hallPin.floor
          : statePin.activeFloor;
      }
    }

    if (this.hallPin && this.hallPin.activeFloor > 0) {
      return { hall: this.hallPin.hall, hallFloor: this.hallPin.activeFloor };
    }
    return {};
  }

  private processEvent(event: GameEvent, state: GameState): void {
    const data = event.data;
    switch (data.type) {
      case 'pinHall': {
        this.hallPin = { hall: data.hall, floor: data.floor, activeFloor: data.floor };
        return;
      }
      case 'unpinHall': {
        this.hallPin = null;
        return;
      }
      case 'retry': {
        if (data.manual && this.hallPin) {
          this.hallPin.activeFloor = this.hallPin.floor;
        }
        return;
      }
      case 'spawn': {
        if (data.side !== 'hero') return;
        const heroId = heroIdFromUnitId(data.unitId);
        if (!heroId) return;
        if (this.pendingHeroIds.length >= CONFIG.sim.partySize) this.pendingHeroIds = [];
        this.pendingHeroIds.push(heroId);
        return;
      }
      case 'stage': {
        const wasSettled = this.live.outcome !== 'live';
        const heroIds = this.pendingHeroIds.length > 0 ? [...this.pendingHeroIds] : heroesFromState(state);
        this.pendingHeroIds = [];
        this.encounterCounter = event.combatEncounter ?? this.encounterCounter + 1;
        const hallInfo = this.resolveHallForStageEvent(data.stage, data.mode, state, wasSettled);
        this.live = createMutableEncounter({
          encounter: this.encounterCounter,
          stage: data.stage,
          ...hallInfo,
          startedTick: event.tick,
          wave: 1,
          heroIds,
        });
        return;
      }
      case 'wave': {
        this.live.wave = data.wave;
        return;
      }
      case 'hit': {
        if (data.side === 'enemy') {
          const attackerHeroId = heroIdFromUnitId(data.attackerId);
          if (attackerHeroId) {
            const hero = this.ensureHero(attackerHeroId, state);
            if (hero) {
              hero.damageDealt += data.damage;
              if (data.crit === true && !data.dot) hero.critCount += 1;
            }
          }
        } else {
          const targetHeroId = heroIdFromUnitId(data.targetId);
          if (targetHeroId) {
            const hero = this.ensureHero(targetHeroId, state);
            if (hero) hero.damageTaken += data.damage;
          }
        }
        return;
      }
      case 'shieldAbsorb': {
        const targetHeroId = heroIdFromUnitId(data.targetId);
        if (targetHeroId) {
          // Incoming damage absorbed by a hero's shield counts toward both damageTaken and provider's shieldAbsorbed.
          const targetHero = this.ensureHero(targetHeroId, state);
          if (targetHero) targetHero.damageTaken += data.amount;

          const providerUnitId = data.providerId ?? data.targetId;
          const providerHeroId = heroIdFromUnitId(providerUnitId);
          if (providerHeroId) {
            const providerHero = this.ensureHero(providerHeroId, state);
            if (providerHero) providerHero.shieldAbsorbed += data.amount;
          }
        } else {
          // Hero attacking an enemy shield counts toward the hero's damageDealt.
          const attackerHeroId = heroIdFromUnitId(data.attackerId);
          if (attackerHeroId) {
            const attackerHero = this.ensureHero(attackerHeroId, state);
            if (attackerHero) attackerHero.damageDealt += data.amount;
          }
        }
        return;
      }
      case 'heal': {
        if (data.amount <= 0) return;
        const sourceHeroId = heroIdFromUnitId(data.sourceId);
        if (!sourceHeroId) return;
        const hero = this.ensureHero(sourceHeroId, state);
        if (hero) hero.healing += data.amount;
        return;
      }
      case 'skill': {
        const heroId = heroIdFromUnitId(data.unitId);
        if (!heroId) return;
        const activeId = activeSkillIdForHero(heroId);
        if (!activeId || data.skill !== activeId) return;
        const hero = this.ensureHero(heroId, state);
        if (hero) hero.skillCasts += 1;
        return;
      }
      case 'death': {
        if (data.side !== 'hero') return;
        const heroId = heroIdFromUnitId(data.unitId);
        if (!heroId) return;
        const hero = this.ensureHero(heroId, state);
        if (hero) hero.deaths = Math.min(1, hero.deaths + 1);
        return;
      }
      case 'clear': {
        this.live.stage = data.stage;
        if (data.hall) {
          this.live.hall = data.hall;
          this.live.hallFloor = Math.max(1, data.stage - CONFIG.halls[data.hall].stageOffset);
          this.live.totalWaves = 1;
        } else {
          delete this.live.hall;
          delete this.live.hallFloor;
          this.live.totalWaves = stageConfig(data.stage).waves.length;
        }
        this.live.outcome = 'clear';
        this.live.firstClear = data.first;
        this.live.finalDurationSeconds = data.durationSeconds;
        this.last = freezeEncounter(this.live, event.tick);
        return;
      }
      case 'loss': {
        this.live.stage = data.stage;
        this.live.outcome = 'loss';
        this.live.firstClear = false;
        this.live.finalDurationSeconds = Math.max(0, (event.tick - this.live.startedTick) / CONFIG.sim.ticksPerSecond);
        this.last = freezeEncounter(this.live, event.tick);
        if (this.live.hall && this.hallPin && this.hallPin.activeFloor > 0) {
          this.hallPin.activeFloor = Math.max(0, this.hallPin.activeFloor - 1);
        }
        return;
      }
      default:
        return;
    }
  }
}
