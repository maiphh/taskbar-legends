import { afterEach, describe, expect, it } from 'vitest';
import { CONFIG, setV14Rules, stageConfig } from '../src/config';
import { createState } from '../src/core/game';
import { chest, chooseChest, gearScore, salvageGold, upgradeCost } from '../src/core/economy';
import { displayPower } from '../src/core/power';
import { gearTemplateId, itemId, type Gear, type GameState, type Rune } from '../src/core/model';
import { equipRune, runeId } from '../src/core/runes';
import { ManagementAuthority } from '../src/management/authority';
import { bestPartyFitForGear, chestChoiceSummary, navPips } from '../src/management/equip-model';

function makeGear(
  state: GameState,
  slot: Gear['slot'],
  rarity: Gear['rarity'],
  stats: Partial<Gear['stats']>,
  dropStage = 10,
  level = 0,
): Gear {
  return {
    id: itemId(state.seed, state.nextGearId++),
    templateId: gearTemplateId(slot, rarity),
    tradeable: false,
    acquiredAt: { tick: state.tick, source: 'drop' },
    slot,
    rarity,
    dropStage,
    level,
    spent: 0,
    stats: {
      hp: 0,
      atk: 0,
      def: 0,
      hpPct: 0,
      atkPct: 0,
      speedPct: 0,
      critChance: 0,
      critDamage: 0,
      ...stats,
    },
  };
}

function makeAtkRune(state: GameState, slot: 1 | 2 | 3 | 4 | 5 | 6, value: number): Rune {
  return {
    id: runeId(state.seed, state.nextRuneId++),
    set: 'might',
    slot,
    rarity: 'epic',
    level: 6,
    main: { stat: 'atk', value },
    subs: [],
    locked: false,
    dropStage: 10,
    spent: 0,
  };
}

