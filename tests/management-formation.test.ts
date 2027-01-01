import { describe, expect, it } from 'vitest';
import { advanceTurnMeter, spendTurn, type GaugeUnit } from '../src/core/turn/action-bar';
import {
  formationDrop,
  formationMissingRoles,
  formationSwapPreview,
  partyOpeningTurnOrder,
  pendingFormationSlots,
} from '../src/management/formation';

describe('manual formation drop semantics', () => {
  const party = ['front', 'middle', 'rear'];
  const owned = [...party, 'bench'];
  it('swaps deployed heroes from slots or roster cards', () => {
    expect(formationDrop(party, owned, 'front', 2)).toEqual(['rear', 'middle', 'front']);
    expect(formationDrop(party, owned, 'rear', 0)).toEqual(['rear', 'middle', 'front']);
  });
  it('replaces a deployed hero with a benched hero and does not mutate inputs', () => {
    expect(formationDrop(party, owned, 'bench', 1)).toEqual(['front', 'bench', 'rear']);
    expect(party).toEqual(['front', 'middle', 'rear']);
  });
  it('returns no change for same-slot, unknown source, bad slot, or invalid current formation', () => {
    expect(formationDrop(party, owned, 'front', 0)).toBeNull();
    expect(formationDrop(party, owned, 'missing', 0)).toBeNull();
    expect(formationDrop(party, owned, 'bench', -1)).toBeNull();
    expect(formationDrop(party, owned, 'bench', 3)).toBeNull();
    expect(formationDrop(['front', 'front', 'rear'], owned, 'bench', 1)).toBeNull();
    expect(formationDrop(['front', 'middle'], owned, 'bench', 1)).toBeNull();
  });
});

describe('partyOpeningTurnOrder', () => {
  it('orders three heroes with distinct SPDs fastest-first', () => {
    const order = partyOpeningTurnOrder(['mw2', 'mw1', 'priest'], { mw2: 90, mw1: 98, priest: 115 });
    expect(order).toEqual([
      { id: 'priest', slot: 2, spd: 115, rank: 1 },
      { id: 'mw1', slot: 1, spd: 98, rank: 2 },
      { id: 'mw2', slot: 0, spd: 90, rank: 3 },
    ]);
  });

  it('breaks equal-SPD ties strictly by slot (Front > Middle > Rear)', () => {
    const order = partyOpeningTurnOrder(['mw2', 'mw1', 'priest'], { mw2: 100, mw1: 100, priest: 100 });
    expect(order).toEqual([
      { id: 'mw2', slot: 0, spd: 100, rank: 1 },
      { id: 'mw1', slot: 1, spd: 100, rank: 2 },
      { id: 'priest', slot: 2, spd: 100, rank: 3 },
    ]);
  });

  it('matches advanceTurnMeter/spendTurn stepping for close SPD values near rounding boundaries', () => {
    // 100 * 5.6 = 560, 100.05 * 5.6 = 560.28 -> rounds to 560, 100.09 * 5.6 = 560.504 -> rounds to 561
    const partyIds = ['mw2', 'mw1', 'priest'];
    const spdByHeroId = { mw2: 100, mw1: 100.05, priest: 100.09 };

    const manualUnits: GaugeUnit[] = partyIds.map((id, slot) => ({
      id,
      side: 'party',
      slot,
      gauge: 0,
      spd: spdByHeroId[id as keyof typeof spdByHeroId],
      hp: 1,
      statuses: [],
    }));
    const expectedIds: string[] = [];
    while (expectedIds.length < 3) {
      const actor = advanceTurnMeter(manualUnits);
      if (!actor) continue;
      if (!expectedIds.includes(actor.id)) expectedIds.push(actor.id);
      spendTurn(actor);
    }

    const order = partyOpeningTurnOrder(partyIds, spdByHeroId);
    expect(order.map(entry => entry.id)).toEqual(expectedIds);
    expect(expectedIds).toEqual(['priest', 'mw1', 'mw2']);
  });
});

