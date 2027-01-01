import { describe, expect, it } from 'vitest';
import { CONFIG, runeSetSchema, runeStatSchema, type Rarity, type RuneSet, type RuneSlot, type RuneStat } from '../src/config';
import { createState } from '../src/core/game';
import { heroStats } from '../src/core/economy';
import { displayPower } from '../src/core/power';
import type { GameState, Rune } from '../src/core/model';
import {
  RUNE_MAIN_SHORT,
  compareRune,
  equipRune,
  runeDrawerItems,
  runeId,
  runeMainShort,
  runeSalvageGold,
  runeSlotMainStats,
  salvageRune,
  setRuneLocked,
} from '../src/core/runes';

const unlocked = (seed = 1) => {
  const state = createState(seed);
  state.highestCleared = CONFIG.runes.unlockStage;
  state.gold = 500_000;
  return state;
};

const makeRune = (
  state: GameState,
  slot: RuneSlot,
  set: RuneSet = 'swift',
  rarity: Rarity = 'epic',
  options: {
    level?: number;
    mainStat?: RuneStat;
    mainValue?: number;
    subs?: Rune['subs'];
    locked?: boolean;
    spent?: number;
  } = {},
): Rune => {
  const defaultStat: RuneStat = slot === 1 ? 'atk' : slot === 2 ? 'spd' : slot === 3 ? 'hp' : slot === 5 ? 'def' : 'atkPct';
  const mainStat = options.mainStat ?? defaultStat;
  const defaultValue = mainStat === 'atk' ? 8 : mainStat === 'hp' ? 120 : mainStat === 'def' ? 12 : mainStat === 'spd' ? 5 : 0.04;
  const rune: Rune = {
    id: runeId(state.seed, state.nextRuneId++),
    set,
    slot,
    rarity,
    level: options.level ?? 0,
    main: { stat: mainStat, value: options.mainValue ?? defaultValue },
    subs: options.subs ?? [],
    locked: options.locked ?? false,
    dropStage: 12,
    spent: options.spent ?? 0,
  };
  state.runes.push(rune);
  return rune;
};

describe('rune main-stat badges and slot tables', () => {
  it('maps all 9 RuneStat keys to compact short badges', () => {
    const expected: Record<RuneStat, string> = {
      atk: 'ATK',
      hp: 'HP',
      def: 'DEF',
      spd: 'SPD',
      atkPct: 'ATK%',
      hpPct: 'HP%',
      defPct: 'DEF%',
      critChance: 'CRIT',
      critDamage: 'CDMG',
    };
    expect(Object.keys(RUNE_MAIN_SHORT).sort()).toEqual([...runeStatSchema.options].sort());
    for (const stat of runeStatSchema.options) {
      expect(runeMainShort(stat)).toBe(expected[stat]);
    }
  });

  it('returns 1 fixed stat for slots 1/3/5 and flexible stat lists for slots 2/4/6', () => {
    expect(runeSlotMainStats(1)).toEqual(['atk']);
    expect(runeSlotMainStats(3)).toEqual(['hp']);
    expect(runeSlotMainStats(5)).toEqual(['def']);

    const slot2 = runeSlotMainStats(2);
    expect(slot2).toHaveLength(4);
    expect(slot2).toEqual(expect.arrayContaining(['spd', 'atkPct', 'hpPct', 'defPct']));

    for (const slot of [4, 6] as const) {
      const stats = runeSlotMainStats(slot);
      expect(stats).toHaveLength(5);
      expect(stats).toEqual(expect.arrayContaining(['atkPct', 'hpPct', 'defPct', 'critChance', 'critDamage']));
    }
  });
});