describe('chest choice UI model', () => {
  afterEach(() => { setV14Rules([]); });
  it('projects displayPower for pending gear not yet in inventory and accounts for equipped runes', () => {
    const state = createState(101);
    const pendingWeapon = makeGear(state, 'weapon', 'epic', { atk: 180 }, 10);
    expect(state.inventory.some(item => item.id === pendingWeapon.id)).toBe(false);

    const fit = bestPartyFitForGear(state, pendingWeapon);
    expect(fit).not.toBeNull();
    expect(fit!.isUpgrade).toBe(true);
    expect(fit!.powerDelta).toBeGreaterThan(0);

    const hero = state.roster.find(entry => entry.id === fit!.heroId)!;
    const withEmptySlot = displayPower(state, { ...hero, equipment: { ...hero.equipment, weapon: null } });
    const withPending = displayPower({ inventory: [...state.inventory, pendingWeapon], runes: state.runes }, { ...hero, equipment: { ...hero.equipment, weapon: pendingWeapon.id } });
    expect(withPending).toBeGreaterThan(withEmptySlot);
    expect(fit!.powerDelta).toBe(withPending - displayPower(state, hero));

    // Verify % charm stats interact with equipped flat ATK runes.
    const charmState = createState(102);
    charmState.highestCleared = 10;
    for (const heroId of charmState.partyIds) {
      const member = charmState.roster.find(entry => entry.id === heroId)!;
      member.equipment.charm = null;
    }
    const charm = makeGear(charmState, 'charm', 'epic', { atkPct: 0.25 }, 10);
    const targetHero = charmState.roster.find(entry => entry.id === charmState.partyIds[0])!;
    const beforeRunes = bestPartyFitForGear({ ...charmState, partyIds: [targetHero.id] }, charm)!;

    const rune = makeAtkRune(charmState, 1, 150);
    charmState.runes.push(rune);
    equipRune(charmState, targetHero.id, rune.id);
    const afterRunes = bestPartyFitForGear({ ...charmState, partyIds: [targetHero.id] }, charm)!;

    expect(afterRunes.powerDelta).toBeGreaterThan(beforeRunes.powerDelta);
  });

  it('detects empty slots, flags downgrades as non-upgrades, and breaks ties by partyIds order', () => {
    const state = createState(103);
    const secondHero = state.roster.find(entry => entry.id === state.partyIds[1])!;
    for (const heroId of state.partyIds) {
      const hero = state.roster.find(entry => entry.id === heroId)!;
      if (hero.id === secondHero.id) {
        hero.equipment.armor = null;
      } else {
        const strongArmor = makeGear(state, 'armor', 'legendary', { hp: 800, def: 80 }, 10, 5);
        state.inventory.push(strongArmor);
        hero.equipment.armor = strongArmor.id;
      }
    }

    const armor = makeGear(state, 'armor', 'rare', { hp: 120, def: 12 }, 10);
    const emptyFit = bestPartyFitForGear(state, armor);
    expect(emptyFit).not.toBeNull();
    expect(emptyFit!.heroId).toBe(secondHero.id);
    expect(emptyFit!.emptySlot).toBe(true);
    expect(emptyFit!.isUpgrade).toBe(true);

    // Equip massive weapons on all party heroes so a weak common weapon is a downgrade for everyone.
    for (const heroId of state.partyIds) {
      const hero = state.roster.find(entry => entry.id === heroId)!;
      const mythic = makeGear(state, 'weapon', 'legendary', { atk: 900 }, 10, 5);
      state.inventory.push(mythic);
      hero.equipment.weapon = mythic.id;
    }
    const weakWeapon = makeGear(state, 'weapon', 'common', { atk: 5 }, 10);
    const downgradeFit = bestPartyFitForGear(state, weakWeapon);
    expect(downgradeFit).not.toBeNull();
    expect(downgradeFit!.isUpgrade).toBe(false);
    expect(downgradeFit!.powerDelta).toBeLessThan(0);

    // Exact ties across identical party heroes break deterministically in state.partyIds order.
    const tieState = createState(104);
    const [firstId, secondId] = tieState.partyIds;
    const baseHero = tieState.roster.find(entry => entry.id === firstId)!;
    const cloneA = { ...structuredClone(baseHero), id: firstId!, equipment: { weapon: null, armor: null, charm: null } };
    const cloneB = { ...structuredClone(baseHero), id: secondId!, equipment: { weapon: null, armor: null, charm: null } };
    const zeroCharm = makeGear(tieState, 'charm', 'common', { hp: 0 }, 10);
    const tieFit = bestPartyFitForGear(
      { inventory: [], roster: [cloneB, cloneA], partyIds: [firstId!, secondId!], runes: [] },
      zeroCharm,
    );
    expect(tieFit).toEqual({ heroId: firstId, powerDelta: 0, emptySlot: true, isUpgrade: true });
  });

  it('computes exact salvage gold matching chooseChest, picks best recommendation, and never recommends both on ties', () => {
    const state = createState(105);
    const strongWeapon = makeGear(state, 'weapon', 'epic', { atk: 240 }, 10);
    const weakCharm = makeGear(state, 'charm', 'rare', { critDamage: 0.08 }, 10);
    state.pendingChoice = [[strongWeapon, weakCharm]];

    const [opt0, opt1] = chestChoiceSummary(state, [strongWeapon, weakCharm]);
    expect(opt0.salvageOtherGold).toBe(salvageGold(weakCharm));
    expect(opt1.salvageOtherGold).toBe(salvageGold(strongWeapon));
    expect(opt0.recommended).toBe(true);
    expect(opt1.recommended).toBe(false);

    // Verify salvageOtherGold matches actual gold gained by chooseChest(state, keep).
    const beforeKeep0 = state.gold;
    chooseChest(state, 0);
    expect(state.gold - beforeKeep0).toBe(opt0.salvageOtherGold);

    const stateKeep1 = createState(105);
    const w2 = makeGear(stateKeep1, 'weapon', 'epic', { atk: 240 }, 10);
    const c2 = makeGear(stateKeep1, 'charm', 'rare', { critDamage: 0.08 }, 10);
    stateKeep1.pendingChoice = [[w2, c2]];
    const summary2 = chestChoiceSummary(stateKeep1, [w2, c2]);
    const beforeKeep1 = stateKeep1.gold;
    chooseChest(stateKeep1, 1);
    expect(stateKeep1.gold - beforeKeep1).toBe(summary2[1].salvageOtherGold);

    // When neither item upgrades a party hero, fall back to gearScore().
    const downgradeState = createState(106);
    for (const heroId of downgradeState.partyIds) {
      const hero = downgradeState.roster.find(entry => entry.id === heroId)!;
      const huge = makeGear(downgradeState, 'weapon', 'legendary', { atk: 1200 }, 10, 5);
      downgradeState.inventory.push(huge);
      hero.equipment.weapon = huge.id;
    }
    const lowWeapon = makeGear(downgradeState, 'weapon', 'common', { atk: 10 }, 10);
    const midWeapon = makeGear(downgradeState, 'weapon', 'rare', { atk: 40 }, 10);
    expect(gearScore(midWeapon)).toBeGreaterThan(gearScore(lowWeapon));
    const [d0, d1] = chestChoiceSummary(downgradeState, [lowWeapon, midWeapon]);
    expect(d0.fit?.isUpgrade).toBe(false);
    expect(d1.fit?.isUpgrade).toBe(false);
    expect(d0.recommended).toBe(false);
    expect(d1.recommended).toBe(true);

    // Exact tie: never mark both options recommended.
    const twinA = makeGear(downgradeState, 'weapon', 'rare', { atk: 40 }, 10);
    const twinB = makeGear(downgradeState, 'weapon', 'rare', { atk: 40 }, 10);
    const [t0, t1] = chestChoiceSummary(downgradeState, [twinA, twinB]);
    expect(t0.recommended && t1.recommended).toBe(false);
    expect(t0.recommended).toBe(false);
    expect(t1.recommended).toBe(false);

    // Exact tie on positive party Power upgrades also never marks both recommended.
    const upState = createState(107);
    const upA = makeGear(upState, 'weapon', 'epic', { atk: 250 }, 10);
    const upB = makeGear(upState, 'weapon', 'epic', { atk: 250 }, 10);
    const [u0, u1] = chestChoiceSummary(upState, [upA, upB]);
    expect(u0.fit?.isUpgrade).toBe(true);
    expect(u1.fit?.isUpgrade).toBe(true);
    expect(u0.recommended && u1.recommended).toBe(false);
    expect(u0.recommended).toBe(false);
    expect(u1.recommended).toBe(false);
  });

  it('gives heroes blue nav pip precedence over gold enhance pip until pending chests are cleared', () => {
    const state = createState(108);
    // Ensure equipped gear is affordably upgradeable.
    const equippedItem = state.inventory.find(item => state.roster.some(hero => Object.values(hero.equipment).includes(item.id)))!;
    expect(equippedItem).toBeDefined();
    state.gold = upgradeCost(equippedItem) + 500;
    expect(equippedItem.level).toBeLessThan(CONFIG.gear.upgrade.maxLevel);

    // Generate a real pending chest choice.
    setV14Rules(['chestChoice']);
    chest(state, 10);
    expect(state.pendingChoice?.length).toBeGreaterThan(0);

    const authority = new ManagementAuthority(state);
    expect(navPips(authority.snapshot()).heroes).toBe('blue');
    expect(navPips(state).heroes).toBe('blue');

    // Once all pending chests are resolved, heroes pip reverts to gold for the affordable upgrade.
    while (state.pendingChoice?.length) chooseChest(state, 0);
    expect(navPips(authority.snapshot()).heroes).toBe('gold');
    expect(navPips(state).heroes).toBe('gold');

    // With insufficient gold and no pending chests, heroes pip disappears.
    state.gold = 0;
    expect(navPips(authority.snapshot()).heroes).toBeUndefined();
  });

  it('formats drop stages cleanly for Chapter 1 and Chapter 2', () => {
    expect(stageConfig(10).id).toBe('1-10');
    expect(stageConfig(11).id).toBe('2-1');
  });
});