describe('pendingFormationSlots', () => {
  it('returns all false when partyIds matches deployedPartyIds', () => {
    expect(pendingFormationSlots(['mw2', 'mw1', 'priest'], ['mw2', 'mw1', 'priest'])).toEqual([false, false, false]);
  });

  it('marks only the replaced slot true after a bench replacement', () => {
    expect(pendingFormationSlots(['mw2', 'wiz', 'priest'], ['mw2', 'mw1', 'priest'])).toEqual([false, true, false]);
  });

  it('marks both swapped slots true after swapping two deployed heroes', () => {
    expect(pendingFormationSlots(['priest', 'mw1', 'mw2'], ['mw2', 'mw1', 'priest'])).toEqual([true, false, true]);
  });

  it('returns all false when deployedPartyIds is empty or undefined', () => {
    expect(pendingFormationSlots(['mw2', 'mw1', 'priest'], [])).toEqual([false, false, false]);
    expect(pendingFormationSlots(['mw2', 'mw1', 'priest'], undefined)).toEqual([false, false, false]);
  });
});

describe('formationMissingRoles', () => {
  it('returns an empty list for complete balanced, fastFarm, and bossSustain parties', () => {
    expect(formationMissingRoles(['mw2', 'mw1', 'priest'], 'balanced')).toEqual([]);
    expect(formationMissingRoles(['mw2', 'wiz', 'hu1'], 'fastFarm')).toEqual([]);
    expect(formationMissingRoles(['mw2', 'hu1', 'priest'], 'bossSustain')).toEqual([]);
  });

  it('returns exact missing labels for incomplete parties across presets', () => {
    expect(formationMissingRoles(['mw1', 'hu1', 'wiz'], 'balanced')).toEqual(['tank', 'support']);
    expect(formationMissingRoles(['mw2', 'mw1', 'priest'], 'fastFarm')).toEqual(['AoE damage']);
    expect(formationMissingRoles(['mw2', 'wiz', 'ew1'], 'bossSustain')).toEqual(['single target damage', 'healer']);
  });
});