describe('runeDrawerItems filtering and sort order', () => {
  it('filters by freeOnly, mainStat, and combined set + freeOnly + mainStat while preserving sort order', () => {
    const state = unlocked(11);
    const [heroA, heroB] = state.roster;
    const wornByA = makeRune(state, 2, 'swift', 'legendary', { level: 12, mainStat: 'spd', mainValue: 4 });
    const wornByB = makeRune(state, 2, 'fury', 'legendary', { level: 9, mainStat: 'spd', mainValue: 4 });
    const freeSpdEpic = makeRune(state, 2, 'swift', 'epic', { level: 6, mainStat: 'spd', mainValue: 4 });
    const freeSpdRareHigh = makeRune(state, 2, 'swift', 'rare', { level: 6, mainStat: 'spd', mainValue: 5 });
    const freeSpdRareLow = makeRune(state, 2, 'swift', 'rare', { level: 3, mainStat: 'spd', mainValue: 3 });
    const freeAtkEpic = makeRune(state, 2, 'swift', 'epic', { level: 12, mainStat: 'atkPct', mainValue: 0.05 });
    const freeFurySpd = makeRune(state, 2, 'fury', 'epic', { level: 3, mainStat: 'spd', mainValue: 3 });
    const otherSlot = makeRune(state, 4, 'swift', 'legendary', { level: 15, mainStat: 'critChance', mainValue: 0.03 });
    void otherSlot;

    equipRune(state, heroA!.id, wornByA.id);
    equipRune(state, heroB!.id, wornByB.id);

    // 3-arg and 4-arg backward compatibility (also works without roster field).
    const allSlot2 = runeDrawerItems({ inventory: state.inventory, runes: state.runes }, heroA!, 2);
    expect(allSlot2.map(r => r.id)).toEqual([
      wornByA.id,
      wornByB.id,
      freeAtkEpic.id,
      freeSpdEpic.id,
      freeFurySpd.id,
      freeSpdRareHigh.id,
      freeSpdRareLow.id,
    ]);
    const swiftOnly = runeDrawerItems(state, heroA!, 2, 'swift');
    expect(swiftOnly.map(r => r.id)).toEqual([
      wornByA.id,
      freeAtkEpic.id,
      freeSpdEpic.id,
      freeSpdRareHigh.id,
      freeSpdRareLow.id,
    ]);

    // freeOnly excludes runes worn by heroA and heroB.
    const freeOnly = runeDrawerItems(state, heroA!, 2, 'all', { freeOnly: true });
    expect(freeOnly.map(r => r.id)).toEqual([
      freeAtkEpic.id,
      freeSpdEpic.id,
      freeFurySpd.id,
      freeSpdRareHigh.id,
      freeSpdRareLow.id,
    ]);

    // mainStat filter only.
    const spdOnly = runeDrawerItems(state, heroA!, 2, 'all', { mainStat: 'spd' });
    expect(spdOnly.map(r => r.id)).toEqual([
      wornByA.id,
      wornByB.id,
      freeSpdEpic.id,
      freeFurySpd.id,
      freeSpdRareHigh.id,
      freeSpdRareLow.id,
    ]);

    // Combined set + freeOnly + mainStat preserves deterministic rarity/level/power/id sort.
    const combined = runeDrawerItems(state, heroA!, 2, 'swift', { freeOnly: true, mainStat: 'spd' });
    expect(combined.map(r => r.id)).toEqual([
      freeSpdEpic.id,
      freeSpdRareHigh.id,
      freeSpdRareLow.id,
    ]);
  });
});

