import { getPartyHeroDefinition } from '../core/party-definitions';
import { advanceTurnMeter, spendTurn, type GaugeUnit } from '../core/turn/action-bar';

export type PartyPreset = 'balanced' | 'fastFarm' | 'bossSustain';
export type PartySlotIndex = 0 | 1 | 2;

export interface PartyTurnOrderEntry {
  id: string;
  slot: PartySlotIndex;
  spd: number;
  rank: 1 | 2 | 3;
}

export interface FormationSwapPreviewInput {
  partyIds: readonly string[];
  ownedIds: readonly string[];
  candidateId: string;
  targetSlot: number;
  preset?: PartyPreset;
  powerByHeroId: Readonly<Record<string, number>>;
  spdByHeroId: Readonly<Record<string, number>>;
}

export interface FormationSwapPreview {
  kind: 'same-slot' | 'swap' | 'replace';
  canAssign: boolean;
  candidateId: string;
  incumbentId: string;
  targetSlot: PartySlotIndex;
  sourceSlot: PartySlotIndex | null;
  nextPartyIds: string[];
  powerDelta: number;
  candidateSpd: number;
  incumbentSpd: number;
  spdDelta: number;
  turnOrderChanged: boolean;
  beforeTurnOrder: PartyTurnOrderEntry[];
  afterTurnOrder: PartyTurnOrderEntry[];
  droppedRoles: string[];
  coveredRoles: string[];
}

/** Resolve a deliberate manual formation drop. Returns null for an invalid or unchanged drop. */
export function formationDrop(partyIds: readonly string[], ownedIds: readonly string[], heroId: string, targetSlot: number): string[] | null {
  if (partyIds.length !== 3 || new Set(partyIds).size !== 3 || partyIds.some(id => !ownedIds.includes(id))) return null;
  if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= 3 || !ownedIds.includes(heroId)) return null;
  if (partyIds[targetSlot] === heroId) return null;
  const next = [...partyIds], sourceSlot = next.indexOf(heroId);
  if (sourceSlot >= 0) [next[sourceSlot], next[targetSlot]] = [next[targetSlot]!, next[sourceSlot]!];
  else next[targetSlot] = heroId;
  return new Set(next).size === 3 && next.every(id => ownedIds.includes(id)) ? next : null;
}

/** Return missing role-coverage labels for the active formation preset. */
export function formationMissingRoles(partyIds: readonly string[], preset: PartyPreset = 'balanced'): string[] {
  const definitions = partyIds.map(id => getPartyHeroDefinition(id));
  const missing = preset === 'fastFarm'
    ? [
        !definitions.some(value => value.tags.includes('aoe') && value.role === 'dps') && 'AoE damage',
        !definitions.some(value => value.role === 'dps' && !value.tags.includes('aoe')) && 'single target damage',
        !definitions.some(value => value.role === 'tank') && 'tank',
      ]
    : preset === 'bossSustain'
      ? [
          !definitions.some(value => value.role === 'tank') && 'tank',
          !definitions.some(value => value.role === 'dps' && !value.tags.includes('aoe')) && 'single target damage',
          !definitions.some(value => value.tags.includes('healer')) && 'healer',
        ]
      : [
          !definitions.some(value => value.role === 'tank') && 'tank',
          !definitions.some(value => value.role === 'dps') && 'damage',
          !definitions.some(value => value.role === 'support') && 'support',
        ];
  return missing.filter((value): value is string => Boolean(value));
}

/** Compute the party's opening turn order using combat gauge stepping and tie-breaking (gauge desc -> spd desc -> slot asc). */
export function partyOpeningTurnOrder(
  partyIds: readonly string[],
  spdByHeroId: Readonly<Record<string, number>>,
): PartyTurnOrderEntry[] {
  const units: GaugeUnit[] = partyIds.slice(0, 3).map((id, index) => ({
    id,
    side: 'party',
    slot: index,
    gauge: 0,
    spd: Math.max(1, spdByHeroId[id] ?? 1),
    hp: 1,
    statuses: [],
  }));
  const order: PartyTurnOrderEntry[] = [];
  const seen = new Set<number>();
  const maxSteps = 20000;
  for (let step = 0; step < maxSteps && order.length < units.length; step += 1) {
    const actor = advanceTurnMeter(units);
    if (!actor) continue;
    if (!seen.has(actor.slot)) {
      seen.add(actor.slot);
      order.push({
        id: actor.id,
        slot: actor.slot as PartySlotIndex,
        spd: actor.spd,
        rank: (order.length + 1) as 1 | 2 | 3,
      });
    }
    spendTurn(actor);
  }
  return order;
}