describe('formationSwapPreview', () => {
  const owned = ['mw2', 'mw1', 'priest', 'wiz', 'hu1', 'mk1'];
  const powerByHeroId = { mw2: 410, mw1: 520, priest: 390, wiz: 600, hu1: 550, mk1: 480 };
  const spdByHeroId = { mw2: 90, mw1: 98, priest: 115, wiz: 104, hu1: 110, mk1: 116 };

  it('computes replace deltas, role drops/covers, and turn-order shift cues', () => {
    // Replacing sole tank (mw2, slot 0) with wiz (bench, AoE DPS) in balanced preset drops tank and shifts turn order (90 -> 104 beats mw1 at 98)
    const dropTank = formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: 0,
      preset: 'balanced',
      powerByHeroId,
      spdByHeroId,
    });
    expect(dropTank).not.toBeNull();
    expect(dropTank?.kind).toBe('replace');
    expect(dropTank?.canAssign).toBe(true);
    expect(dropTank?.powerDelta).toBe(190);
    expect(dropTank?.candidateSpd).toBe(104);
    expect(dropTank?.incumbentSpd).toBe(90);
    expect(dropTank?.spdDelta).toBe(14);
    expect(dropTank?.droppedRoles).toEqual(['tank']);
    expect(dropTank?.coveredRoles).toEqual([]);
    expect(dropTank?.turnOrderChanged).toBe(true);

    // Replacing sole healer (priest, slot 2) with wiz in bossSustain drops healer
    const dropHealer = formationSwapPreview({
      partyIds: ['mw2', 'hu1', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: 2,
      preset: 'bossSustain',
      powerByHeroId,
      spdByHeroId,
    });
    expect(dropHealer?.droppedRoles).toEqual(['healer']);
    expect(dropHealer?.coveredRoles).toEqual([]);

    // Adding missing AoE DPS (wiz) into fastFarm over priest covers AoE damage
    const coverAoe = formationSwapPreview({
      partyIds: ['mw2', 'hu1', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: 2,
      preset: 'fastFarm',
      powerByHeroId,
      spdByHeroId,
    });
    expect(coverAoe?.kind).toBe('replace');
    expect(coverAoe?.coveredRoles).toEqual(['AoE damage']);
    expect(coverAoe?.droppedRoles).toEqual([]);
    expect(coverAoe?.turnOrderChanged).toBe(true); // priest (115, 1st) -> wiz (104, 2nd behind hu1 110)

    // Replacing mw1 (98) with wiz (104) between priest (115) and mw2 (90) does not shift turn order
    const sameRank = formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: 1,
      preset: 'balanced',
      powerByHeroId,
      spdByHeroId,
    });
    expect(sameRank?.kind).toBe('replace');
    expect(sameRank?.turnOrderChanged).toBe(false);
  });

  it('returns swap preview with zero powerDelta and catches tied-SPD tie-break shifts', () => {
    // Distinct SPDs: swapping slots preserves hero opening order
    const distinctSwap = formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'priest',
      targetSlot: 0,
      preset: 'balanced',
      powerByHeroId,
      spdByHeroId,
    });
    expect(distinctSwap?.kind).toBe('swap');
    expect(distinctSwap?.canAssign).toBe(true);
    expect(distinctSwap?.sourceSlot).toBe(2);
    expect(distinctSwap?.targetSlot).toBe(0);
    expect(distinctSwap?.powerDelta).toBe(0);
    expect(distinctSwap?.droppedRoles).toEqual([]);
    expect(distinctSwap?.coveredRoles).toEqual([]);
    expect(distinctSwap?.turnOrderChanged).toBe(false);

    // Equal SPDs: swapping slot 0 and slot 2 flips Front > Rear tie-break
    const tiedSwap = formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'priest',
      targetSlot: 0,
      preset: 'balanced',
      powerByHeroId,
      spdByHeroId: { mw2: 100, mw1: 90, priest: 100 },
    });
    expect(tiedSwap?.kind).toBe('swap');
    expect(tiedSwap?.canAssign).toBe(true);
    expect(tiedSwap?.powerDelta).toBe(0);
    expect(tiedSwap?.turnOrderChanged).toBe(true);
  });

  it('returns same-slot neutral preview with canAssign false', () => {
    const sameSlot = formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'mw1',
      targetSlot: 1,
      preset: 'balanced',
      powerByHeroId,
      spdByHeroId,
    });
    expect(sameSlot?.kind).toBe('same-slot');
    expect(sameSlot?.canAssign).toBe(false);
    expect(sameSlot?.powerDelta).toBe(0);
    expect(sameSlot?.spdDelta).toBe(0);
    expect(sameSlot?.turnOrderChanged).toBe(false);
    expect(sameSlot?.droppedRoles).toEqual([]);
    expect(sameSlot?.coveredRoles).toEqual([]);
  });

  it('returns null for unknown hero ID, out-of-range slot, or malformed party', () => {
    expect(formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'unknown',
      targetSlot: 0,
      powerByHeroId,
      spdByHeroId,
    })).toBeNull();
    expect(formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: 3,
      powerByHeroId,
      spdByHeroId,
    })).toBeNull();
    expect(formationSwapPreview({
      partyIds: ['mw2', 'mw1', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: -1,
      powerByHeroId,
      spdByHeroId,
    })).toBeNull();
    expect(formationSwapPreview({
      partyIds: ['mw2', 'mw2', 'priest'],
      ownedIds: owned,
      candidateId: 'wiz',
      targetSlot: 0,
      powerByHeroId,
      spdByHeroId,
    })).toBeNull();
  });
});
