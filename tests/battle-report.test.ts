import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import {
  BattleReportTracker,
  formatReportCompact,
  formatReportDuration,
  formatReportInt,
} from '../src/core/battle-report';
import { beginEncounter } from '../src/core/combat';
import { emit } from '../src/core/events';
import { createState, input, step } from '../src/core/game';
import { applyPartyShield } from '../src/core/party-combat';
import { getPartyHeroDefinition } from '../src/core/party-definitions';
import { blankEquipment, setParty } from '../src/core/economy';
import { emptyRunes, type GameState } from '../src/core/model';
import { ManagementAuthority } from '../src/management/authority';

describe('BattleReportTracker', () => {
  it('accumulates across multiple waves and promotes to last on clear with exact duration and MVP', () => {
    const state = createState(7);
    const tracker = new BattleReportTracker(state);

    let sawWave2 = false;
    let sawWave3 = false;
    let wave2Damage = 0;

    for (let i = 0; i < 4000; i += 1) {
      step(state, 1);
      tracker.consume(state);
      const snap = tracker.snapshot();
      if (snap.live.wave === 2 && !sawWave2) {
        sawWave2 = true;
        wave2Damage = snap.live.totals.damageDealt;
        expect(wave2Damage).toBeGreaterThan(0);
      }
      if (snap.live.wave === 3 && !sawWave3) {
        sawWave3 = true;
        expect(snap.live.totals.damageDealt).toBeGreaterThan(wave2Damage);
      }
      if (snap.last !== null) break;
    }

    expect(sawWave2).toBe(true);
    expect(sawWave3).toBe(true);

    const snap = tracker.snapshot();
    expect(snap.last).not.toBeNull();
    const last = snap.last!;
    const clearEvent = [...state.events].reverse().find(event => event.data.type === 'clear');
    expect(clearEvent).toBeDefined();
    if (clearEvent?.data.type === 'clear') {
      expect(last.durationSeconds).toBe(clearEvent.data.durationSeconds);
      expect(last.firstClear).toBe(clearEvent.data.first);
    }
    expect(last.outcome).toBe('clear');
    expect(last.stage).toBe(1);
    expect(last.stageLabel).toBe('Stage 1-1');
    expect(last.totalWaves).toBe(3);
    expect(last.heroes).toHaveLength(3);
    expect(last.heroes.map(hero => hero.slot)).toEqual([0, 1, 2]);
    expect(last.totals.damageDealt).toBeGreaterThan(0);

    const expectedMvp = [...last.heroes].sort((a, b) => {
      const scoreDiff = (b.damageDealt + b.healing + b.shieldAbsorbed) - (a.damageDealt + a.healing + a.shieldAbsorbed);
      if (scoreDiff !== 0) return scoreDiff;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return a.slot - b.slot;
    })[0]!;
    expect(last.mvpHeroId).toBe(expectedMvp.heroId);
  });

  it('attributes crits, DoTs, heals, ally shield providers, fallback targets, and enemy shields accurately', () => {
    const state = createState(11);
    const tracker = new BattleReportTracker(state);

    // Direct crit hit by mw1 -> damageDealt + critCount
    emit(state, { type: 'hit', attackerId: 'hero-mw1', targetId: 'enemy-1-1-0', damage: 120, side: 'enemy', crit: true }, 10);
    // DoT hit by mw1 (even with crit flag omitted/true) -> damageDealt only, no critCount
    emit(state, { type: 'hit', attackerId: 'hero-mw1', targetId: 'enemy-1-1-0', damage: 45, side: 'enemy', dot: true, crit: true }, 11);
    // Hero hitting an enemy shield -> adds to hero damageDealt
    emit(state, { type: 'shieldAbsorb', attackerId: 'hero-mw1', targetId: 'enemy-1-1-0', amount: 35 }, 12);
    // Direct heal + HoT / lifesteal by priest -> healing
    emit(state, { type: 'heal', sourceId: 'hero-priest', targetId: 'hero-mw2', amount: 80 }, 13);
    emit(state, { type: 'heal', sourceId: 'hero-priest', targetId: 'hero-mw2', amount: 25 }, 14);
    // Ally shield absorb with explicit providerId (priest shielded mw2) -> priest.shieldAbsorbed, mw2.damageTaken
    emit(state, { type: 'shieldAbsorb', attackerId: 'enemy-1-1-0', targetId: 'hero-mw2', providerId: 'hero-priest', amount: 60 }, 15);
    // Ally shield absorb without providerId (fallback to targetId) -> mw2.shieldAbsorbed, mw2.damageTaken
    emit(state, { type: 'shieldAbsorb', attackerId: 'enemy-1-1-0', targetId: 'hero-mw2', amount: 40 }, 16);
    // Incoming HP damage on mw2 -> adds to mw2.damageTaken on top of shield absorbs
    emit(state, { type: 'hit', attackerId: 'enemy-1-1-0', targetId: 'hero-mw2', damage: 90, side: 'hero' }, 17);
    // Hero death -> deaths = 1
    emit(state, { type: 'death', unitId: 'hero-mw2', side: 'hero' }, 18);

    tracker.consume(state);
    const live = tracker.snapshot().live;
    const mw2 = live.heroes.find(hero => hero.heroId === 'mw2')!;
    const mw1 = live.heroes.find(hero => hero.heroId === 'mw1')!;
    const priest = live.heroes.find(hero => hero.heroId === 'priest')!;

    expect(mw1.damageDealt).toBe(120 + 45 + 35);
    expect(mw1.critCount).toBe(1);

    expect(priest.healing).toBe(80 + 25);
    expect(priest.shieldAbsorbed).toBe(60);

    expect(mw2.shieldAbsorbed).toBe(40);
    expect(mw2.damageTaken).toBe(60 + 40 + 90);
    expect(mw2.deaths).toBe(1);

    expect(live.totals.damageDealt).toBe(200);
    expect(live.totals.healing).toBe(105);
    expect(live.totals.shieldAbsorbed).toBe(100);
    expect(live.totals.damageTaken).toBe(190);
    expect(live.totals.deaths).toBe(1);
    // Contribution: mw1 = 200, priest = 165, mw2 = 40
    expect(live.mvpHeroId).toBe('mw1');
  });

  it('guards against double-counting shield hero active casts when applyPartyShield emits generic shield events', () => {
    const state = createState(13);
    const tracker = new BattleReportTracker(state);
    const tank = state.party.find(unit => unit.sourceId === 'mw2')!;
    const activeId = getPartyHeroDefinition('mw2').active.id;

    // Mimic commitAbility for a shield hero: applyPartyShield emits 'shield', then commitAbility emits active.id.
    applyPartyShield(state, tank, tank, 100, 2, 10);
    emit(state, { type: 'skill', unitId: tank.id, skill: activeId }, 10);
    // Extra generic 'shield' event (e.g. passive) must not count either.
    emit(state, { type: 'skill', unitId: tank.id, skill: 'shield' }, 11);

    tracker.consume(state);
    const mw2 = tracker.snapshot().live.heroes.find(hero => hero.heroId === 'mw2')!;
    expect(mw2.skillCasts).toBe(1);
  });

  it('retains 100% accurate totals across more than 600 events when observed incrementally', () => {
    const state = createState(19);
    const tracker = new BattleReportTracker(state);
    const totalEvents = CONFIG.runtime.eventLogLimit + 150;
    let expectedDamage = 0;

    for (let i = 1; i <= totalEvents; i += 1) {
      const dmg = (i % 7) + 5;
      expectedDamage += dmg;
      emit(state, { type: 'hit', attackerId: 'hero-mw1', targetId: 'enemy-1-1-0', damage: dmg, side: 'enemy' }, i);
      if (i % 50 === 0) tracker.consume(state);
    }
    tracker.consume(state);

    expect(state.events.length).toBe(CONFIG.runtime.eventLogLimit);
    const mw1 = tracker.snapshot().live.heroes.find(hero => hero.heroId === 'mw1')!;
    expect(mw1.damageDealt).toBe(expectedDamage);
  });

  it('resets live on mid-fight retry without clobbering last and preserves last heroes across party swaps', () => {
    const state = createState(23);
    // Add an extra hero so we can swap the party after a completed clear.
    state.roster.push({ id: 'hu1', level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment(), runes: emptyRunes() });
    const tracker = new BattleReportTracker(state);

    // Run until stage 1-1 clears.
    for (let i = 0; i < 4000 && tracker.snapshot().last === null; i += 1) {
      step(state, 1);
      tracker.consume(state);
    }
    const cleared = tracker.snapshot().last!;
    expect(cleared).not.toBeNull();
    expect(cleared.outcome).toBe('clear');
    expect(cleared.heroes.map(hero => [hero.heroId, hero.slot])).toEqual([
      ['mw2', 0],
      ['mw1', 1],
      ['priest', 2],
    ]);

    // Step into the next encounter so live accumulates some damage.
    for (let i = 0; i < 400; i += 1) {
      step(state, 1);
      tracker.consume(state);
      if (tracker.snapshot().live.encounter > cleared.encounter && tracker.snapshot().live.totals.damageDealt > 0) break;
    }
    expect(tracker.snapshot().live.totals.damageDealt).toBeGreaterThan(0);

    // Swap party and trigger a mid-fight manual retry (aborting live).
    setParty(state, ['priest', 'hu1', 'mw2']);
    state.progress = {
      kind: 'FARMING',
      stage: 1,
      failedStage: 2,
      retryAtTick: state.tick + 1000,
      failedPower: 100,
      failures: 1,
    };
    input(state, { type: 'retry' });
    tracker.consume(state);

    const afterAbort = tracker.snapshot();
    // Live reset to zero with the newly swapped party slots.
    expect(afterAbort.live.totals.damageDealt).toBe(0);
    expect(afterAbort.live.heroes.map(hero => [hero.heroId, hero.slot])).toEqual([
      ['priest', 0],
      ['hu1', 1],
      ['mw2', 2],
    ]);
    // Last fight remains intact with original heroes and slots.
    expect(afterAbort.last).toEqual(cleared);
  });

  it('labels Hall clears, Hall defeats, and post-loss campaign frontier fallback accurately', () => {
    const state = createState(29);
    state.highestCleared = 20;
    state.halls.best.embers = [12, 14];
    state.halls.best.hexes = [15, 16];
    state.progress = { kind: 'COMPLETE', stage: 20 };
    beginEncounter(state);

    const tracker = new BattleReportTracker(state);

    // Pin Embers F2 and simulate a clear.
    input(state, { type: 'pinHall', hall: 'embers', floor: 2 });
    tracker.consume(state);
    expect(tracker.snapshot().live.stageLabel).toBe('Embers F2');
    expect(tracker.snapshot().live.hall).toBe('embers');
    expect(tracker.snapshot().live.hallFloor).toBe(2);
    expect(tracker.snapshot().live.totalWaves).toBe(1);

    emit(state, { type: 'hit', attackerId: 'hero-mw1', targetId: 'enemy-2-1-0', damage: 500, side: 'enemy' }, 20);
    emit(state, { type: 'clear', stage: 10, hall: 'embers', first: false, durationSeconds: 9.4 }, 21);
    tracker.consume(state);
    expect(tracker.snapshot().last?.stageLabel).toBe('Embers F2');
    expect(tracker.snapshot().last?.outcome).toBe('clear');
    expect(tracker.snapshot().last?.durationSeconds).toBe(9.4);

    // Pin Hexes F2, lose F2 -> F1 -> F0 (frontier fallback).
    input(state, { type: 'pinHall', hall: 'hexes', floor: 2 });
    tracker.consume(state);
    expect(tracker.snapshot().live.stageLabel).toBe('Hexes F2');

    // Simulate loss on Hexes F2 (note: loss event omits hall).
    state.tick += 60;
    emit(state, { type: 'loss', stage: 12, boss: true });
    const readProgress = (current: GameState): GameState['progress'] => current.progress;
    const progressAfterF2 = readProgress(state);
    if (progressAfterF2.kind === 'HALL') {
      progressAfterF2.activeFloor = 1;
      progressAfterF2.stage = 11;
    }
    beginEncounter(state);
    tracker.consume(state);
    expect(tracker.snapshot().last?.stageLabel).toBe('Hexes F2');
    expect(tracker.snapshot().last?.outcome).toBe('loss');
    expect(tracker.snapshot().last?.hall).toBe('hexes');
    expect(tracker.snapshot().last?.hallFloor).toBe(2);
    expect(tracker.snapshot().live.stageLabel).toBe('Hexes F1');

    // Simulate loss on Hexes F1 -> activeFloor drops to 0 (frontier fallback stage 20 = Boss 2-10).
    state.tick += 40;
    emit(state, { type: 'loss', stage: 11, boss: true });
    const progressAfterF1 = readProgress(state);
    if (progressAfterF1.kind === 'HALL') {
      progressAfterF1.activeFloor = 0;
      progressAfterF1.stage = state.highestCleared;
    }
    beginEncounter(state);
    tracker.consume(state);
    expect(tracker.snapshot().last?.stageLabel).toBe('Hexes F1');
    expect(tracker.snapshot().last?.outcome).toBe('loss');
    expect(tracker.snapshot().live.hall).toBeUndefined();
    expect(tracker.snapshot().live.hallFloor).toBeUndefined();
    expect(tracker.snapshot().live.stageLabel).toBe('Boss 2-10');

    // Programmatic same-floor pinHall during post-fallback rest (wasSettled === true) reactivates Hexes F2.
    state.tick += 40;
    emit(state, { type: 'clear', stage: 20, first: false, durationSeconds: 7.5 });
    tracker.consume(state);
    expect(tracker.snapshot().last?.stageLabel).toBe('Boss 2-10');
    input(state, { type: 'pinHall', hall: 'hexes', floor: 2 });
    tracker.consume(state);
    expect(tracker.snapshot().live.hall).toBe('hexes');
    expect(tracker.snapshot().live.hallFloor).toBe(2);
    expect(tracker.snapshot().live.stageLabel).toBe('Hexes F2');
  });

  it('integrates with ManagementAuthority, exposes plain-JSON snapshots, and clears stale last on replaceState', () => {
    const state = createState(31);
    const authority = new ManagementAuthority(state);

    for (let i = 0; i < 4000; i += 1) {
      step(authority.getState(), 1);
      authority.observeBattle();
      if (authority.snapshot().battleReport.last !== null) break;
    }

    const snap = authority.snapshot();
    expect(snap.battleReport.last).not.toBeNull();
    expect(JSON.parse(JSON.stringify(snap.battleReport))).toEqual(snap.battleReport);
    expect(structuredClone(snap.battleReport)).toEqual(snap.battleReport);

    // replaceState clears stale last and re-seeds live cleanly.
    authority.replaceState(createState(99));
    const resetSnap = authority.snapshot().battleReport;
    expect(resetSnap.last).toBeNull();
    expect(resetSnap.live.mvpHeroId).toBeNull();
    expect(resetSnap.live.totals.damageDealt).toBe(0);
    expect(resetSnap.live.stageLabel).toBe('Stage 1-1');
  });

  it('handles zero-contribution fresh start, MVP tie-breaking, and deterministic formatting', () => {
    const state = createState(37);
    const tracker = new BattleReportTracker(state);
    const initial = tracker.snapshot();

    expect(initial.last).toBeNull();
    expect(initial.live.mvpHeroId).toBeNull();
    expect(initial.live.totals.damageDealt).toBe(0);
    expect(initial.live.heroes).toHaveLength(3);

    // Tie-break test: equal contribution (100), higher damageDealt wins; equal both -> lower slot wins.
    emit(state, { type: 'heal', sourceId: 'hero-priest', targetId: 'hero-mw2', amount: 100 }, 1);
    emit(state, { type: 'hit', attackerId: 'hero-mw1', targetId: 'enemy-1-1-0', damage: 100, side: 'enemy' }, 2);
    tracker.consume(state);
    expect(tracker.snapshot().live.mvpHeroId).toBe('mw1');

    // Now give slot 0 (mw2) the exact same 100 damage -> lower slot (0 < 1) wins.
    emit(state, { type: 'hit', attackerId: 'hero-mw2', targetId: 'enemy-1-1-0', damage: 100, side: 'enemy' }, 3);
    tracker.consume(state);
    expect(tracker.snapshot().live.mvpHeroId).toBe('mw2');

    expect(formatReportInt(1234567)).toBe('1,234,567');
    expect(formatReportCompact(9850)).toBe('9,850');
    expect(formatReportCompact(14250)).toBe('14.3K');
    expect(formatReportCompact(1_250_000)).toBe('1.3M');
    expect(formatReportDuration(8.24)).toBe('8.2s');
  });
});