describe('compareRune stat accuracy and crit rounding', () => {
  it('computes exact before, after, and delta for empty slot and rune replacement', () => {
    const state = unlocked(19);
    const hero = state.roster[0]!;
    hero.level = 20;
    const weak = makeRune(state, 4, 'might', 'rare', {
      level: 3,
      mainStat: 'critChance',
      mainValue: 0.012,
      subs: [{ stat: 'atkPct', value: 0.05, rolls: 1 }],
    });
    const strong = makeRune(state, 4, 'might', 'legendary', {
      level: 12,
      mainStat: 'critDamage',
      mainValue: 0.025,
      subs: [
        { stat: 'critChance', value: 0.015, rolls: 2 },
        { stat: 'spd', value: 4, rolls: 2 },
        { stat: 'hpPct', value: 0.025, rolls: 1 },
        { stat: 'defPct', value: 0.02, rolls: 1 },
      ],
    });

    // Equip into empty slot.
    const emptyCmp = compareRune(state, hero, weak);
    expect(emptyCmp.before.stats).toEqual(heroStats(state, hero));
    expect(emptyCmp.before.power).toBe(displayPower(state, hero));
    expect(emptyCmp.delta.critChance).toBeGreaterThan(0);
    expect(emptyCmp.delta.atk).toBeGreaterThan(0);
    expect(emptyCmp.delta.power).toBe(emptyCmp.after.power - emptyCmp.before.power);

    // Equip weak, then compare against strong.
    equipRune(state, hero.id, weak.id);
    const replaceCmp = compareRune(state, hero, strong);
    expect(replaceCmp.before.stats).toEqual(heroStats(state, hero));
    expect(replaceCmp.before.power).toBe(displayPower(state, hero));
    expect(replaceCmp.delta.maxHp).toBe(replaceCmp.after.stats.maxHp - replaceCmp.before.stats.maxHp);
    expect(replaceCmp.delta.atk).toBe(replaceCmp.after.stats.atk - replaceCmp.before.stats.atk);
    expect(replaceCmp.delta.def).toBe(replaceCmp.after.stats.def - replaceCmp.before.stats.def);
    expect(replaceCmp.delta.spd).toBe(replaceCmp.after.stats.spd - replaceCmp.before.stats.spd);
    expect(replaceCmp.delta.critDamage).toBeGreaterThan(0);
    expect(replaceCmp.delta.power).toBe(replaceCmp.after.power - replaceCmp.before.power);

    // Verify crit percentage deltas have zero IEEE-754 noise.
    const critChanceScaled = replaceCmp.delta.critChance * CONFIG.runtime.percentPrecision;
    const critDamageScaled = replaceCmp.delta.critDamage * CONFIG.runtime.percentPrecision;
    expect(Math.abs(critChanceScaled - Math.round(critChanceScaled))).toBeLessThan(1e-9);
    expect(Math.abs(critDamageScaled - Math.round(critDamageScaled))).toBeLessThan(1e-9);

    // Verify actual equip matches projected after stats and power.
    equipRune(state, hero.id, strong.id);
    expect(heroStats(state, hero)).toEqual(replaceCmp.after.stats);
    expect(displayPower(state, hero)).toBe(replaceCmp.after.power);
  });

  it('returns all-zero deltas and empty setChanges when comparing an already-equipped rune', () => {
    const state = unlocked(23);
    const hero = state.roster[0]!;
    const r1 = makeRune(state, 1, 'fury', 'epic', { level: 6 });
    const r2 = makeRune(state, 2, 'fury', 'epic', { level: 6, mainStat: 'spd', mainValue: 4 });
    equipRune(state, hero.id, r1.id);
    equipRune(state, hero.id, r2.id);

    const cmp = compareRune(state, hero, r2);
    expect(cmp.delta).toEqual({
      power: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      spd: 0,
      critChance: 0,
      critDamage: 0,
    });
    expect(cmp.setChanges).toEqual([]);
    expect(cmp.before).toEqual(cmp.after);
  });
});

describe('compareRune set-change detection across all 8 sets', () => {
  it.each(runeSetSchema.options)('detects 2pc/4pc gain and loss for set %s', set => {
    const state = unlocked(31);
    const hero = state.roster[0]!;
    const otherSet: RuneSet = set === 'swift' ? 'might' : 'swift';
    const r1 = makeRune(state, 1, set);
    const r2 = makeRune(state, 2, set);
    const r3 = makeRune(state, 3, set);
    const r4 = makeRune(state, 4, set);
    const alt2 = makeRune(state, 2, otherSet);
    const alt4 = makeRune(state, 4, otherSet);

    // 1 -> 2 gains 2pc
    equipRune(state, hero.id, r1.id);
    const gain2 = compareRune(state, hero, r2);
    expect(gain2.setChanges).toEqual([
      { set, beforeCount: 1, afterCount: 2, gained2pc: true, lost2pc: false, gained4pc: false, lost4pc: false },
    ]);

    // 2 -> 1 loses 2pc
    equipRune(state, hero.id, r2.id);
    const lose2 = compareRune(state, hero, alt2);
    expect(lose2.setChanges).toEqual(expect.arrayContaining([
      { set, beforeCount: 2, afterCount: 1, gained2pc: false, lost2pc: true, gained4pc: false, lost4pc: false },
      { set: otherSet, beforeCount: 0, afterCount: 1, gained2pc: false, lost2pc: false, gained4pc: false, lost4pc: false },
    ]));

    // 3 -> 4 gains 4pc
    equipRune(state, hero.id, r3.id);
    const gain4 = compareRune(state, hero, r4);
    expect(gain4.setChanges).toEqual([
      { set, beforeCount: 3, afterCount: 4, gained2pc: false, lost2pc: false, gained4pc: true, lost4pc: false },
    ]);

    // 4 -> 3 loses 4pc
    equipRune(state, hero.id, r4.id);
    const lose4 = compareRune(state, hero, alt4);
    expect(lose4.setChanges).toEqual(expect.arrayContaining([
      { set, beforeCount: 4, afterCount: 3, gained2pc: false, lost2pc: false, gained4pc: false, lost4pc: true },
    ]));
  });

  it('detects simultaneous cross-set 4pc break and 2pc gain', () => {
    const state = unlocked(37);
    const hero = state.roster[0]!;
    for (const slot of [1, 2, 3, 4] as const) {
      equipRune(state, hero.id, makeRune(state, slot, 'swift', 'epic', { level: 6 }).id);
    }
    equipRune(state, hero.id, makeRune(state, 5, 'fury', 'epic', { level: 6 }).id);
    const candidate = makeRune(state, 2, 'fury', 'epic', { level: 6, mainStat: 'spd', mainValue: 5 });

    const cmp = compareRune(state, hero, candidate);
    expect(cmp.setChanges).toEqual(expect.arrayContaining([
      { set: 'swift', beforeCount: 4, afterCount: 3, gained2pc: false, lost2pc: false, gained4pc: false, lost4pc: true },
      { set: 'fury', beforeCount: 1, afterCount: 2, gained2pc: true, lost2pc: false, gained4pc: false, lost4pc: false },
    ]));
    expect(cmp.setChanges).toHaveLength(2);
    expect(cmp.delta.critChance).toBeCloseTo(CONFIG.runes.sets.fury.two.critChance!, 5);
  });

  it('detects utility-only 4pc Ward gain/loss alongside accurate power delta', () => {
    const state = unlocked(41);
    const hero = state.roster[0]!;
    for (const slot of [1, 2, 3] as const) {
      equipRune(state, hero.id, makeRune(state, slot, 'ward', 'rare').id);
    }
    const ward4 = makeRune(state, 4, 'ward', 'rare', { mainStat: 'hpPct', mainValue: 0.03 });
    const other4 = makeRune(state, 4, 'might', 'rare', { mainStat: 'hpPct', mainValue: 0.03 });

    const gainWard = compareRune(state, hero, ward4);
    expect(gainWard.setChanges).toEqual([
      { set: 'ward', beforeCount: 3, afterCount: 4, gained2pc: false, lost2pc: false, gained4pc: true, lost4pc: false },
    ]);
    expect(gainWard.delta.power).toBeGreaterThan(0);

    equipRune(state, hero.id, ward4.id);
    const breakWard = compareRune(state, hero, other4);
    expect(breakWard.setChanges).toEqual(expect.arrayContaining([
      { set: 'ward', beforeCount: 4, afterCount: 3, gained2pc: false, lost2pc: false, gained4pc: false, lost4pc: true },
    ]));
    // Identical stats on slot 4, but breaking 4pc Ward loses startShield utility power.
    expect(breakWard.delta.power).toBeLessThan(0);
  });
});