/** Identify which formation slots differ from the currently deployed combat party. */
export function pendingFormationSlots(
  partyIds: readonly string[],
  deployedPartyIds?: readonly string[] | null,
): [boolean, boolean, boolean] {
  if (!deployedPartyIds || deployedPartyIds.length === 0) return [false, false, false];
  return [
    deployedPartyIds[0] !== partyIds[0],
    deployedPartyIds[1] !== partyIds[1],
    deployedPartyIds[2] !== partyIds[2],
  ];
}

/** Preview assigning or swapping `candidateId` into `targetSlot` without mutating state. */
export function formationSwapPreview(input: FormationSwapPreviewInput): FormationSwapPreview | null {
  const { partyIds, ownedIds, candidateId, targetSlot, preset = 'balanced', powerByHeroId, spdByHeroId } = input;
  if (partyIds.length !== 3 || new Set(partyIds).size !== 3 || partyIds.some(id => !ownedIds.includes(id))) return null;
  if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= 3 || !ownedIds.includes(candidateId)) return null;

  const slot = targetSlot as PartySlotIndex;
  const incumbentId = partyIds[slot]!;
  const candidateSpd = Math.max(1, spdByHeroId[candidateId] ?? 1);
  const incumbentSpd = Math.max(1, spdByHeroId[incumbentId] ?? 1);
  const beforeTurnOrder = partyOpeningTurnOrder(partyIds, spdByHeroId);

  if (incumbentId === candidateId) {
    return {
      kind: 'same-slot',
      canAssign: false,
      candidateId,
      incumbentId,
      targetSlot: slot,
      sourceSlot: slot,
      nextPartyIds: [...partyIds],
      powerDelta: 0,
      candidateSpd,
      incumbentSpd,
      spdDelta: 0,
      turnOrderChanged: false,
      beforeTurnOrder,
      afterTurnOrder: beforeTurnOrder,
      droppedRoles: [],
      coveredRoles: [],
    };
  }

  const nextPartyIds = formationDrop(partyIds, ownedIds, candidateId, slot);
  if (!nextPartyIds) return null;

  const sourceIndex = partyIds.indexOf(candidateId);
  const afterTurnOrder = partyOpeningTurnOrder(nextPartyIds, spdByHeroId);

  if (sourceIndex >= 0) {
    const turnOrderChanged = beforeTurnOrder.some((entry, index) => afterTurnOrder[index]?.id !== entry.id);
    return {
      kind: 'swap',
      canAssign: true,
      candidateId,
      incumbentId,
      targetSlot: slot,
      sourceSlot: sourceIndex as PartySlotIndex,
      nextPartyIds,
      powerDelta: 0,
      candidateSpd,
      incumbentSpd,
      spdDelta: 0,
      turnOrderChanged,
      beforeTurnOrder,
      afterTurnOrder,
      droppedRoles: [],
      coveredRoles: [],
    };
  }

  let currentMissing: string[];
  let nextMissing: string[];
  try {
    currentMissing = formationMissingRoles(partyIds, preset);
    nextMissing = formationMissingRoles(nextPartyIds, preset);
  } catch {
    return null;
  }

  const droppedRoles = nextMissing.filter(role => !currentMissing.includes(role));
  const coveredRoles = currentMissing.filter(role => !nextMissing.includes(role));
  const turnOrderChanged = beforeTurnOrder.some((entry, index) => afterTurnOrder[index]?.slot !== entry.slot);
  const candidatePower = powerByHeroId[candidateId] ?? 0;
  const incumbentPower = powerByHeroId[incumbentId] ?? 0;

  return {
    kind: 'replace',
    canAssign: true,
    candidateId,
    incumbentId,
    targetSlot: slot,
    sourceSlot: null,
    nextPartyIds,
    powerDelta: candidatePower - incumbentPower,
    candidateSpd,
    incumbentSpd,
    spdDelta: candidateSpd - incumbentSpd,
    turnOrderChanged,
    beforeTurnOrder,
    afterTurnOrder,
    droppedRoles,
    coveredRoles,
  };
}