describe('immutability, RNG purity, and salvage consistency', () => {
  it('compareRune and runeDrawerItems never mutate state, hero runes, or any RNG stream', () => {
    const state = unlocked(53);
    const hero = state.roster[0]!;
    equipRune(state, hero.id, makeRune(state, 1, 'swift').id);
    const candidate = makeRune(state, 1, 'fury', 'legendary', { level: 9 });
    const beforeSnapshot = structuredClone({
      runes: state.runes,
      heroRunes: hero.runes,
      rng: state.rng,
      enhanceRng: state.enhanceRng,
      runeRng: state.runeRng,
      runeEnhanceRng: state.runeEnhanceRng,
    });

    compareRune(state, hero, candidate);
    runeDrawerItems(state, hero, 1, 'all', { freeOnly: true, mainStat: 'atk' });

    expect({
      runes: state.runes,
      heroRunes: hero.runes,
      rng: state.rng,
      enhanceRng: state.enhanceRng,
      runeRng: state.runeRng,
      runeEnhanceRng: state.runeEnhanceRng,
    }).toEqual(beforeSnapshot);
  });

  it('runeSalvageGold matches salvageRune gold payout and rejects locked or worn runes', () => {
    const state = unlocked(61);
    const hero = state.roster[0]!;
    const freeRune = makeRune(state, 2, 'fury', 'legendary', { level: 9, spent: 12_500 });
    const lockedRune = makeRune(state, 2, 'swift', 'epic', { level: 6, spent: 4_000 });
    const wornRune = makeRune(state, 2, 'ward', 'rare', { level: 3, spent: 1_000 });
    setRuneLocked(state, lockedRune.id, true);
    equipRune(state, hero.id, wornRune.id);

    const goldBefore = state.gold;
    expect(salvageRune(state, lockedRune.id)).toBe(false);
    expect(salvageRune(state, wornRune.id)).toBe(false);
    expect(state.gold).toBe(goldBefore);
    expect(state.runes).toHaveLength(3);

    const expectedPayout = runeSalvageGold(freeRune);
    expect(expectedPayout).toBeGreaterThan(0);
    expect(salvageRune(state, freeRune.id)).toBe(true);
    expect(state.gold).toBe(goldBefore + expectedPayout);
    expect(state.runes.some(r => r.id === freeRune.id)).toBe(false);
  });
});
